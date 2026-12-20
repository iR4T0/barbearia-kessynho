-- =============================================================================
-- 0012: "Recado do dia"
-- O barbeiro escreve um aviso curto ("Volto às 13h", "Hoje fecho às 17h") que
-- aparece na página do cliente, na tela da senha e na TV. O recado vale só no
-- dia em que foi escrito (no fuso da barbearia): no dia seguinte some sozinho.
-- =============================================================================

alter table public.barbershops
  add column notice        text check (notice is null or char_length(notice) between 2 and 140),
  add column notice_set_at timestamptz;

-- Recado válido hoje, ou null.
create function public._shop_notice(p_shop uuid)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select case
    when b.notice is not null and b.notice_set_at is not null
         and (b.notice_set_at at time zone s.timezone)::date = (public.app_now() at time zone s.timezone)::date
    then jsonb_build_object('text', b.notice, 'set_at', b.notice_set_at)
  end
  from public.barbershops b
  join public.barbershop_settings s on s.barbershop_id = b.id
  where b.id = p_shop
$$;

-- ---------------------------------------------------------------- página pública
alter function public.get_public_queue(text) rename to _get_public_queue_v11;

create function public.get_public_queue(p_slug text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v jsonb := public._get_public_queue_v11(p_slug);
begin
  if (v->>'found')::boolean is not true then
    return v;
  end if;
  return v || jsonb_build_object('notice', public._shop_notice((v->'shop'->>'id')::uuid));
end;
$$;

-- ---------------------------------------------------------------- tela da senha
alter function public._ticket_customer_json(uuid) rename to _ticket_customer_json_v7;

create function public._ticket_customer_json(p_ticket_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_shop uuid;
begin
  select t.barbershop_id into v_shop from public.tickets t where t.id = p_ticket_id;
  return public._ticket_customer_json_v7(p_ticket_id)
         || jsonb_build_object('notice', public._shop_notice(v_shop));
end;
$$;

-- ---------------------------------------------------------------- painel
alter function public.admin_dashboard(uuid) rename to _admin_dashboard_v4;

create function public.admin_dashboard(p_shop uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return public._admin_dashboard_v4(p_shop)
         || jsonb_build_object('notice', public._shop_notice(p_shop));
end;
$$;

-- ---------------------------------------------------------------- escrever / apagar
create function public.admin_set_notice(p_shop uuid, p_text text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := public._require_staff(p_shop);
  v_text  text := nullif(btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), '');
begin
  if v_text is not null and char_length(v_text) not between 2 and 140 then
    raise exception 'INVALID_NOTICE';
  end if;

  update public.barbershops
     set notice = v_text,
         notice_set_at = case when v_text is null then null else public.app_now() end
   where id = p_shop;

  perform public._log_action(p_shop, null, null, v_actor, 'barber',
    case when v_text is null then 'notice_cleared' else 'notice_set' end,
    case when v_text is null then '{}'::jsonb else jsonb_build_object('text', v_text) end);

  -- Avisa quem está com a página aberta.
  perform public.refresh_queue_public_state(q.id)
     from public.queues q
    where q.barbershop_id = p_shop and q.status <> 'closed';

  return public._shop_notice(p_shop);
end;
$$;

revoke all on function public._shop_notice(uuid)                 from public, anon, authenticated;
revoke all on function public._get_public_queue_v11(text)        from public, anon, authenticated;
revoke all on function public._ticket_customer_json_v7(uuid)     from public, anon, authenticated;
revoke all on function public._ticket_customer_json(uuid)        from public, anon, authenticated;
revoke all on function public._admin_dashboard_v4(uuid)          from public, anon, authenticated;
revoke all on function public.get_public_queue(text)             from public, anon, authenticated;
revoke all on function public.admin_dashboard(uuid)              from public, anon, authenticated;
revoke all on function public.admin_set_notice(uuid, text)       from public, anon, authenticated;

grant execute on function public.get_public_queue(text)       to anon, authenticated;
grant execute on function public.admin_dashboard(uuid)        to authenticated;
grant execute on function public.admin_set_notice(uuid, text) to authenticated;
