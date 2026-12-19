-- =============================================================================
-- 0003_customer_functions.sql — Emissão de senhas e leitura pública
-- =============================================================================
-- Clientes (papel "anon") NÃO leem nem escrevem em tabelas. Tudo passa por estas
-- funções, que só devolvem dados do PRÓPRIO cliente (via token) ou dados
-- agregados da fila (sem nomes nem telefones).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Visão do cliente sobre uma senha (nunca inclui telefone nem dados de terceiros)
-- ---------------------------------------------------------------------------
create function public._ticket_customer_json(p_ticket_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t         public.tickets;
  q         public.queues;
  b         public.barbershops;
  s         public.barbershop_settings;
  v_today   date;
  v_ended   boolean;
  v_state   text;
  v_ahead   integer;
  v_current integer;
begin
  select * into t from public.tickets where id = p_ticket_id;
  select * into q from public.queues where id = t.queue_id;
  select * into b from public.barbershops where id = t.barbershop_id;
  select * into s from public.barbershop_settings where barbershop_id = t.barbershop_id;

  v_today := (public.app_now() at time zone s.timezone)::date;
  v_ended := (q.status = 'closed') or (q.queue_date < v_today);
  v_state := case
               when v_ended then 'ended'
               when q.status = 'paused' then 'paused'
               else 'open'
             end;

  select min(x.number) into v_current
  from public.tickets x
  where x.queue_id = q.id and x.status in ('called', 'in_service');

  if t.status = 'waiting' then
    select count(*) into v_ahead
    from public.tickets x
    where x.queue_id = q.id
      and x.status in ('waiting', 'called', 'in_service')
      and x.number < t.number;
  elsif t.status in ('called', 'in_service') then
    v_ahead := 0;
  else
    v_ahead := null;
  end if;

  return jsonb_build_object(
    'found', true,
    'token', t.public_token,
    'shop', jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'logo_url', b.logo_url),
    'queue', jsonb_build_object(
      'id', q.id, 'date', q.queue_date, 'state', v_state, 'current_number', v_current),
    'ticket', jsonb_build_object(
      'number', t.number,
      'name', t.customer_name,
      'status', t.status,
      'source', t.source,
      'issued_at', t.issued_at,
      'called_at', t.called_at,
      'finished_at', t.finished_at,
      'cancel_reason', t.cancel_reason),
    'people_ahead', v_ahead,
    'position', case when v_ahead is null then null else v_ahead + 1 end,
    'alert_threshold', s.alert_threshold
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Estado público da fila (tela inicial do cliente)
-- state: closed_day | not_started | open | paused | ended
-- ---------------------------------------------------------------------------
create function public.get_public_queue(p_slug text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  b       public.barbershops;
  s       public.barbershop_settings;
  q       public.queues;
  ps      public.queue_public_state;
  v_local timestamp;
  v_state text;
begin
  select * into b from public.barbershops where slug = lower(btrim(coalesce(p_slug, '')));
  if b.id is null then
    return jsonb_build_object('found', false);
  end if;

  select * into s from public.barbershop_settings where barbershop_id = b.id;
  v_local := public.app_now() at time zone s.timezone;

  select * into q from public.queues
   where barbershop_id = b.id and queue_date = v_local::date;

  if not public._is_operating_weekday(b.id, extract(dow from v_local)::int) then
    v_state := 'closed_day';
  elsif q.id is null then
    v_state := 'not_started';
  elsif q.status = 'open' then
    v_state := 'open';
  elsif q.status = 'paused' then
    v_state := 'paused';
  else
    v_state := 'ended';
  end if;

  if v_state in ('open', 'paused', 'ended') then
    select * into ps from public.queue_public_state where queue_id = q.id;
  end if;

  return jsonb_build_object(
    'found', true,
    'shop', jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'logo_url', b.logo_url),
    'state', v_state,
    'queue', case when ps.queue_id is null then null else jsonb_build_object(
      'id', ps.queue_id,
      'date', ps.queue_date,
      'current_number', ps.current_number,
      'waiting_count', ps.waiting_count,
      'issued_count', ps.issued_count,
      'done_count', ps.done_count,
      'next_numbers', to_jsonb(ps.next_numbers)) end,
    'operating_weekdays', (
      select coalesce(jsonb_agg(d.weekday order by d.weekday), '[]'::jsonb)
      from public.operating_days d
      where d.barbershop_id = b.id and d.is_active),
    'alert_threshold', s.alert_threshold
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Acompanhamento individual por token
-- ---------------------------------------------------------------------------
create function public.get_ticket_by_token(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('found', false);
  end if;

  select t.id into v_id from public.tickets t where t.public_token = p_token;
  if v_id is null then
    return jsonb_build_object('found', false);
  end if;

  return public._ticket_customer_json(v_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Emissão ATÔMICA de senha (online e presencial)
--
-- Todas as emissões de uma fila se serializam no lock da linha da fila
-- (SELECT … FOR UPDATE). Dentro do lock: valida regras, incrementa o contador
-- e insere a senha. Além disso o banco tem UNIQUE (queue_id, number), então
-- mesmo um bug futuro não conseguiria gravar números repetidos.
-- ---------------------------------------------------------------------------
create function public._issue_ticket(
  p_shop       uuid,
  p_name       text,
  p_phone      text,
  p_source     public.ticket_source,
  p_request_id uuid,
  p_actor      uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  s        public.barbershop_settings;
  q        public.queues;
  t        public.tickets;
  v_local  timestamp;
  v_name   text;
  v_phone  text;
  v_number integer;
begin
  select * into s from public.barbershop_settings where barbershop_id = p_shop;
  if s.barbershop_id is null then
    raise exception 'SHOP_NOT_FOUND';
  end if;

  v_name  := public._clean_name(p_name, p_source = 'online', 'Cliente presencial');
  v_phone := public._clean_phone(p_phone);

  v_local := public.app_now() at time zone s.timezone;

  if not public._is_operating_weekday(p_shop, extract(dow from v_local)::int) then
    raise exception 'NOT_OPERATING_DAY';
  end if;

  -- Lock da fila do dia: serializa emissões concorrentes.
  select * into q from public.queues
   where barbershop_id = p_shop and queue_date = v_local::date
   for update;

  if q.id is null then
    raise exception 'QUEUE_NOT_OPEN';
  end if;

  -- Idempotência: repetir a mesma requisição devolve a mesma senha, mesmo que a
  -- fila tenha sido pausada/encerrada entre a primeira tentativa e o retry
  -- (ex.: a resposta se perdeu na rede e o cliente tentou de novo).
  if p_request_id is not null then
    select * into t from public.tickets
     where queue_id = q.id and request_id = p_request_id;
    if t.id is not null then
      return t.id;
    end if;
  end if;

  if q.status = 'closed' then
    raise exception 'QUEUE_CLOSED';
  end if;
  if q.status = 'paused' and p_source = 'online' then
    raise exception 'QUEUE_PAUSED';
  end if;

  if (select count(*) from public.tickets x
       where x.queue_id = q.id and x.status = 'waiting') >= s.max_waiting then
    raise exception 'QUEUE_FULL';
  end if;

  if p_source = 'online' and (
       select count(*) from public.tickets x
        where x.queue_id = q.id
          and x.source = 'online'
          and x.issued_at > public.app_now() - interval '1 minute'
     ) >= s.online_burst_limit then
    raise exception 'TOO_MANY_REQUESTS';
  end if;

  if v_phone is not null and exists (
       select 1 from public.tickets x
        where x.queue_id = q.id
          and x.customer_phone = v_phone
          and x.status in ('waiting', 'called', 'in_service', 'skipped')) then
    raise exception 'PHONE_ALREADY_HAS_TICKET';
  end if;

  update public.queues
     set last_number = last_number + 1
   where id = q.id
  returning last_number into v_number;

  insert into public.tickets (
    queue_id, barbershop_id, number, customer_name, customer_phone, source,
    public_token, request_id, issued_at, created_by
  ) values (
    q.id, p_shop, v_number, v_name, v_phone, p_source,
    replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
    p_request_id, public.app_now(), p_actor
  )
  returning * into t;

  perform public._log_action(
    p_shop, q.id, t.id, p_actor,
    case when p_source = 'online' then 'customer' else 'barber' end,
    'ticket_issued',
    jsonb_build_object('number', t.number, 'source', t.source));

  return t.id;
end;
$$;

-- Emissão online (cliente anônimo, via link público)
create function public.issue_ticket_online(
  p_slug       text,
  p_name       text,
  p_phone      text default null,
  p_request_id uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_shop uuid;
  v_id   uuid;
begin
  select b.id into v_shop
  from public.barbershops b
  where b.slug = lower(btrim(coalesce(p_slug, '')));

  if v_shop is null then
    raise exception 'SHOP_NOT_FOUND';
  end if;

  v_id := public._issue_ticket(v_shop, p_name, p_phone, 'online', p_request_id, null);
  return public._ticket_customer_json(v_id);
end;
$$;
