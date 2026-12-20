-- =============================================================================
-- 0014: Controle de música da TV pelo painel
-- O barbeiro pesquisa no YouTube (no navegador dele, com a chave dele), monta
-- uma fila e manda tocar/pausar/pular. A TV lê o estado em get_public_queue e,
-- quando uma música acaba, pede para avançar (tv_music_advance).
-- =============================================================================

alter table public.barbershop_settings
  add column youtube_api_key text check (youtube_api_key is null or youtube_api_key ~ '^[A-Za-z0-9_-]{20,80}$');

create table public.tv_music (
  barbershop_id uuid primary key references public.barbershops(id) on delete cascade,
  queue         jsonb    not null default '[]'::jsonb,
  idx           integer  not null default 0,
  playing       boolean  not null default false,
  volume        smallint not null default 80 check (volume between 0 and 100),
  version       integer  not null default 0,
  updated_at    timestamptz not null default now()
);
alter table public.tv_music enable row level security;
revoke all on public.tv_music from public, anon, authenticated;

-- Estado que a TV e o painel enxergam.
create function public._tv_music_json(p_shop uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object('queue', m.queue, 'idx', m.idx, 'playing', m.playing,
                               'volume', m.volume, 'version', m.version)
       from public.tv_music m where m.barbershop_id = p_shop),
    jsonb_build_object('queue', '[]'::jsonb, 'idx', 0, 'playing', false, 'volume', 80, 'version', 0))
$$;

-- Avisa quem estiver com a TV aberta (Realtime em queue_public_state).
create function public._tv_music_touch(p_shop uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select public.refresh_queue_public_state(q.id)
    from public.queues q
   where q.barbershop_id = p_shop and q.status <> 'closed';
$$;

-- ---------------------------------------------------------------- comandos do painel
create function public.admin_music(p_shop uuid, p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := public._require_staff(p_shop);
  m       public.tv_music;
  v_len   integer;
  v_item  jsonb;
  v_id    text;
  v_i     integer;
begin
  insert into public.tv_music (barbershop_id) values (p_shop) on conflict do nothing;
  select * into m from public.tv_music where barbershop_id = p_shop for update;
  v_len := jsonb_array_length(m.queue);

  if p_action = 'add' then
    v_id := p_payload->'item'->>'id';
    if v_id is null or v_id !~ '^[A-Za-z0-9_-]{6,20}$' then
      raise exception 'INVALID_VIDEO';
    end if;
    if v_len >= 100 then
      raise exception 'MUSIC_QUEUE_FULL';
    end if;
    v_item := jsonb_build_object(
      'id', v_id,
      'title', left(coalesce(nullif(btrim(p_payload->'item'->>'title'), ''), 'Música do YouTube'), 200),
      'channel', left(coalesce(btrim(p_payload->'item'->>'channel'), ''), 120),
      'key', md5(random()::text || clock_timestamp()::text));
    if coalesce((p_payload->>'play_now')::boolean, false) then
      -- Entra logo depois da atual e começa a tocar.
      v_i := case when v_len = 0 then 0 else m.idx + 1 end;
      m.queue := coalesce((select jsonb_agg(e order by o) from jsonb_array_elements(m.queue) with ordinality a(e, o) where o <= v_i), '[]'::jsonb)
                 || jsonb_build_array(v_item)
                 || coalesce((select jsonb_agg(e order by o) from jsonb_array_elements(m.queue) with ordinality a(e, o) where o > v_i), '[]'::jsonb);
      m.idx := v_i;
      m.playing := true;
    else
      m.queue := m.queue || jsonb_build_array(v_item);
      if v_len = 0 then
        m.idx := 0;
        m.playing := true;
      end if;
    end if;

  elsif p_action = 'remove' then
    select (o - 1)::int into v_i from jsonb_array_elements(m.queue) with ordinality a(e, o)
     where e->>'key' = p_payload->>'key';
    if v_i is null then
      raise exception 'MUSIC_NOT_FOUND';
    end if;
    m.queue := m.queue - v_i;
    if v_i < m.idx then
      m.idx := m.idx - 1;
    end if;
    if jsonb_array_length(m.queue) = 0 then
      m.idx := 0; m.playing := false;
    elsif m.idx >= jsonb_array_length(m.queue) then
      m.idx := 0;
    end if;

  elsif p_action = 'play' then
    v_i := (p_payload->>'index')::int;
    if v_i is null or v_i < 0 or v_i >= v_len then
      raise exception 'MUSIC_NOT_FOUND';
    end if;
    m.idx := v_i; m.playing := true;

  elsif p_action = 'pause' then
    m.playing := false;
  elsif p_action = 'resume' then
    m.playing := v_len > 0;
  elsif p_action = 'next' then
    if v_len > 0 then m.idx := (m.idx + 1) % v_len; m.playing := true; end if;
  elsif p_action = 'prev' then
    if v_len > 0 then m.idx := (m.idx - 1 + v_len) % v_len; m.playing := true; end if;
  elsif p_action = 'clear' then
    m.queue := '[]'::jsonb; m.idx := 0; m.playing := false;
  elsif p_action = 'volume' then
    v_i := (p_payload->>'value')::int;
    if v_i is null or v_i not between 0 and 100 then
      raise exception 'INVALID_VOLUME';
    end if;
    m.volume := v_i;
  else
    raise exception 'INVALID_ACTION';
  end if;

  update public.tv_music
     set queue = m.queue, idx = m.idx, playing = m.playing, volume = m.volume,
         version = m.version + 1, updated_at = public.app_now()
   where barbershop_id = p_shop;

  perform public._tv_music_touch(p_shop);
  return public._tv_music_json(p_shop);
end;
$$;

-- ---------------------------------------------------------------- a TV avisa que a música acabou
-- Pública (a TV não tem login). Só avança se a TV está na versão atual e a música
-- tocou por pelo menos 15 s, para ninguém conseguir ficar pulando de fora.
create function public.tv_music_advance(p_slug text, p_version integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_shop uuid;
  m      public.tv_music;
  v_len  integer;
begin
  select b.id into v_shop from public.barbershops b where b.slug = p_slug;
  if v_shop is null then
    raise exception 'SHOP_NOT_FOUND';
  end if;
  select * into m from public.tv_music where barbershop_id = v_shop for update;
  if m.barbershop_id is null or m.version <> p_version or not m.playing
     or m.updated_at > public.app_now() - interval '15 seconds' then
    return public._tv_music_json(v_shop);
  end if;
  v_len := jsonb_array_length(m.queue);
  if v_len > 0 then
    update public.tv_music
       set idx = (m.idx + 1) % v_len, version = m.version + 1, updated_at = public.app_now()
     where barbershop_id = v_shop;
    perform public._tv_music_touch(v_shop);
  end if;
  return public._tv_music_json(v_shop);
end;
$$;

-- ---------------------------------------------------------------- ajustes: chave do YouTube
create or replace function public.admin_get_settings(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return public._admin_get_settings_v11(p_shop) || (
    select jsonb_build_object('tv_youtube', s.tv_youtube, 'youtube_api_key', s.youtube_api_key)
      from public.barbershop_settings s where s.barbershop_id = p_shop);
end;
$$;

create or replace function public.admin_save_settings(p_shop uuid, p_settings jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url text := nullif(btrim(coalesce(p_settings->>'tv_youtube', '')), '');
  v_key text := nullif(btrim(coalesce(p_settings->>'youtube_api_key', '')), '');
begin
  perform public._admin_save_settings_v11(p_shop, p_settings);

  if v_url is not null and (
       char_length(v_url) > 300
       or v_url !~* '^(https?://)?((www|m|music)\.)?(youtube\.com|youtu\.be)/') then
    raise exception 'INVALID_YOUTUBE';
  end if;
  if v_key is not null and v_key !~ '^[A-Za-z0-9_-]{20,80}$' then
    raise exception 'INVALID_YOUTUBE_KEY';
  end if;

  update public.barbershop_settings
     set tv_youtube = v_url,
         -- Campo ausente = mantém a chave salva.
         youtube_api_key = case when p_settings ? 'youtube_api_key' then v_key else youtube_api_key end
   where barbershop_id = p_shop;

  perform public._tv_music_touch(p_shop);
  return public.admin_get_settings(p_shop);
end;
$$;

-- ---------------------------------------------------------------- página pública (TV)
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
begin
  if (v->>'found')::boolean is not true then
    return v;
  end if;
  v_id := (v->'shop'->>'id')::uuid;
  return v || jsonb_build_object(
    'notice', public._shop_notice(v_id),
    'tv', jsonb_build_object(
      'youtube', (select s.tv_youtube from public.barbershop_settings s where s.barbershop_id = v_id),
      'music', public._tv_music_json(v_id)));
end;
$$;

revoke all on function public._tv_music_json(uuid)                  from public, anon, authenticated;
revoke all on function public._tv_music_touch(uuid)                 from public, anon, authenticated;
revoke all on function public.admin_music(uuid, text, jsonb)        from public, anon, authenticated;
revoke all on function public.tv_music_advance(text, integer)       from public, anon, authenticated;
revoke all on function public.admin_get_settings(uuid)              from public, anon, authenticated;
revoke all on function public.admin_save_settings(uuid, jsonb)      from public, anon, authenticated;
revoke all on function public.get_public_queue(text)                from public, anon, authenticated;
grant execute on function public.admin_music(uuid, text, jsonb)     to authenticated;
grant execute on function public.tv_music_advance(text, integer)    to anon, authenticated;
grant execute on function public.admin_get_settings(uuid)           to authenticated;
grant execute on function public.admin_save_settings(uuid, jsonb)   to authenticated;
grant execute on function public.get_public_queue(text)             to anon, authenticated;
