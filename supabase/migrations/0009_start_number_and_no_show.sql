-- =============================================================================
-- 0009_start_number_and_no_show.sql
--  1) Número inicial da senha: o barbeiro já usa senhas de papel numa sequência
--     contínua (ex.: hoje começou em 250, no outro sábado pode ser 280). Ele
--     escolhe com que número a fila do dia começa, e pode corrigir enquanto
--     nenhuma senha foi emitida.
--  2) Regra "não apareceu, perdeu a vez": a senha pulada que volta para a fila
--     vai para o FIM da fila (e não para a posição original).
--     A ordem da fila passa a ser tickets.queue_pos (o número continua o mesmo).
-- =============================================================================

-- ---------------------------------------------------------------- ordem da fila
alter table public.queues  add column last_pos integer not null default 0 check (last_pos >= 0);
alter table public.tickets add column queue_pos integer;

update public.tickets set queue_pos = number where queue_pos is null;
update public.queues q
   set last_pos = coalesce((select max(t.queue_pos) from public.tickets t where t.queue_id = q.id), 0);

alter table public.tickets alter column queue_pos set not null;
create index tickets_queue_status_pos_idx on public.tickets (queue_id, status, queue_pos);

-- Toda senha nova entra no fim da fila. A linha da fila já está travada por quem
-- emite (update de last_number na mesma transação), então não há disputa.
create function public.trg_tickets_set_queue_pos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.queues
     set last_pos = last_pos + 1
   where id = new.queue_id
  returning last_pos into new.queue_pos;
  return new;
end;
$$;

create trigger tickets_set_queue_pos
  before insert on public.tickets
  for each row execute function public.trg_tickets_set_queue_pos();

revoke all on function public.trg_tickets_set_queue_pos() from public, anon, authenticated;

-- ---------------------------------------------------------------- estado público
create or replace function public.refresh_queue_public_state(p_queue_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  insert into public.queue_public_state as s (
    queue_id, barbershop_id, queue_date, status,
    current_number, waiting_count, issued_count, done_count, next_numbers, updated_at
  )
  select
    q.id, q.barbershop_id, q.queue_date, q.status,
    (select min(t.number) from public.tickets t
       where t.queue_id = q.id and t.status in ('called', 'in_service')),
    (select count(*) from public.tickets t
       where t.queue_id = q.id and t.status = 'waiting'),
    (select count(*) from public.tickets t where t.queue_id = q.id),
    (select count(*) from public.tickets t
       where t.queue_id = q.id and t.status = 'done'),
    coalesce((select array_agg(w.number order by w.queue_pos)
                from (select t.number, t.queue_pos from public.tickets t
                       where t.queue_id = q.id and t.status = 'waiting'
                       order by t.queue_pos limit 5) w), '{}'),
    public.app_now()
  from public.queues q
  where q.id = p_queue_id
  on conflict (queue_id) do update set
    status         = excluded.status,
    current_number = excluded.current_number,
    waiting_count  = excluded.waiting_count,
    issued_count   = excluded.issued_count,
    done_count     = excluded.done_count,
    next_numbers   = excluded.next_numbers,
    updated_at     = excluded.updated_at;
end;
$$;


-- ---------------------------------------------------------------- posição do cliente
create or replace function public._ticket_customer_json_base(p_ticket_id uuid)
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
      and x.queue_pos < t.queue_pos;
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

-- ---------------------------------------------------------------- painel: ordem da fila
create or replace function public._ticket_admin_json(t public.tickets)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id,
    'number', t.number,
    'pos', t.queue_pos,
    'name', t.customer_name,
    'phone', t.customer_phone,
    'source', t.source,
    'status', t.status,
    'issued_at', t.issued_at,
    'called_at', t.called_at,
    'started_at', t.started_at,
    'finished_at', t.finished_at,
    'cancel_reason', t.cancel_reason,
    'token', t.public_token)
$$;

create or replace function public.admin_call_next(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := public._require_staff(p_shop);
  q       public.queues := public._lock_today_queue(p_shop);
  t       public.tickets;
begin
  if q.status = 'paused' then
    raise exception 'QUEUE_PAUSED';
  elsif q.status = 'closed' then
    raise exception 'QUEUE_CLOSED';
  end if;

  if exists (select 1 from public.tickets x
              where x.queue_id = q.id and x.status in ('called', 'in_service')) then
    raise exception 'ACTIVE_TICKET_IN_PROGRESS';
  end if;

  select * into t from public.tickets x
   where x.queue_id = q.id and x.status = 'waiting'
   order by x.queue_pos
   limit 1
   for update;

  if t.id is null then
    raise exception 'NO_WAITING_TICKETS';
  end if;

  update public.tickets
     set status = 'called', called_at = public.app_now()
   where id = t.id
  returning * into t;

  perform public._log_action(p_shop, q.id, t.id, v_actor, 'barber', 'ticket_called',
                             jsonb_build_object('number', t.number));
  return public._ticket_admin_json(t);
end;
$$;

-- ---------------------------------------------------------------- pulada volta para o fim
create or replace function public.admin_restore_ticket(p_ticket_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t        public.tickets := public._lock_ticket(p_ticket_id);
  v_status public.queue_status;
begin
  if t.status <> 'skipped' then
    raise exception 'INVALID_TICKET_STATUS' using detail = t.status::text;
  end if;

  select status into v_status from public.queues where id = t.queue_id;
  if v_status = 'closed' then
    raise exception 'QUEUE_CLOSED';
  end if;

  -- Quem não apareceu perdeu a vez: volta para o FIM da fila.
  update public.queues set last_pos = last_pos + 1 where id = t.queue_id;
  update public.tickets
     set status = 'waiting', skipped_at = null, called_at = null,
         queue_pos = (select last_pos from public.queues where id = t.queue_id)
   where id = t.id
  returning * into t;

  perform public._log_action(t.barbershop_id, t.queue_id, t.id, auth.uid(), 'barber',
                             'ticket_restored', jsonb_build_object('number', t.number));
  return public._ticket_admin_json(t);
end;
$$;

-- ---------------------------------------------------------------- número inicial
-- Define com que número a fila de hoje começa (só enquanto nenhuma senha foi emitida).
create function public.admin_set_start_number(p_shop uuid, p_start integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := public._require_staff(p_shop);
  q       public.queues := public._lock_today_queue(p_shop);
begin
  if p_start is null or p_start < 1 or p_start > 9999 then
    raise exception 'INVALID_START_NUMBER';
  end if;
  if exists (select 1 from public.tickets t where t.queue_id = q.id) then
    raise exception 'START_NUMBER_LOCKED';
  end if;

  update public.queues set last_number = p_start - 1 where id = q.id returning * into q;
  perform public._log_action(p_shop, q.id, null, v_actor, 'barber', 'start_number_set',
                             jsonb_build_object('number', p_start));
  return jsonb_build_object('queue_id', q.id, 'status', q.status, 'next_number', q.last_number + 1);
end;
$$;

-- Abre a fila já começando no número escolhido.
create function public.admin_open_queue(p_shop uuid, p_start_number integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v jsonb := public.admin_open_queue(p_shop);
begin
  if not exists (select 1 from public.tickets t where t.queue_id = (v->>'queue_id')::uuid) then
    perform public.admin_set_start_number(p_shop, p_start_number);
  end if;
  return v;
end;
$$;

revoke all on function public.admin_set_start_number(uuid, integer)  from public, anon, authenticated;
revoke all on function public.admin_open_queue(uuid, integer)        from public, anon, authenticated;
grant execute on function public.admin_set_start_number(uuid, integer) to authenticated;
grant execute on function public.admin_open_queue(uuid, integer)       to authenticated;
revoke all on function public._ticket_customer_json_base(uuid)       from public, anon, authenticated;
revoke all on function public.refresh_queue_public_state(uuid)       from public, anon, authenticated;
