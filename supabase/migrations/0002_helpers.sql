-- =============================================================================
-- 0002_helpers.sql — Funções auxiliares (internas)
-- =============================================================================
-- Funções com prefixo "_" são internas: nenhum papel de API (anon/authenticated)
-- recebe EXECUTE nelas (ver 0005_security.sql).
-- Todas as funções SECURITY DEFINER fixam search_path = '' e qualificam
-- cada objeto com schema, evitando sequestro de search_path.
-- =============================================================================

-- Relógio da aplicação. Centralizado para que os testes possam fixar a data.
create function public.app_now()
returns timestamptz
language sql
volatile
set search_path = ''
as $$ select clock_timestamp() $$;

-- Hora local (sem fuso) da barbearia, conforme o fuso configurado.
create function public._shop_local_now(p_shop uuid)
returns timestamp
language sql
volatile
set search_path = ''
as $$
  select public.app_now() at time zone s.timezone
  from public.barbershop_settings s
  where s.barbershop_id = p_shop
$$;

-- A barbearia funciona no dia da semana informado (0 = domingo … 6 = sábado)?
create function public._is_operating_weekday(p_shop uuid, p_weekday int)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select d.is_active from public.operating_days d
      where d.barbershop_id = p_shop and d.weekday = p_weekday),
    false)
$$;

-- O usuário autenticado (auth.uid()) pertence à equipe da barbearia?
-- Também usada pelas políticas de RLS.
create function public.is_staff(p_barbershop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.barbershop_staff s
    where s.barbershop_id = p_barbershop_id
      and s.user_id = auth.uid()
  )
$$;

-- Exige equipe; devolve o id do usuário. 42501 => HTTP 403 no PostgREST.
create function public._require_staff(p_barbershop_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.is_staff(p_barbershop_id) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- Nome: remove caracteres de controle, normaliza espaços, valida tamanho.
-- p_required = false permite vazio e devolve o padrão informado.
create function public._clean_name(p_name text, p_required boolean, p_default text default null)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  v := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
  v := regexp_replace(v, '\s+', ' ', 'g');
  if v = '' then
    if p_required then
      raise exception 'INVALID_NAME';
    end if;
    return p_default;
  end if;
  if char_length(v) < 2 or char_length(v) > 60 then
    raise exception 'INVALID_NAME';
  end if;
  return v;
end;
$$;

-- Telefone: só dígitos; aceita DDD + número (10–11 dígitos), com ou sem +55.
-- Vazio => NULL (o telefone é opcional).
create function public._clean_phone(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if v = '' then
    return null;
  end if;
  if char_length(v) in (12, 13) and left(v, 2) = '55' then
    v := substr(v, 3);
  end if;
  if char_length(v) not in (10, 11) then
    raise exception 'INVALID_PHONE';
  end if;
  return v;
end;
$$;

-- Histórico administrativo.
create function public._log_action(
  p_shop uuid, p_queue uuid, p_ticket uuid,
  p_actor uuid, p_actor_type text, p_action text, p_details jsonb default '{}'::jsonb
)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.action_log (barbershop_id, queue_id, ticket_id, actor_id, actor_type, action, details, created_at)
  values (p_shop, p_queue, p_ticket, p_actor, p_actor_type, p_action, coalesce(p_details, '{}'::jsonb), public.app_now())
$$;

-- ---------------------------------------------------------------------------
-- Estado público da fila (somente dados não sensíveis)
-- ---------------------------------------------------------------------------
create function public.refresh_queue_public_state(p_queue_id uuid)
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
    q.last_number,
    (select count(*) from public.tickets t
       where t.queue_id = q.id and t.status = 'done'),
    coalesce((select array_agg(w.number order by w.number)
                from (select t.number from public.tickets t
                       where t.queue_id = q.id and t.status = 'waiting'
                       order by t.number limit 5) w), '{}'),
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

create function public.trg_tickets_refresh_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in select distinct n.queue_id from new_rows n loop
    perform public.refresh_queue_public_state(r.queue_id);
  end loop;
  return null;
end;
$$;

create trigger tickets_after_insert
  after insert on public.tickets
  referencing new table as new_rows
  for each statement execute function public.trg_tickets_refresh_state();

create trigger tickets_after_update
  after update on public.tickets
  referencing new table as new_rows
  for each statement execute function public.trg_tickets_refresh_state();

create function public.trg_queues_refresh_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.refresh_queue_public_state(new.id);
  return null;
end;
$$;

create trigger queues_after_insert
  after insert on public.queues
  for each row execute function public.trg_queues_refresh_state();

create trigger queues_after_status_update
  after update of status on public.queues
  for each row
  when (old.status is distinct from new.status)
  execute function public.trg_queues_refresh_state();
