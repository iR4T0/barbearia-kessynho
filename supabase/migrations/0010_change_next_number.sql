-- =============================================================================
-- 0010_change_next_number.sql — Mudar a numeração com a fila já aberta
-- =============================================================================
-- O barbeiro pode, a qualquer momento do dia:
--   * só as próximas: as senhas já entregues ficam como estão e a próxima
--     sai no número escolhido (precisa ser maior que a última emitida);
--   * renumerar: todas as senhas de hoje andam juntas, mantendo a ordem, e a
--     primeira do dia passa a ser o número escolhido (ex.: abriu em 001 por
--     engano e devia ser 250). O link de cada cliente continua o mesmo e a
--     tela dele mostra o número novo na hora.
-- =============================================================================

create function public.admin_set_next_number(p_shop uuid, p_next integer, p_renumber boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := public._require_staff(p_shop);
  q        public.queues := public._lock_today_queue(p_shop);
  v_min    integer;
  v_max    integer;
  v_offset integer;
begin
  if p_next is null or p_next < 1 or p_next > 9999 then
    raise exception 'INVALID_START_NUMBER';
  end if;
  if q.status = 'closed' then
    raise exception 'QUEUE_CLOSED';
  end if;

  select min(number), max(number) into v_min, v_max from public.tickets where queue_id = q.id;

  if v_min is null then
    -- Nenhuma senha ainda: só define o começo.
    update public.queues set last_number = p_next - 1 where id = q.id returning * into q;
    v_offset := 0;
  elsif p_renumber then
    v_offset := p_next - v_min;
    if v_max + v_offset > 9999 then
      raise exception 'INVALID_START_NUMBER';
    end if;
    if v_offset <> 0 then
      -- Em dois passos para não esbarrar na regra de número único durante a troca.
      update public.tickets set number = number + 100000 where queue_id = q.id;
      update public.tickets set number = number - 100000 + v_offset where queue_id = q.id;
      update public.queues set last_number = last_number + v_offset where id = q.id returning * into q;
    end if;
  else
    if p_next <= q.last_number then
      raise exception 'NEXT_NUMBER_TOO_LOW' using detail = q.last_number::text;
    end if;
    update public.queues set last_number = p_next - 1 where id = q.id returning * into q;
    v_offset := 0;
  end if;

  perform public._log_action(p_shop, q.id, null, v_actor, 'barber',
    case when p_renumber and v_min is not null then 'tickets_renumbered' else 'start_number_set' end,
    jsonb_build_object('number', p_next, 'offset', v_offset));
  return jsonb_build_object('queue_id', q.id, 'status', q.status, 'next_number', q.last_number + 1);
end;
$$;

-- A função antiga passa a usar a nova (mesmo comportamento quando não há senhas).
create or replace function public.admin_set_start_number(p_shop uuid, p_start integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return public.admin_set_next_number(p_shop, p_start, false);
end;
$$;

revoke all on function public.admin_set_next_number(uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.admin_set_next_number(uuid, integer, boolean) to authenticated;
