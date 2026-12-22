-- Link de avaliação do Google: o barbeiro cola nos Ajustes; a senha do cliente
-- (depois do corte) e o letreiro da TV mostram "Avalie no Google".
alter table public.barbershop_settings add column if not exists google_review_url text;

alter function public.admin_get_settings(uuid) rename to _admin_get_settings_v17;
create function public.admin_get_settings(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return public._admin_get_settings_v17(p_shop) || (
    select jsonb_build_object('google_review_url', s.google_review_url) from public.barbershop_settings s where s.barbershop_id = p_shop);
end;
$$;

alter function public.admin_save_settings(uuid, jsonb) rename to _admin_save_settings_v14;
create function public.admin_save_settings(p_shop uuid, p_settings jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url text := nullif(btrim(coalesce(p_settings->>'google_review_url', '')), '');
begin
  perform public._admin_save_settings_v14(p_shop, p_settings);
  if v_url is not null and (
       char_length(v_url) > 300
       or v_url !~* '^https?://([a-z0-9-]+\.)*(google\.[a-z.]+|share\.google|g\.page|goo\.gl|g\.co)(/|$)') then
    raise exception 'INVALID_REVIEW_URL';
  end if;
  if p_settings ? 'google_review_url' then
    update public.barbershop_settings set google_review_url = v_url where barbershop_id = p_shop;
  end if;
  return public.admin_get_settings(p_shop);
end;
$$;

alter function public.get_public_queue(text) rename to _get_public_queue_v20;
create function public.get_public_queue(p_slug text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r jsonb := public._get_public_queue_v20(p_slug);
begin
  if (r->>'found')::boolean is not true or jsonb_typeof(r->'info') <> 'object' then
    return r;
  end if;
  return jsonb_set(r, '{info,google_review}', coalesce(to_jsonb(
    (select s.google_review_url from public.barbershop_settings s where s.barbershop_id = (r->'shop'->>'id')::uuid)), 'null'::jsonb));
end;
$$;

revoke all on function public._admin_get_settings_v17(uuid)          from public, anon, authenticated;
revoke all on function public._admin_save_settings_v14(uuid, jsonb)  from public, anon, authenticated;
revoke all on function public._get_public_queue_v20(text)            from public, anon, authenticated;
revoke all on function public.admin_get_settings(uuid)               from public, anon, authenticated;
revoke all on function public.admin_save_settings(uuid, jsonb)       from public, anon, authenticated;
revoke all on function public.get_public_queue(text)                 from public, anon, authenticated;
grant execute on function public.admin_get_settings(uuid)            to authenticated;
grant execute on function public.admin_save_settings(uuid, jsonb)    to authenticated;
grant execute on function public.get_public_queue(text)              to anon, authenticated;
