-- =============================================================================
-- 0015: "Chamar de novo" e serviços com preço
-- - Chamar de novo: a senha chamada é anunciada outra vez (TV e celular do cliente).
-- - Serviços: o barbeiro cadastra a tabela de preços nos Ajustes; ela aparece na
--   página do cliente, e o cliente (ou o barbeiro, no balcão) escolhe o serviço.
-- =============================================================================

alter table public.tickets add column recalls smallint not null default 0;

create table public.services (
  id            uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  name          text not null check (char_length(name) between 2 and 60),
  price_cents   integer check (price_cents is null or price_cents between 0 and 1000000),
  minutes       smallint check (minutes is null or minutes between 5 and 240),
  position      smallint not null default 0,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);
create index services_shop_idx on public.services (barbershop_id, position);
alter table public.services enable row level security;
revoke all on public.services from public, anon, authenticated;

alter table public.tickets add column service_id uuid references public.services(id) on delete set null;

create function public._services_json(p_shop uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'price_cents', s.price_cents, 'minutes', s.minutes)
                            order by s.position, s.created_at), '[]'::jsonb)
    from public.services s
   where s.barbershop_id = p_shop and s.active
$$;

create function public._check_service(p_shop uuid, p_service uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_service is not null and not exists (
       select 1 from public.services s where s.id = p_service and s.barbershop_id = p_shop and s.active) then
    raise exception 'INVALID_SERVICE';
  end if;
end;
$$;

-- ---------------------------------------------------------------- chamar de novo
create function public.admin_recall_ticket(p_ticket_id uuid)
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
     set called_at = public.app_now(), recalls = recalls + 1
   where id = t.id
  returning * into t;
  perform public._log_action(t.barbershop_id, t.queue_id, t.id, auth.uid(), 'barber',
                             'ticket_recalled', jsonb_build_object('number', t.number));
  return public._ticket_admin_json(t);
end;
$$;

-- ---------------------------------------------------------------- JSONs com o serviço
create or replace function public._ticket_admin_json(t public.tickets)
returns jsonb
language sql
stable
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
    'token', t.public_token,
    'recalls', t.recalls,
    'service', (select s.name from public.services s where s.id = t.service_id))
$$;

create or replace function public._ticket_customer_json(p_ticket_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t public.tickets;
  v jsonb;
begin
  select * into t from public.tickets where id = p_ticket_id;
  v := public._ticket_customer_json_v7(p_ticket_id);
  return v
    || jsonb_build_object('notice', public._shop_notice(t.barbershop_id))
    || jsonb_build_object('ticket', (v->'ticket') || jsonb_build_object(
         'service', (select s.name from public.services s where s.id = t.service_id)));
end;
$$;

-- ---------------------------------------------------------------- emissão com serviço
alter function public.issue_ticket_online(text, text, text, uuid) rename to _issue_ticket_online_v3;

create function public.issue_ticket_online(
  p_slug       text,
  p_name       text,
  p_phone      text default null,
  p_request_id uuid default null,
  p_service    uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_shop uuid;
  v      jsonb;
  v_id   uuid;
begin
  select b.id into v_shop from public.barbershops b where b.slug = lower(btrim(coalesce(p_slug, '')));
  perform public._check_service(v_shop, p_service);
  v := public._issue_ticket_online_v3(p_slug, p_name, p_phone, p_request_id);
  select t.id into v_id from public.tickets t where t.public_token = v->>'token';
  -- Pedido repetido (mesmo request_id) não troca o serviço já escolhido.
  update public.tickets set service_id = coalesce(service_id, p_service) where id = v_id;
  return public._ticket_customer_json(v_id);
end;
$$;

alter function public.admin_add_walkin(uuid, text, text) rename to _admin_add_walkin_v4;

create function public.admin_add_walkin(p_shop uuid, p_name text default null, p_phone text default null, p_service uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v  jsonb;
  t  public.tickets;
begin
  perform public._require_staff(p_shop);
  perform public._check_service(p_shop, p_service);
  v := public._admin_add_walkin_v4(p_shop, p_name, p_phone);
  update public.tickets set service_id = p_service where id = (v->>'id')::uuid returning * into t;
  return public._ticket_admin_json(t);
end;
$$;

-- ---------------------------------------------------------------- tabela de preços (Ajustes)
create function public.admin_save_services(p_shop uuid, p_items jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := public._require_staff(p_shop);
  e       jsonb;
  i       integer := 0;
  v_id    uuid;
  v_name  text;
  v_price integer;
  v_min   integer;
  v_keep  uuid[] := '{}';
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 30 then
    raise exception 'INVALID_SERVICE';
  end if;
  for e in select x from jsonb_array_elements(p_items) x loop
    v_name := btrim(coalesce(e->>'name', ''));
    if char_length(v_name) not between 2 and 60 then
      raise exception 'INVALID_SERVICE_NAME';
    end if;
    begin
      v_price := nullif(e->>'price_cents', '')::integer;
      v_min := nullif(e->>'minutes', '')::integer;
    exception when others then
      raise exception 'INVALID_SERVICE_PRICE';
    end;
    if v_price is not null and v_price not between 0 and 1000000 then
      raise exception 'INVALID_SERVICE_PRICE';
    end if;
    if v_min is not null and v_min not between 5 and 240 then
      raise exception 'INVALID_SERVICE_MINUTES';
    end if;

    v_id := null;
    if e->>'id' ~ '^[0-9a-f-]{36}$' then
      update public.services
         set name = v_name, price_cents = v_price, minutes = v_min, position = i, active = true
       where id = (e->>'id')::uuid and barbershop_id = p_shop
      returning id into v_id;
    end if;
    if v_id is null then
      insert into public.services (barbershop_id, name, price_cents, minutes, position)
      values (p_shop, v_name, v_price, v_min, i)
      returning id into v_id;
    end if;
    v_keep := v_keep || v_id;
    i := i + 1;
  end loop;

  -- Os que saíram da lista ficam desativados (senhas antigas continuam com o nome).
  update public.services set active = false
   where barbershop_id = p_shop and active and not (id = any(v_keep));

  perform public._log_action(p_shop, null, null, v_actor, 'barber', 'services_saved', jsonb_build_object('count', i));
  perform public._tv_music_touch(p_shop);
  return public._services_json(p_shop);
end;
$$;

-- ---------------------------------------------------------------- ajustes mostram a tabela
create or replace function public.admin_get_settings(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return public._admin_get_settings_v11(p_shop) || (
    select jsonb_build_object('tv_youtube', s.tv_youtube, 'youtube_api_key', s.youtube_api_key,
                              'services', public._services_json(p_shop))
      from public.barbershop_settings s where s.barbershop_id = p_shop);
end;
$$;

-- ---------------------------------------------------------------- página pública
create or replace function public.get_public_queue(p_slug text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v    jsonb := public._get_public_queue_v11(p_slug);
  v_id uuid;
  v_called timestamptz;
begin
  if (v->>'found')::boolean is not true then
    return v;
  end if;
  v_id := (v->'shop'->>'id')::uuid;
  if v->'queue' is not null and jsonb_typeof(v->'queue') = 'object' then
    select t.called_at into v_called from public.tickets t
     where t.queue_id = (v->'queue'->>'id')::uuid and t.status in ('called', 'in_service')
     order by t.called_at desc limit 1;
    v := jsonb_set(v, '{queue}', (v->'queue') || jsonb_build_object('current_called_at', v_called));
  end if;
  return v || jsonb_build_object(
    'notice', public._shop_notice(v_id),
    'services', public._services_json(v_id),
    'tv', jsonb_build_object(
      'youtube', (select s.tv_youtube from public.barbershop_settings s where s.barbershop_id = v_id),
      'music', public._tv_music_json(v_id)));
end;
$$;

revoke all on function public._services_json(uuid)                         from public, anon, authenticated;
revoke all on function public._check_service(uuid, uuid)                   from public, anon, authenticated;
revoke all on function public._ticket_customer_json(uuid)                  from public, anon, authenticated;
revoke all on function public._issue_ticket_online_v3(text, text, text, uuid) from public, anon, authenticated;
revoke all on function public._admin_add_walkin_v4(uuid, text, text)       from public, anon, authenticated;
revoke all on function public.admin_recall_ticket(uuid)                    from public, anon, authenticated;
revoke all on function public.issue_ticket_online(text, text, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_add_walkin(uuid, text, text, uuid)     from public, anon, authenticated;
revoke all on function public.admin_save_services(uuid, jsonb)             from public, anon, authenticated;
revoke all on function public.get_public_queue(text)                       from public, anon, authenticated;
revoke all on function public.admin_get_settings(uuid)                     from public, anon, authenticated;
grant execute on function public.admin_get_settings(uuid)                to authenticated;
grant execute on function public.issue_ticket_online(text, text, text, uuid, uuid) to anon, authenticated;
grant execute on function public.admin_recall_ticket(uuid)                to authenticated;
grant execute on function public.admin_add_walkin(uuid, text, text, uuid) to authenticated;
grant execute on function public.admin_save_services(uuid, jsonb)         to authenticated;
grant execute on function public.get_public_queue(text)                   to anon, authenticated;
