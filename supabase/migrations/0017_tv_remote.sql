-- =============================================================================
-- 0017: Pesquisar e tocar música pela própria TV, com o controle remoto
-- A TV é pública, então ela só manda na música com o "código da TV" (6 números),
-- que o barbeiro vê no painel e digita uma vez na TV (fica guardado nela).
-- =============================================================================

alter table public.barbershop_settings
  add column tv_code text not null default lpad((floor(random() * 1000000))::int::text, 6, '0');

-- A mesma lógica do painel, sem exigir login (quem chama confere a permissão).
create function public._music_apply(p_shop uuid, p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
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

create or replace function public.admin_music(p_shop uuid, p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public._require_staff(p_shop);
  return public._music_apply(p_shop, p_action, p_payload);
end;
$$;

-- Controle remoto da TV: confere o código e só deixa tocar, pular, pausar e volume.
create function public.tv_remote(p_slug text, p_code text, p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_shop uuid;
  v_code text;
  v_key  text;
begin
  select b.id, s.tv_code, s.youtube_api_key into v_shop, v_code, v_key
    from public.barbershops b join public.barbershop_settings s on s.barbershop_id = b.id
   where b.slug = p_slug;
  if v_shop is null then
    raise exception 'SHOP_NOT_FOUND';
  end if;
  if p_code is null or btrim(p_code) <> v_code then
    perform pg_sleep(1); -- deixa tentar código no chute bem devagar
    raise exception 'INVALID_TV_CODE';
  end if;
  if p_action = 'check' then
    return jsonb_build_object('ok', true, 'youtube_api_key', v_key);
  end if;
  if p_action not in ('add', 'skip', 'back', 'next', 'prev', 'pause', 'resume', 'volume') then
    raise exception 'INVALID_ACTION';
  end if;
  return public._music_apply(v_shop, p_action, p_payload);
end;
$$;

-- Ajustes mostram o código da TV
alter function public.admin_get_settings(uuid) rename to _admin_get_settings_v15;
create function public.admin_get_settings(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return public._admin_get_settings_v15(p_shop) || (
    select jsonb_build_object('tv_code', s.tv_code) from public.barbershop_settings s where s.barbershop_id = p_shop);
end;
$$;

revoke all on function public._music_apply(uuid, text, jsonb)            from public, anon, authenticated;
revoke all on function public._admin_get_settings_v15(uuid)              from public, anon, authenticated;
revoke all on function public.admin_music(uuid, text, jsonb)             from public, anon, authenticated;
revoke all on function public.admin_get_settings(uuid)                   from public, anon, authenticated;
revoke all on function public.tv_remote(text, text, text, jsonb)         from public, anon, authenticated;
grant execute on function public.admin_music(uuid, text, jsonb)          to authenticated;
grant execute on function public.admin_get_settings(uuid)                to authenticated;
grant execute on function public.tv_remote(text, text, text, jsonb)      to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Nome de quem foi chamado aparece na TV junto com a senha (pedido da barbearia).
-- Só o primeiro e o segundo nome de quem está na cadeira; quem aguarda continua sem nome.
alter function public.get_public_queue(text) rename to _get_public_queue_v16;
create function public.get_public_queue(p_slug text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r      jsonb := public._get_public_queue_v16(p_slug);
  v_name text;
begin
  if r->'queue' is null or jsonb_typeof(r->'queue') <> 'object' or r->'queue'->>'current_number' is null then
    return r;
  end if;
  select array_to_string((regexp_split_to_array(btrim(t.customer_name), '\s+'))[1:2], ' ') into v_name
    from public.tickets t
   where t.queue_id = (r->'queue'->>'id')::uuid
     and t.number = (r->'queue'->>'current_number')::int
     and t.status in ('called', 'in_service')
   limit 1;
  return jsonb_set(r, '{queue,current_name}', to_jsonb(v_name));
end;
$$;

revoke all on function public._get_public_queue_v16(text) from public, anon, authenticated;
revoke all on function public.get_public_queue(text)      from public, anon, authenticated;
grant execute on function public.get_public_queue(text)   to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Chamar senha pelo controle da TV: "Chamar próximo" encerra quem está na cadeira
-- e chama o próximo; "Chamar de novo" repete a chamada. Com o mesmo código da TV,
-- agindo em nome do dono da barbearia (fica no histórico como ação dele).
create or replace function public.tv_remote(p_slug text, p_code text, p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_shop  uuid;
  v_code  text;
  v_key   text;
  v_owner uuid;
  v_cur   public.tickets;
begin
  select b.id, s.tv_code, s.youtube_api_key into v_shop, v_code, v_key
    from public.barbershops b join public.barbershop_settings s on s.barbershop_id = b.id
   where b.slug = p_slug;
  if v_shop is null then
    raise exception 'SHOP_NOT_FOUND';
  end if;
  if p_code is null or btrim(p_code) <> v_code then
    perform pg_sleep(1); -- deixa tentar código no chute bem devagar
    raise exception 'INVALID_TV_CODE';
  end if;
  if p_action = 'check' then
    return jsonb_build_object('ok', true, 'youtube_api_key', v_key);
  end if;

  if p_action in ('call_next', 'recall') then
    select st.user_id into v_owner from public.barbershop_staff st
     where st.barbershop_id = v_shop order by st.created_at limit 1;
    if v_owner is null then
      raise exception 'NOT_AUTHORIZED';
    end if;
    -- Age como o barbeiro só dentro desta chamada.
    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated')::text, true);

    select t.* into v_cur from public.tickets t
     where t.barbershop_id = v_shop and t.status in ('called', 'in_service')
     order by t.called_at desc nulls last limit 1;

    if p_action = 'recall' then
      if v_cur.id is null then
        raise exception 'NO_CURRENT_TICKET';
      end if;
      if v_cur.status = 'called' then
        perform public.admin_recall_ticket(v_cur.id);
      end if;
      return public.get_public_queue(p_slug);
    end if;

    -- call_next: quem está na cadeira terminou; chama o próximo.
    if v_cur.id is not null then
      if v_cur.status = 'called' then
        perform public.admin_start_service(v_cur.id);
      end if;
      perform public.admin_finish_service(v_cur.id);
    end if;
    perform public.admin_call_next(v_shop);
    return public.get_public_queue(p_slug);
  end if;

  if p_action not in ('add', 'skip', 'back', 'next', 'prev', 'pause', 'resume', 'volume') then
    raise exception 'INVALID_ACTION';
  end if;
  return public._music_apply(v_shop, p_action, p_payload);
end;
$$;

revoke all on function public.tv_remote(text, text, text, jsonb)    from public, anon, authenticated;
grant execute on function public.tv_remote(text, text, text, jsonb) to anon, authenticated;
