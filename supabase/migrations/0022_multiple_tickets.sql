-- 0022: a mesma pessoa pode pegar senha para outras (filho, amigo).
-- Antes: um telefone só podia ter uma senha ativa.

-- A trava do banco passa a ser por telefone + nome (a mesma pessoa não pega duas).
drop index if exists public.tickets_active_phone_uidx;
create unique index tickets_active_phone_name_uidx
  on public.tickets (queue_id, customer_phone, lower(customer_name))
  where customer_phone is not null
    and status in ('waiting', 'called', 'in_service', 'skipped');

create or replace function public._issue_ticket(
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

  -- Um mesmo telefone pode pegar senha para o filho, um amigo...
  -- Só barra a mesma pessoa (mesmo telefone e mesmo nome) duas vezes,
  -- e no máximo 4 senhas ativas por telefone.
  if v_phone is not null and (
       exists (
         select 1 from public.tickets x
          where x.queue_id = q.id
            and x.customer_phone = v_phone
            and lower(x.customer_name) = lower(v_name)
            and x.status in ('waiting', 'called', 'in_service', 'skipped'))
       or (
         select count(*) from public.tickets x
          where x.queue_id = q.id
            and x.customer_phone = v_phone
            and x.status in ('waiting', 'called', 'in_service', 'skipped')) >= 4) then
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
