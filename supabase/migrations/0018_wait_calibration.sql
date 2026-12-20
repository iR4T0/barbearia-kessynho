-- 0018_wait_calibration.sql — Tempo de espera mais certo
--
-- Antes: a média do corte era "iniciar atendimento" -> "finalizar". Quem chama
-- pelo controle da TV não aperta "iniciar" (a TV inicia e finaliza no mesmo
-- instante), então esses cortes davam 0 min e eram descartados, e a espera ficava
-- presa nos 30 min padrão. Além disso, "Chamar de novo" troca o called_at.
--
-- Agora:
--  1. Cada corte conta do momento em que a senha foi chamada (a 1ª vez) até
--     finalizar: é o tempo real que cada cliente ocupa o barbeiro.
--  2. A média usa os últimos 12 cortes da barbearia (até 60 dias), não só os de
--     hoje: já começa o dia calibrada. Usa a mediana, que não se deixa levar por
--     um corte que demorou muito ou um clique errado. Com 1 corte só, mistura
--     com o tempo padrão dos Ajustes.
--  3. A espera desconta o tempo que o cliente da cadeira já está sendo atendido.

alter table public.tickets add column first_called_at timestamptz;
update public.tickets set first_called_at = called_at where called_at is not null;

create function public._tickets_first_called()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'called' and (tg_op = 'INSERT' or old.status is distinct from 'called') then
    new.first_called_at := coalesce(new.called_at, public.app_now());
  end if;
  return new;
end;
$$;

create trigger tickets_first_called
before insert or update of status on public.tickets
for each row execute function public._tickets_first_called();

create or replace function public._avg_service_minutes(p_queue_id uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop    uuid;
  v_default numeric;
  v_med     numeric;
  v_sum     numeric;
  v_samples integer;
begin
  select q.barbershop_id, s.default_service_minutes into v_shop, v_default
  from public.queues q
  join public.barbershop_settings s on s.barbershop_id = q.barbershop_id
  where q.id = p_queue_id;
  v_default := coalesce(v_default, 30);

  -- Últimos 12 cortes concluídos; fora de 4 min a 2 h é clique errado ou esquecimento.
  select percentile_cont(0.5) within group (order by m), sum(m), count(*)
    into v_med, v_sum, v_samples
  from (
    select extract(epoch from (t.finished_at - coalesce(t.first_called_at, t.called_at, t.started_at))) / 60.0 as m
    from public.tickets t
    join public.queues q on q.id = t.queue_id
    where q.barbershop_id = v_shop
      and t.status = 'done'
      and t.finished_at is not null
      and coalesce(t.first_called_at, t.called_at, t.started_at) is not null
      and t.finished_at > public.app_now() - interval '60 days'
      and extract(epoch from (t.finished_at - coalesce(t.first_called_at, t.called_at, t.started_at))) / 60.0 between 4 and 120
    order by t.finished_at desc
    limit 12
  ) x;

  if v_samples >= 2 then
    return round(v_med::numeric, 1);
  elsif v_samples = 1 then
    return round((v_sum + v_default) / 2, 1);
  end if;
  return v_default;
end;
$$;

-- Espera para quem tem N pessoas à frente (contando quem está na cadeira).
create or replace function public._estimate_wait_minutes(p_queue_id uuid, p_ahead integer)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_avg     numeric;
  v_since   timestamptz;
  v_elapsed numeric;
begin
  if p_ahead is null or p_ahead < 0 then
    return null;
  end if;
  if p_ahead = 0 then
    return 0;
  end if;
  v_avg := public._avg_service_minutes(p_queue_id);

  select min(coalesce(t.first_called_at, t.called_at)) into v_since
  from public.tickets t
  where t.queue_id = p_queue_id and t.status in ('called', 'in_service');

  if v_since is null then
    return ceil(p_ahead * v_avg)::integer;
  end if;
  -- Quem está na cadeira: falta a média menos o que já passou (no mínimo 1/4 da média).
  v_elapsed := greatest(extract(epoch from (public.app_now() - v_since)) / 60.0, 0);
  return ceil((p_ahead - 1) * v_avg + greatest(v_avg - v_elapsed, v_avg / 4))::integer;
end;
$$;

revoke all on function public._avg_service_minutes(uuid)            from public, anon, authenticated;
revoke all on function public._estimate_wait_minutes(uuid, integer) from public, anon, authenticated;
revoke all on function public._tickets_first_called()               from public, anon, authenticated;
