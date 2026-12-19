-- =============================================================================
-- 0007_wait_estimate_and_withdraw.sql — Tempo estimado de espera e desistência
-- =============================================================================
-- 1. Tempo estimado: média dos últimos atendimentos concluídos no dia
--    (início -> fim). Enquanto houver poucos dados, usa o tempo padrão
--    configurado em barbershop_settings.default_service_minutes (30 min).
-- 2. Desistência: o próprio cliente cancela a senha pelo link individual
--    (o token é a credencial, igual ao acompanhamento).
-- As respostas públicas continuam SEM nomes ou telefones de terceiros.
-- =============================================================================

alter table public.barbershop_settings
  add column default_service_minutes smallint not null default 30
    check (default_service_minutes between 5 and 180);

-- Minutos médios por atendimento na fila (números agregados, nada pessoal).
create function public._avg_service_minutes(p_queue_id uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_default numeric;
  v_avg     numeric;
  v_samples integer;
begin
  select s.default_service_minutes into v_default
  from public.queues q
  join public.barbershop_settings s on s.barbershop_id = q.barbershop_id
  where q.id = p_queue_id;

  -- Últimos 10 atendimentos concluídos com início registrado.
  -- Descarta extremos (< 3 min ou > 3 h), que costumam ser cliques errados.
  select avg(m), count(*) into v_avg, v_samples
  from (
    select extract(epoch from (t.finished_at - t.started_at)) / 60.0 as m
    from public.tickets t
    where t.queue_id = p_queue_id
      and t.status = 'done'
      and t.started_at is not null
      and t.finished_at is not null
    order by t.finished_at desc
    limit 10
  ) x
  where m between 3 and 180;

  if v_samples >= 2 then
    return round(v_avg, 1);
  end if;
  return coalesce(v_default, 30);
end;
$$;

-- Estimativa em minutos para quem tem N pessoas à frente (null se não se aplica).
create function public._estimate_wait_minutes(p_queue_id uuid, p_ahead integer)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when p_ahead is null or p_ahead < 0 then null
           else ceil(p_ahead * public._avg_service_minutes(p_queue_id))::integer
         end
$$;

-- ---------------------------------------------------------------------------
-- Visão do cliente: acrescenta a estimativa à resposta original
-- ---------------------------------------------------------------------------
alter function public._ticket_customer_json(uuid) rename to _ticket_customer_json_base;

create function public._ticket_customer_json(p_ticket_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v     jsonb := public._ticket_customer_json_base(p_ticket_id);
  v_q   uuid  := (v->'queue'->>'id')::uuid;
  v_est integer;
begin
  if v->'ticket'->>'status' = 'waiting' and v->'queue'->>'state' <> 'ended' then
    v_est := public._estimate_wait_minutes(v_q, (v->>'people_ahead')::integer);
  end if;
  return v || jsonb_build_object(
    'estimated_wait_minutes', v_est,
    'can_withdraw', (v->'ticket'->>'status') in ('waiting', 'called', 'skipped')
                    and v->'queue'->>'state' <> 'ended');
end;
$$;

-- ---------------------------------------------------------------------------
-- Estado público: acrescenta a estimativa para quem pegar senha AGORA
-- ---------------------------------------------------------------------------
alter function public.get_public_queue(text) rename to _get_public_queue_base;

create function public.get_public_queue(p_slug text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v       jsonb := public._get_public_queue_base(p_slug);
  v_q     uuid;
  v_ahead integer;
begin
  if (v->>'found')::boolean is not true or v->'queue' is null or jsonb_typeof(v->'queue') = 'null' then
    return v;
  end if;

  v_q := (v->'queue'->>'id')::uuid;
  -- Quem pegar senha agora terá à frente: todos aguardando + quem está na cadeira.
  v_ahead := (v->'queue'->>'waiting_count')::integer
             + case when v->'queue'->>'current_number' is null then 0 else 1 end;

  return jsonb_set(v, '{queue}', (v->'queue') || jsonb_build_object(
    'estimated_wait_minutes',
      case when v->>'state' in ('open', 'paused') then public._estimate_wait_minutes(v_q, v_ahead) end,
    'avg_service_minutes', public._avg_service_minutes(v_q)));
end;
$$;

-- ---------------------------------------------------------------------------
-- Desistência pelo próprio cliente
-- ---------------------------------------------------------------------------
create function public.withdraw_ticket_by_token(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_queue uuid;
  t       public.tickets;
  q       public.queues;
  v_today date;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'TICKET_NOT_FOUND';
  end if;

  select x.id, x.queue_id into v_id, v_queue
  from public.tickets x where x.public_token = p_token;
  if v_id is null then
    raise exception 'TICKET_NOT_FOUND';
  end if;

  -- Mesma ordem de locks das ações do barbeiro (fila -> senha).
  select * into q from public.queues where id = v_queue for update;
  select * into t from public.tickets where id = v_id for update;

  v_today := (public._shop_local_now(t.barbershop_id))::date;
  if q.status = 'closed' or q.queue_date < v_today then
    raise exception 'QUEUE_CLOSED';
  end if;

  -- Depois de sentar na cadeira, só o barbeiro encerra.
  if t.status not in ('waiting', 'called', 'skipped') then
    raise exception 'INVALID_TICKET_STATUS' using detail = t.status::text;
  end if;

  update public.tickets
     set status = 'cancelled', cancelled_at = public.app_now(),
         cancel_reason = 'Desistência do cliente'
   where id = t.id
  returning * into t;

  perform public._log_action(t.barbershop_id, t.queue_id, t.id, null, 'customer',
                             'ticket_withdrawn', jsonb_build_object('number', t.number));

  return public._ticket_customer_json(t.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissões: as funções "_base" e auxiliares ficam internas.
-- ---------------------------------------------------------------------------
revoke all on function public._avg_service_minutes(uuid)            from public, anon, authenticated;
revoke all on function public._estimate_wait_minutes(uuid, integer) from public, anon, authenticated;
revoke all on function public._ticket_customer_json_base(uuid)      from public, anon, authenticated;
revoke all on function public._ticket_customer_json(uuid)           from public, anon, authenticated;
revoke all on function public._get_public_queue_base(text)          from public, anon, authenticated;
revoke all on function public.get_public_queue(text)                from public, anon, authenticated;
revoke all on function public.withdraw_ticket_by_token(text)        from public, anon, authenticated;

grant execute on function public.get_public_queue(text)         to anon, authenticated;
grant execute on function public.withdraw_ticket_by_token(text) to anon, authenticated;
