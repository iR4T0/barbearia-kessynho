-- Som da chamada na TV: liga/desliga, tipo de som e volume, nos Ajustes do barbeiro.
alter table public.barbershop_settings
  add column if not exists call_sound_on boolean not null default true,
  add column if not exists call_sound_type text not null default 'recepcao',
  add column if not exists call_sound_volume integer not null default 70;

alter function public.admin_get_settings(uuid) rename to _admin_get_settings_v21;
create function public.admin_get_settings(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return public._admin_get_settings_v21(p_shop) || (
    select jsonb_build_object(
      'call_sound_on', s.call_sound_on,
      'call_sound_type', s.call_sound_type,
      'call_sound_volume', s.call_sound_volume)
    from public.barbershop_settings s where s.barbershop_id = p_shop);
end;
$$;

alter function public.admin_save_settings(uuid, jsonb) rename to _admin_save_settings_v21;
create function public.admin_save_settings(p_shop uuid, p_settings jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_type text := p_settings->>'call_sound_type';
  v_vol  text := p_settings->>'call_sound_volume';
begin
  perform public._admin_save_settings_v21(p_shop, p_settings);
  if p_settings ? 'call_sound_type' and (v_type is null or v_type not in ('recepcao', 'dimdom', 'sino')) then
    raise exception 'INVALID_CALL_SOUND';
  end if;
  if p_settings ? 'call_sound_volume' and (v_vol is null or v_vol !~ '^\d{1,3}$' or v_vol::int > 100) then
    raise exception 'INVALID_CALL_SOUND';
  end if;
  update public.barbershop_settings set
    call_sound_on     = case when p_settings ? 'call_sound_on' then coalesce((p_settings->>'call_sound_on')::boolean, true) else call_sound_on end,
    call_sound_type   = case when p_settings ? 'call_sound_type' then v_type else call_sound_type end,
    call_sound_volume = case when p_settings ? 'call_sound_volume' then v_vol::int else call_sound_volume end
  where barbershop_id = p_shop;
  return public.admin_get_settings(p_shop);
end;
$$;

alter function public.get_public_queue(text) rename to _get_public_queue_v21;
create function public.get_public_queue(p_slug text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r jsonb := public._get_public_queue_v21(p_slug);
begin
  if (r->>'found')::boolean is not true or jsonb_typeof(r->'info') <> 'object' then
    return r;
  end if;
  return jsonb_set(r, '{info,call_sound}', coalesce((
    select jsonb_build_object('on', s.call_sound_on, 'type', s.call_sound_type, 'volume', s.call_sound_volume)
      from public.barbershop_settings s where s.barbershop_id = (r->'shop'->>'id')::uuid), 'null'::jsonb));
end;
$$;

revoke all on function public._admin_get_settings_v21(uuid)          from public, anon, authenticated;
revoke all on function public._admin_save_settings_v21(uuid, jsonb)  from public, anon, authenticated;
revoke all on function public._get_public_queue_v21(text)            from public, anon, authenticated;
revoke all on function public.admin_get_settings(uuid)               from public, anon, authenticated;
revoke all on function public.admin_save_settings(uuid, jsonb)       from public, anon, authenticated;
revoke all on function public.get_public_queue(text)                 from public, anon, authenticated;
grant execute on function public.admin_get_settings(uuid)            to authenticated;
grant execute on function public.admin_save_settings(uuid, jsonb)    to authenticated;
grant execute on function public.get_public_queue(text)              to anon, authenticated;
