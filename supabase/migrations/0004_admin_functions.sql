-- =============================================================================
-- 0004_admin_functions.sql — Funções administrativas (somente equipe autenticada)
-- =============================================================================
-- Toda função admin_* começa por _require_staff(): exige usuário logado E
-- membro da barbearia. Cada ação trava a linha da fila (FOR UPDATE) antes de
-- ler/alterar senhas, então dois cliques ou duas abas nunca competem.
-- Erros são códigos curtos em MAIÚSCULAS (traduzidos pelo frontend).
-- =============================================================================

create function public._ticket_admin_json(t public.tickets)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id,
    'number', t.number,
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

-- Trava e devolve a fila de HOJE (fuso da barbearia).
create function public._lock_today_queue(p_shop uuid)
returns public.queues
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  q       public.queues;
  v_local timestamp := public._shop_local_now(p_shop);
begin
  select * into q from public.queues
   where barbershop_id = p_shop and queue_date = v_local::date
   for update;
  if q.id is null then
    raise exception 'QUEUE_NOT_OPEN';
  end if;
  return q;
end;
$$;

-- Trava uma senha com ordem de locks estável (fila -> senha) e checa a equipe.
create function public._lock_ticket(p_ticket_id uuid)
returns public.tickets
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_queue uuid;
  v_shop  uuid;
  t       public.tickets;
begin
  select x.queue_id, x.barbershop_id into v_queue, v_shop
  from public.tickets x where x.id = p_ticket_id;

  if v_queue is null then
    raise exception 'TICKET_NOT_FOUND';
  end if;

  perform public._require_staff(v_shop);

  perform 1 from public.queues where id = v_queue for update;
  select * into t from public.tickets where id = p_ticket_id for update;
  return t;
end;
$$;

-- Fecha automaticamente filas de dias anteriores que ficaram abertas.
create function public._close_stale_queues(p_shop uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date := (public._shop_local_now(p_shop))::date;
  q       public.queues;
begin
  for q in
    select * from public.queues
     where barbershop_id = p_shop and status <> 'closed' and queue_date < v_today
     order by queue_date
     for update
  loop
    update public.tickets
       set status = 'done', finished_at = public.app_now()
     where queue_id = q.id and status = 'in_service';

    update public.tickets
       set status = 'cancelled', cancelled_at = public.app_now(),
           cancel_reason = 'Expediente encerrado automaticamente'
     where queue_id = q.id and status in ('waiting', 'called', 'skipped');

    update public.queues
       set status = 'closed', closed_at = public.app_now()
     where id = q.id;

    perform public._log_action(p_shop, q.id, null, null, 'system', 'queue_auto_closed',
                               jsonb_build_object('date', q.queue_date));
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sessão do barbeiro
-- ---------------------------------------------------------------------------
create function public.admin_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  r     record;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  select b.id, b.name, b.slug, b.logo_url, st.role into r
  from public.barbershop_staff st
  join public.barbershops b on b.id = st.barbershop_id
  where st.user_id = v_uid
  order by st.created_at
  limit 1;

  if r.id is null then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'barbershop', jsonb_build_object('id', r.id, 'name', r.name, 'slug', r.slug, 'logo_url', r.logo_url),
    'role', r.role);
end;
$$;

-- ---------------------------------------------------------------------------
-- Painel: tudo o que a tela do barbeiro precisa em uma consulta consistente
-- ---------------------------------------------------------------------------
create function public.admin_dashboard(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  b         public.barbershops;
  s         public.barbershop_settings;
  q         public.queues;
  v_local   timestamp;
  v_counts  jsonb;
  v_tickets jsonb;
  v_current jsonb;
begin
  perform public._require_staff(p_shop);
  perform public._close_stale_queues(p_shop);

  select * into b from public.barbershops where id = p_shop;
  select * into s from public.barbershop_settings where barbershop_id = p_shop;
  v_local := public.app_now() at time zone s.timezone;

  select * into q from public.queues
   where barbershop_id = p_shop and queue_date = v_local::date;

  if q.id is not null then
    select coalesce(jsonb_agg(public._ticket_admin_json(t) order by t.number), '[]'::jsonb)
      into v_tickets
      from public.tickets t where t.queue_id = q.id;

    select jsonb_build_object(
             'issued',     count(*),
             'waiting',    count(*) filter (where t.status = 'waiting'),
             'called',     count(*) filter (where t.status = 'called'),
             'in_service', count(*) filter (where t.status = 'in_service'),
             'done',       count(*) filter (where t.status = 'done'),
             'skipped',    count(*) filter (where t.status = 'skipped'),
             'cancelled',  count(*) filter (where t.status = 'cancelled'))
      into v_counts
      from public.tickets t where t.queue_id = q.id;

    select public._ticket_admin_json(t) into v_current
      from public.tickets t
     where t.queue_id = q.id and t.status in ('called', 'in_service')
     limit 1;
  end if;

  return jsonb_build_object(
    'barbershop', jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'logo_url', b.logo_url),
    'timezone', s.timezone,
    'weekday_allowed', public._is_operating_weekday(p_shop, extract(dow from v_local)::int),
    'queue', case when q.id is null then null else jsonb_build_object(
      'id', q.id, 'date', q.queue_date, 'status', q.status, 'last_number', q.last_number,
      'opened_at', q.opened_at, 'paused_at', q.paused_at, 'closed_at', q.closed_at) end,
    'counts', coalesce(v_counts, jsonb_build_object(
      'issued', 0, 'waiting', 0, 'called', 0, 'in_service', 0,
      'done', 0, 'skipped', 0, 'cancelled', 0)),
    'current', v_current,
    'tickets', coalesce(v_tickets, '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Controle da fila
-- ---------------------------------------------------------------------------
create function public.admin_open_queue(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor   uuid;
  v_local   timestamp;
  v_new     uuid;
  v_prev    public.queue_status;
  q         public.queues;
begin
  v_actor := public._require_staff(p_shop);
  perform public._close_stale_queues(p_shop);

  v_local := public._shop_local_now(p_shop);
  if not public._is_operating_weekday(p_shop, extract(dow from v_local)::int) then
    raise exception 'NOT_OPERATING_DAY';
  end if;

  insert into public.queues (barbershop_id, queue_date, status, opened_at)
  values (p_shop, v_local::date, 'open', public.app_now())
  on conflict (barbershop_id, queue_date) do nothing
  returning id into v_new;

  select * into q from public.queues
   where barbershop_id = p_shop and queue_date = v_local::date
   for update;

  if v_new is not null then
    perform public._log_action(p_shop, q.id, null, v_actor, 'barber', 'queue_opened', '{}'::jsonb);
  elsif q.status <> 'open' then
    v_prev := q.status;
    update public.queues
       set status = 'open', paused_at = null, closed_at = null
     where id = q.id
    returning * into q;
    perform public._log_action(p_shop, q.id, null, v_actor, 'barber',
      case when v_prev = 'closed' then 'queue_reopened' else 'queue_resumed' end, '{}'::jsonb);
  end if;

  return jsonb_build_object('queue_id', q.id, 'status', q.status);
end;
$$;

create function public.admin_pause_queue(p_shop uuid)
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
  if q.status <> 'open' then
    raise exception 'INVALID_QUEUE_STATUS' using detail = q.status::text;
  end if;

  update public.queues
     set status = 'paused', paused_at = public.app_now()
   where id = q.id
  returning * into q;

  perform public._log_action(p_shop, q.id, null, v_actor, 'barber', 'queue_paused', '{}'::jsonb);
  return jsonb_build_object('queue_id', q.id, 'status', q.status);
end;
$$;

create function public.admin_resume_queue(p_shop uuid)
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
  if q.status <> 'paused' then
    raise exception 'INVALID_QUEUE_STATUS' using detail = q.status::text;
  end if;

  update public.queues
     set status = 'open', paused_at = null
   where id = q.id
  returning * into q;

  perform public._log_action(p_shop, q.id, null, v_actor, 'barber', 'queue_resumed', '{}'::jsonb);
  return jsonb_build_object('queue_id', q.id, 'status', q.status);
end;
$$;

-- Encerrar expediente: bloqueia novas senhas e cancela quem ainda aguarda.
-- Não permite encerrar com atendimento em andamento.
create function public.admin_close_queue(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor     uuid := public._require_staff(p_shop);
  q           public.queues := public._lock_today_queue(p_shop);
  v_cancelled integer;
begin
  if q.status = 'closed' then
    raise exception 'QUEUE_CLOSED';
  end if;

  if exists (select 1 from public.tickets t
              where t.queue_id = q.id and t.status in ('called', 'in_service')) then
    raise exception 'ACTIVE_TICKET_IN_PROGRESS';
  end if;

  update public.tickets
     set status = 'cancelled', cancelled_at = public.app_now(),
         cancel_reason = 'Expediente encerrado'
   where queue_id = q.id and status in ('waiting', 'skipped');
  get diagnostics v_cancelled = row_count;

  update public.queues
     set status = 'closed', closed_at = public.app_now()
   where id = q.id
  returning * into q;

  perform public._log_action(p_shop, q.id, null, v_actor, 'barber', 'queue_closed',
                             jsonb_build_object('cancelled', v_cancelled));
  return jsonb_build_object('queue_id', q.id, 'status', q.status, 'cancelled', v_cancelled);
end;
$$;

-- ---------------------------------------------------------------------------
-- Senhas
-- ---------------------------------------------------------------------------
create function public.admin_add_walkin(p_shop uuid, p_name text default null, p_phone text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := public._require_staff(p_shop);
  v_id    uuid;
  t       public.tickets;
begin
  v_id := public._issue_ticket(p_shop, p_name, p_phone, 'walk_in', null, v_actor);
  select * into t from public.tickets where id = v_id;
  return public._ticket_admin_json(t);
end;
$$;

create function public.admin_call_next(p_shop uuid)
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
   order by x.number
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

create function public.admin_start_service(p_ticket_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t public.tickets := public._lock_ticket(p_ticket_id);
begin
  if t.status <> 'called' then
    raise exception 'INVALID_TICKET_STATUS' using detail = t.status::text;
  end if;

  update public.tickets
     set status = 'in_service', started_at = public.app_now()
   where id = t.id
  returning * into t;

  perform public._log_action(t.barbershop_id, t.queue_id, t.id, auth.uid(), 'barber',
                             'service_started', jsonb_build_object('number', t.number));
  return public._ticket_admin_json(t);
end;
$$;

create function public.admin_finish_service(p_ticket_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t public.tickets := public._lock_ticket(p_ticket_id);
begin
  if t.status <> 'in_service' then
    raise exception 'INVALID_TICKET_STATUS' using detail = t.status::text;
  end if;

  update public.tickets
     set status = 'done', finished_at = public.app_now()
   where id = t.id
  returning * into t;

  perform public._log_action(t.barbershop_id, t.queue_id, t.id, auth.uid(), 'barber',
                             'service_finished', jsonb_build_object('number', t.number));
  return public._ticket_admin_json(t);
end;
$$;

create function public.admin_skip_ticket(p_ticket_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t public.tickets := public._lock_ticket(p_ticket_id);
begin
  if t.status not in ('waiting', 'called') then
    raise exception 'INVALID_TICKET_STATUS' using detail = t.status::text;
  end if;

  update public.tickets
     set status = 'skipped', skipped_at = public.app_now()
   where id = t.id
  returning * into t;

  perform public._log_action(t.barbershop_id, t.queue_id, t.id, auth.uid(), 'barber',
                             'ticket_skipped', jsonb_build_object('number', t.number));
  return public._ticket_admin_json(t);
end;
$$;

-- Reativa uma senha pulada: ela volta à fila na POSIÇÃO ORIGINAL (pelo número).
create function public.admin_restore_ticket(p_ticket_id uuid)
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

  update public.tickets
     set status = 'waiting', skipped_at = null, called_at = null
   where id = t.id
  returning * into t;

  perform public._log_action(t.barbershop_id, t.queue_id, t.id, auth.uid(), 'barber',
                             'ticket_restored', jsonb_build_object('number', t.number));
  return public._ticket_admin_json(t);
end;
$$;

create function public.admin_cancel_ticket(p_ticket_id uuid, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t        public.tickets := public._lock_ticket(p_ticket_id);
  v_reason text := nullif(left(btrim(regexp_replace(
                     regexp_replace(coalesce(p_reason, ''), '[[:cntrl:]]', '', 'g'),
                     '\s+', ' ', 'g')), 200), '');
begin
  if t.status not in ('waiting', 'called', 'in_service', 'skipped') then
    raise exception 'INVALID_TICKET_STATUS' using detail = t.status::text;
  end if;

  update public.tickets
     set status = 'cancelled', cancelled_at = public.app_now(), cancel_reason = v_reason
   where id = t.id
  returning * into t;

  perform public._log_action(t.barbershop_id, t.queue_id, t.id, auth.uid(), 'barber',
                             'ticket_cancelled',
                             jsonb_build_object('number', t.number, 'reason', v_reason));
  return public._ticket_admin_json(t);
end;
$$;

-- ---------------------------------------------------------------------------
-- Histórico administrativo (mais recentes primeiro)
-- ---------------------------------------------------------------------------
create function public.admin_get_history(p_shop uuid, p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public._require_staff(p_shop);

  return coalesce((
    select jsonb_agg(h.item order by h.id desc)
    from (
      select l.id,
             jsonb_build_object(
               'id', l.id,
               'action', l.action,
               'actor_type', l.actor_type,
               'number', t.number,
               'details', l.details,
               'created_at', l.created_at) as item
      from public.action_log l
      left join public.tickets t on t.id = l.ticket_id
      where l.barbershop_id = p_shop
      order by l.id desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
    ) h
  ), '[]'::jsonb);
end;
$$;
