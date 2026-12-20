-- 0020_admin_advance.sql — Painel igual à TV: um botão "Chamar próximo"
--
-- O barbeiro não aperta mais "Iniciar atendimento" nem "Finalizar": chamar o
-- próximo já finaliza quem estava na cadeira (o tempo do corte conta da chamada
-- até aqui, ver 0018). "Não veio" passa a vez de quem foi chamado e chama o próximo.
--   p_action = 'next'    -> finaliza quem está na cadeira e chama o próximo
--   p_action = 'no_show' -> quem foi chamado perde a vez e chama o próximo
-- Sem ninguém esperando (ou fila pausada), só finaliza (ou passa a vez) e devolve null.

create function public.admin_advance(p_shop uuid, p_action text default 'next')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cur public.tickets;
  v_new jsonb;
begin
  perform public._require_staff(p_shop);
  if p_action not in ('next', 'no_show') then
    raise exception 'INVALID_ACTION';
  end if;

  select t.* into v_cur from public.tickets t
   where t.barbershop_id = p_shop and t.status in ('called', 'in_service')
   order by t.called_at desc nulls last limit 1;

  if p_action = 'no_show' then
    if v_cur.id is null or v_cur.status <> 'called' then
      raise exception 'NO_CURRENT_TICKET';
    end if;
    perform public.admin_skip_ticket(v_cur.id);
  elsif v_cur.id is not null then
    if v_cur.status = 'called' then
      perform public.admin_start_service(v_cur.id);
    end if;
    perform public.admin_finish_service(v_cur.id);
  end if;

  begin
    v_new := public.admin_call_next(p_shop);
  exception when others then
    if sqlerrm not in ('NO_WAITING_TICKETS', 'QUEUE_PAUSED') or v_cur.id is null then
      raise;
    end if;
    v_new := null;
  end;
  return v_new;
end;
$$;

revoke all on function public.admin_advance(uuid, text)    from public, anon, authenticated;
grant execute on function public.admin_advance(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- TV: primeiro nome também nas próximas senhas (pedido da barbearia), além do
-- nome de quem está na cadeira (0017). Só as 3 primeiras da fila e só o 1º nome.
alter function public.get_public_queue(text) rename to _get_public_queue_v17;
create function public.get_public_queue(p_slug text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r       jsonb := public._get_public_queue_v17(p_slug);
  v_names jsonb;
begin
  if r->'queue' is null or jsonb_typeof(r->'queue') <> 'object' or r->'queue'->>'id' is null then
    return r;
  end if;
  select coalesce(jsonb_object_agg(t.number::text, (regexp_split_to_array(btrim(t.customer_name), '\s+'))[1]), '{}'::jsonb)
    into v_names
    from public.tickets t
   where t.queue_id = (r->'queue'->>'id')::uuid
     and t.status = 'waiting'
     and t.number in (select (jsonb_array_elements_text(coalesce(r->'queue'->'next_numbers', '[]'::jsonb)))::int limit 3);
  return jsonb_set(r, '{queue,next_names}', v_names);
end;
$$;

revoke all on function public._get_public_queue_v17(text) from public, anon, authenticated;
revoke all on function public.get_public_queue(text)      from public, anon, authenticated;
grant execute on function public.get_public_queue(text)   to anon, authenticated;
