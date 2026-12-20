-- =============================================================================
-- 0011_barber_settings.sql — Ajustes que o próprio barbeiro edita no painel
-- =============================================================================
--  * dias em que a fila por senha funciona
--  * limite de senhas pelo celular por dia (em branco = sem limite)
--  * horário em que a retirada pelo celular para (em branco = até encerrar)
--  * tempo médio de um corte (usado na espera estimada antes de ter histórico)
--  * informações da página: horário, endereço, WhatsApp e Instagram
-- O barbeiro sempre pode adicionar cliente presencial, mesmo com o limite.
-- =============================================================================

alter table public.barbershop_settings
  add column daily_limit  smallint check (daily_limit is null or daily_limit between 1 and 500),
  add column online_until time;

-- ---------------------------------------------------------------- regra na emissão online
create function public.trg_tickets_online_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  s       public.barbershop_settings;
  v_count integer;
begin
  if new.source <> 'online' then
    return new;
  end if;
  select * into s from public.barbershop_settings where barbershop_id = new.barbershop_id;

  if s.online_until is not null
     and (public.app_now() at time zone s.timezone)::time >= s.online_until then
    raise exception 'ONLINE_CLOSED_TODAY';
  end if;

  if s.daily_limit is not null then
    select count(*) into v_count from public.tickets t
     where t.queue_id = new.queue_id and t.source = 'online';
    if v_count >= s.daily_limit then
      raise exception 'DAILY_LIMIT_REACHED';
    end if;
  end if;
  return new;
end;
$$;

create trigger tickets_online_rules
  before insert on public.tickets
  for each row execute function public.trg_tickets_online_rules();

revoke all on function public.trg_tickets_online_rules() from public, anon, authenticated;

-- ---------------------------------------------------------------- página pública
create or replace function public.get_public_queue(p_slug text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v        jsonb := public._get_public_queue_base(p_slug);
  v_q      uuid;
  v_ahead  integer;
  v_online integer := 0;
  v_reason text;
  b        public.barbershops;
  s        public.barbershop_settings;
begin
  if (v->>'found')::boolean is not true then
    return v;
  end if;

  select * into b from public.barbershops where id = (v->'shop'->>'id')::uuid;
  select * into s from public.barbershop_settings where barbershop_id = b.id;
  v := v || jsonb_build_object('info', jsonb_build_object(
         'address', b.address,
         'whatsapp', b.whatsapp,
         'instagram', b.instagram,
         'hours_note', b.hours_note));

  if v->'queue' is not null and jsonb_typeof(v->'queue') <> 'null' then
    v_q := (v->'queue'->>'id')::uuid;
    select count(*) into v_online from public.tickets t where t.queue_id = v_q and t.source = 'online';
  end if;

  v_reason := case
    when s.online_until is not null and (public.app_now() at time zone s.timezone)::time >= s.online_until then 'cutoff'
    when s.daily_limit is not null and v_online >= s.daily_limit then 'limit'
  end;
  v := v || jsonb_build_object('online', jsonb_build_object(
         'until', to_char(s.online_until, 'HH24:MI'),
         'daily_limit', s.daily_limit,
         'remaining', case when s.daily_limit is null then null else greatest(s.daily_limit - v_online, 0) end,
         'closed_reason', v_reason));

  if v_q is null then
    return v;
  end if;

  v_ahead := (v->'queue'->>'waiting_count')::integer
             + case when v->'queue'->>'current_number' is null then 0 else 1 end;

  return jsonb_set(v, '{queue}', (v->'queue') || jsonb_build_object(
    'estimated_wait_minutes',
      case when v->>'state' in ('open', 'paused') then public._estimate_wait_minutes(v_q, v_ahead) end,
    'avg_service_minutes', public._avg_service_minutes(v_q)));
end;
$$;

revoke all on function public.get_public_queue(text) from public, anon, authenticated;
grant execute on function public.get_public_queue(text) to anon, authenticated;

-- ---------------------------------------------------------------- ler ajustes
create function public.admin_get_settings(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  b public.barbershops;
  s public.barbershop_settings;
begin
  perform public._require_staff(p_shop);
  select * into b from public.barbershops where id = p_shop;
  select * into s from public.barbershop_settings where barbershop_id = p_shop;
  return jsonb_build_object(
    'weekdays', coalesce((select jsonb_agg(d.weekday order by d.weekday) from public.operating_days d
                           where d.barbershop_id = p_shop and d.is_active), '[]'::jsonb),
    'daily_limit', s.daily_limit,
    'online_until', to_char(s.online_until, 'HH24:MI'),
    'default_service_minutes', s.default_service_minutes,
    'address', b.address,
    'whatsapp', b.whatsapp,
    'instagram', b.instagram,
    'hours_note', b.hours_note);
end;
$$;

-- ---------------------------------------------------------------- salvar ajustes
create function public.admin_save_settings(p_shop uuid, p_settings jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor    uuid := public._require_staff(p_shop);
  v_days     int[];
  v_limit    int;
  v_until    time;
  v_minutes  int;
  v_address  text := nullif(btrim(coalesce(p_settings->>'address', '')), '');
  v_whatsapp text := nullif(regexp_replace(coalesce(p_settings->>'whatsapp', ''), '\D', '', 'g'), '');
  v_insta    text := nullif(btrim(ltrim(btrim(coalesce(p_settings->>'instagram', '')), '@')), '');
  v_hours    text := nullif(btrim(coalesce(p_settings->>'hours_note', '')), '');
  v_text     text;
begin
  -- dias
  begin
    select coalesce(array_agg(distinct x::int), '{}') into v_days
      from jsonb_array_elements_text(coalesce(p_settings->'weekdays', '[]'::jsonb)) x;
  exception when others then
    raise exception 'NO_WEEKDAYS';
  end;
  if cardinality(v_days) = 0 or exists (select 1 from unnest(v_days) d where d < 0 or d > 6) then
    raise exception 'NO_WEEKDAYS';
  end if;

  -- limite por dia
  v_text := nullif(btrim(coalesce(p_settings->>'daily_limit', '')), '');
  if v_text is not null then
    if v_text !~ '^[0-9]{1,3}$' or v_text::int not between 1 and 500 then
      raise exception 'INVALID_DAILY_LIMIT';
    end if;
    v_limit := v_text::int;
  end if;

  -- horário para parar
  v_text := nullif(btrim(coalesce(p_settings->>'online_until', '')), '');
  if v_text is not null then
    if v_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'INVALID_ONLINE_UNTIL';
    end if;
    v_until := v_text::time;
  end if;

  -- tempo médio
  v_text := nullif(btrim(coalesce(p_settings->>'default_service_minutes', '')), '');
  if v_text is null or v_text !~ '^[0-9]{1,3}$' or v_text::int not between 5 and 180 then
    raise exception 'INVALID_SERVICE_MINUTES';
  end if;
  v_minutes := v_text::int;

  -- página
  if v_address is not null and char_length(v_address) not between 5 and 160 then
    raise exception 'INVALID_ADDRESS';
  end if;
  if v_whatsapp is not null then
    if v_whatsapp ~ '^55[0-9]{10,11}$' then
      v_whatsapp := substr(v_whatsapp, 3);
    end if;
    if v_whatsapp !~ '^[0-9]{10,11}$' then
      raise exception 'INVALID_WHATSAPP';
    end if;
  end if;
  if v_insta is not null and v_insta !~ '^[A-Za-z0-9._]{1,30}$' then
    raise exception 'INVALID_INSTAGRAM';
  end if;
  if v_hours is not null and char_length(v_hours) not between 2 and 120 then
    raise exception 'INVALID_HOURS_NOTE';
  end if;

  update public.barbershop_settings
     set daily_limit = v_limit, online_until = v_until,
         default_service_minutes = v_minutes, updated_at = public.app_now()
   where barbershop_id = p_shop;

  update public.barbershops
     set address = v_address, whatsapp = v_whatsapp, instagram = v_insta, hours_note = v_hours
   where id = p_shop;

  insert into public.operating_days (barbershop_id, weekday, is_active)
  select p_shop, d, d = any(v_days) from generate_series(0, 6) d
  on conflict (barbershop_id, weekday) do update set is_active = excluded.is_active;

  perform public._log_action(p_shop, null, null, v_actor, 'barber', 'settings_saved', '{}'::jsonb);

  -- A página do cliente lê o estado público: força atualizar quem estiver olhando.
  perform public.refresh_queue_public_state(q.id)
     from public.queues q
    where q.barbershop_id = p_shop and q.status <> 'closed';

  return public.admin_get_settings(p_shop);
end;
$$;

revoke all on function public.admin_get_settings(uuid)          from public, anon, authenticated;
revoke all on function public.admin_save_settings(uuid, jsonb)  from public, anon, authenticated;
grant execute on function public.admin_get_settings(uuid)         to authenticated;
grant execute on function public.admin_save_settings(uuid, jsonb) to authenticated;
