-- =============================================================================
-- Ajudantes de teste (aplicados DEPOIS das migrações; somente em ambiente de teste)
-- =============================================================================

-- Relógio controlável: a migração define app_now() = clock_timestamp().
-- Nos testes ele passa a obedecer à variável de sessão t.now.
create or replace function public.app_now()
returns timestamptz
language sql
volatile
set search_path = ''
as $$
  select coalesce(nullif(current_setting('t.now', true), '')::timestamptz, clock_timestamp())
$$;

create schema t;
grant usage on schema t to public;

create function t.eq(p_label text, p_actual text, p_expected text) returns void
language plpgsql as $$
begin
  if p_actual is not distinct from p_expected then
    raise notice 'ok   - %', p_label;
  else
    raise exception 'FALHOU - %: esperado [%] obtido [%]', p_label, p_expected, p_actual;
  end if;
end $$;

create function t.ok(p_label text, p_cond boolean) returns void
language plpgsql as $$
begin
  if coalesce(p_cond, false) then
    raise notice 'ok   - %', p_label;
  else
    raise exception 'FALHOU - %', p_label;
  end if;
end $$;

-- Define as claims JWT da sessão (como o PostgREST faz a cada requisição).
create function t.claims(p_json text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', p_json, false);
end $$;

-- Fixa o "agora" da aplicação.
create function t.at(p_ts text) returns void
language plpgsql as $$
begin
  perform set_config('t.now', p_ts, false);
end $$;

-- Para os testes de concorrência (pgbench aborta o cliente em erro SQL):
-- cada tentativa grava o resultado (token ou mensagem de erro) em t.race_log.
create table t.race_log (label text, result text);
grant all on t.race_log to public;

create function t.try_issue(p_label text, p_slug text, p_name text, p_phone text, p_request uuid) returns void
language plpgsql as $$
declare
  v jsonb;
begin
  v := public.issue_ticket_online(p_slug, p_name, p_phone, p_request);
  insert into t.race_log values (p_label, v->>'token');
exception when others then
  insert into t.race_log values (p_label, sqlerrm);
end $$;

create function t.try_call_next(p_shop uuid) returns text
language plpgsql as $$
begin
  perform public.admin_call_next(p_shop);
  return 'ok';
exception when others then
  return sqlerrm;
end $$;

-- Atalhos (rodam como dono, ignoram RLS) para localizar senhas nos testes.
create function t.tid(p_shop uuid, p_date date, p_number int) returns uuid
language sql security definer set search_path = '' as $$
  select t.id from public.tickets t join public.queues q on q.id = t.queue_id
   where q.barbershop_id = p_shop and q.queue_date = p_date and t.number = p_number
$$;

create function t.tok(p_shop uuid, p_date date, p_number int) returns text
language sql security definer set search_path = '' as $$
  select t.public_token from public.tickets t join public.queues q on q.id = t.queue_id
   where q.barbershop_id = p_shop and q.queue_date = p_date and t.number = p_number
$$;

create function t.status(p_shop uuid, p_date date, p_number int) returns text
language sql security definer set search_path = '' as $$
  select t.status::text from public.tickets t join public.queues q on q.id = t.queue_id
   where q.barbershop_id = p_shop and q.queue_date = p_date and t.number = p_number
$$;

-- Executa p_stmt e exige que falhe com mensagem contendo p_expected.
create function t.raises(p_label text, p_stmt text, p_expected text) returns void
language plpgsql as $$
declare
  v_msg text;
begin
  begin
    execute p_stmt;
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if position(p_expected in v_msg) > 0 then
      raise notice 'ok   - % (erro: %)', p_label, v_msg;
      return;
    end if;
    raise exception 'FALHOU - %: esperava erro [%] mas veio [%]', p_label, p_expected, v_msg;
  end;
  raise exception 'FALHOU - %: esperava erro [%] mas a chamada foi permitida', p_label, p_expected;
end $$;
