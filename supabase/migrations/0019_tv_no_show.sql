-- 0019_tv_no_show.sql — Mais funções no controle da TV
--  * "Não veio": a senha chamada perde a vez (vai para o fim se voltar) e a TV chama a próxima.
--  * "Chamar próximo" com ninguém esperando: só finaliza quem estava na cadeira
--    (antes dava erro e o último cliente do dia ficava na TV).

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

  if p_action in ('call_next', 'recall', 'no_show') then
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

    if p_action = 'no_show' then
      -- Chamou e não apareceu: perde a vez (se voltar, vai para o fim) e chama o próximo.
      if v_cur.id is null or v_cur.status <> 'called' then
        raise exception 'NO_CURRENT_TICKET';
      end if;
      perform public.admin_skip_ticket(v_cur.id);
    elsif v_cur.id is not null then
      -- call_next: quem está na cadeira terminou.
      if v_cur.status = 'called' then
        perform public.admin_start_service(v_cur.id);
      end if;
      perform public.admin_finish_service(v_cur.id);
    end if;
    -- Chama o próximo. Sem ninguém esperando, só encerra quem estava na cadeira
    -- (antes dava erro e o último cliente ficava preso na TV).
    begin
      perform public.admin_call_next(v_shop);
    exception when others then
      if sqlerrm <> 'NO_WAITING_TICKETS' or v_cur.id is null then
        raise;
      end if;
    end;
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
