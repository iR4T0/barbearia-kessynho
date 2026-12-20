-- =============================================================================
-- 0016: Rádio do YouTube na TV
-- Cada música escolhida vira um "rádio": a TV toca a Mix do YouTube a partir
-- dela (lista RD<id>), e o próprio YouTube vai sugerindo as próximas.
-- "Próxima"/"Anterior" no painel pulam dentro das sugestões (skip/back).
-- =============================================================================

alter table public.tv_music
  add column skip_seq integer not null default 0,
  add column back_seq integer not null default 0;

create or replace function public._tv_music_json(p_shop uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object('queue', m.queue, 'idx', m.idx, 'playing', m.playing,
                               'volume', m.volume, 'version', m.version,
                               'skip_seq', m.skip_seq, 'back_seq', m.back_seq)
       from public.tv_music m where m.barbershop_id = p_shop),
    jsonb_build_object('queue', '[]'::jsonb, 'idx', 0, 'playing', false, 'volume', 80, 'version', 0,
                       'skip_seq', 0, 'back_seq', 0))
$$;

create or replace function public.admin_music(p_shop uuid, p_action text, p_payload jsonb default '{}'::jsonb)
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
      'key', md5(random()::text || clock_timestamp()::text),
      -- Rádio: depois dela, o YouTube escolhe as próximas parecidas.
      'radio', coalesce((p_payload->>'radio')::boolean, true));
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

  elsif p_action = 'skip' then
    -- Próxima sugestão do rádio (a TV pula dentro do YouTube).
    if v_len > 0 then m.skip_seq := m.skip_seq + 1; m.playing := true; end if;
  elsif p_action = 'back' then
    if v_len > 0 then m.back_seq := m.back_seq + 1; m.playing := true; end if;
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
         skip_seq = m.skip_seq, back_seq = m.back_seq,
         version = m.version + 1, updated_at = public.app_now()
   where barbershop_id = p_shop;

  perform public._tv_music_touch(p_shop);
  return public._tv_music_json(p_shop);
end;
$$;


revoke all on function public._tv_music_json(uuid)           from public, anon, authenticated;
revoke all on function public.admin_music(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_music(uuid, text, jsonb) to authenticated;
