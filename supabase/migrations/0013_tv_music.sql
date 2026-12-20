-- =============================================================================
-- 0013: Música do YouTube na TV
-- O barbeiro cola nos Ajustes o link de um vídeo ou playlist do YouTube; a TV
-- toca num cantinho e pausa sozinha quando uma senha é chamada.
-- =============================================================================

alter table public.barbershop_settings
  add column tv_youtube text check (tv_youtube is null or char_length(tv_youtube) <= 300);

-- ---------------------------------------------------------------- ler ajustes
alter function public.admin_get_settings(uuid) rename to _admin_get_settings_v11;

create function public.admin_get_settings(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return public._admin_get_settings_v11(p_shop) || jsonb_build_object(
    'tv_youtube', (select s.tv_youtube from public.barbershop_settings s where s.barbershop_id = p_shop));
end;
$$;

-- ---------------------------------------------------------------- salvar ajustes
alter function public.admin_save_settings(uuid, jsonb) rename to _admin_save_settings_v11;

create function public.admin_save_settings(p_shop uuid, p_settings jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url text := nullif(btrim(coalesce(p_settings->>'tv_youtube', '')), '');
begin
  -- Valida a equipe e os outros campos (e salva) primeiro; erro aqui desfaz tudo.
  perform public._admin_save_settings_v11(p_shop, p_settings);

  if v_url is not null and (
       char_length(v_url) > 300
       or v_url !~* '^(https?://)?((www|m|music)\.)?(youtube\.com|youtu\.be)/') then
    raise exception 'INVALID_YOUTUBE';
  end if;

  update public.barbershop_settings set tv_youtube = v_url where barbershop_id = p_shop;

  perform public.refresh_queue_public_state(q.id)
     from public.queues q
    where q.barbershop_id = p_shop and q.status <> 'closed';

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
      'youtube', (select s.tv_youtube from public.barbershop_settings s where s.barbershop_id = v_id)));
end;
$$;

revoke all on function public._admin_get_settings_v11(uuid)          from public, anon, authenticated;
revoke all on function public._admin_save_settings_v11(uuid, jsonb)  from public, anon, authenticated;
revoke all on function public.admin_get_settings(uuid)               from public, anon, authenticated;
revoke all on function public.admin_save_settings(uuid, jsonb)       from public, anon, authenticated;
revoke all on function public.get_public_queue(text)                 from public, anon, authenticated;
grant execute on function public.admin_get_settings(uuid)         to authenticated;
grant execute on function public.admin_save_settings(uuid, jsonb) to authenticated;
grant execute on function public.get_public_queue(text)           to anon, authenticated;
