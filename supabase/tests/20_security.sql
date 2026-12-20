-- =============================================================================
-- Segurança: RLS, permissões, vazamento de dados e isolamento entre barbearias
-- (executa depois de 10_rules_and_flow.sql, reaproveitando os dados criados)
-- =============================================================================
\i supabase/tests/macros.psql

:as_root
select id as shop_a from public.barbershops where slug = 'barbearia-a' \gset
select id as shop_b from public.barbershops where slug = 'barbearia-b' \gset
select t.at('2027-01-09 11:00:00-03');

-- Dados: A já tem senhas de 09/01. Criamos uma senha com telefone em A e dados em B.
:as_anon
select public.issue_ticket_online('barbearia-a', 'Cliente Privado', '(71) 98888-7777', null) as mine \gset
select (:'mine'::jsonb)->>'token' as tok_a \gset

:as_b
select public.admin_open_queue(:'shop_b') as x \gset
select (public.admin_add_walkin(:'shop_b', 'Cliente da Barbearia B', '11 97777-0000'))->>'id' as tid_b \gset

:as_root
select t.tid(:'shop_a', '2027-01-09', 1) as tid_a \gset
select t.ok('preparacao: senha da A existe', :'tid_a' is not null);

\echo '--- Estrutura: RLS ligado, Realtime, grants minimos ---'
select t.eq('RLS ligado em todas as tabelas de public',
  (select count(*) from pg_tables where schemaname = 'public' and not rowsecurity)::text, '0');
select t.eq('Realtime publica as 3 tabelas esperadas',
  (select string_agg(tablename::text, ',' order by tablename::text) from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'),
  'queue_public_state,queues,tickets');
select t.eq('anon so executa a API publica',
  (select string_agg(p.proname::text, ',' order by p.proname collate "C")
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')),
  'get_public_queue,get_ticket_by_token,issue_ticket_online,tv_music_advance,tv_remote,withdraw_ticket_by_token');
select t.eq('authenticated so executa API publica + admin + is_staff',
  (select string_agg(p.proname::text, ',' order by p.proname collate "C")
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  'admin_add_walkin,admin_advance,admin_call_next,admin_cancel_ticket,admin_close_queue,admin_dashboard,admin_finish_service,admin_get_history,admin_get_settings,admin_me,admin_music,admin_open_queue,admin_open_queue,admin_pause_queue,admin_recall_ticket,admin_restore_ticket,admin_resume_queue,admin_save_services,admin_save_settings,admin_set_next_number,admin_set_notice,admin_set_start_number,admin_skip_ticket,admin_start_service,get_public_queue,get_ticket_by_token,is_staff,issue_ticket_online,tv_music_advance,tv_remote,withdraw_ticket_by_token');
select t.eq('ninguem de fora escreve em tabelas (INSERT/UPDATE/DELETE/TRUNCATE)',
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('anon'), ('authenticated')) r(rolname)
    cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(priv)
   where n.nspname = 'public' and c.relkind = 'r'
     and has_table_privilege(r.rolname, c.oid, p.priv))::text, '0');
select t.eq('anon so le queue_public_state',
  (select string_agg(c.relname::text, ',' order by c.relname::text) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('anon', c.oid, 'SELECT')),
  'queue_public_state');

\echo '--- Cliente anonimo (sem login) ---'
:as_anon
select t.raises('anon nao le tickets',         $$select count(*) from public.tickets$$, 'permission denied');
select t.raises('anon nao le action_log',      $$select count(*) from public.action_log$$, 'permission denied');
select t.raises('anon nao le queues',          $$select count(*) from public.queues$$, 'permission denied');
select t.raises('anon nao le barbershops',     $$select count(*) from public.barbershops$$, 'permission denied');
select t.raises('anon nao le equipe',          $$select count(*) from public.barbershop_staff$$, 'permission denied');
select t.raises('anon nao le configuracoes',   $$select count(*) from public.barbershop_settings$$, 'permission denied');
select t.ok('anon le o estado publico', (select count(*) from public.queue_public_state) > 0);
select t.eq('estado publico nao tem colunas de dados pessoais',
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'queue_public_state'
      and (column_name ilike '%name%' or column_name ilike '%phone%' or column_name ilike '%token%'))::text, '0');
select t.raises('anon nao insere senha',       $$insert into public.tickets (queue_id, barbershop_id, number, customer_name, source, public_token, issued_at) values (gen_random_uuid(), gen_random_uuid(), 99, 'Hacker', 'online', repeat('a', 64), now())$$, 'permission denied');
select t.raises('anon nao altera senha',       $$update public.tickets set status = 'done'$$, 'permission denied');
select t.raises('anon nao apaga senha',        $$delete from public.tickets$$, 'permission denied');
select t.raises('anon nao altera estado publico', $$update public.queue_public_state set waiting_count = 0$$, 'permission denied');
select t.raises('anon nao apaga estado publico',  $$delete from public.queue_public_state$$, 'permission denied');
select t.raises('anon nao altera fila',        $$update public.queues set last_number = 0$$, 'permission denied');
select t.raises('anon nao chama admin_dashboard', format($$select public.admin_dashboard(%L)$$, :'shop_a'), 'permission denied');
select t.raises('anon nao chama admin_call_next', format($$select public.admin_call_next(%L)$$, :'shop_a'), 'permission denied');
select t.raises('anon nao chama admin_me',        $$select public.admin_me()$$, 'permission denied');
select t.raises('anon nao chama admin_cancel_ticket', format($$select public.admin_cancel_ticket(%L)$$, :'tid_a'), 'permission denied');
select t.raises('anon nao chama _issue_ticket (interna)', format($$select public._issue_ticket(%L, 'X Y', null, 'walk_in', null, null)$$, :'shop_a'), 'permission denied');
select t.raises('anon nao chama refresh_queue_public_state', $$select public.refresh_queue_public_state(gen_random_uuid())$$, 'permission denied');
select t.raises('anon nao chama bootstrap_barbershop', $$select public.bootstrap_barbershop('Hack', 'hack', 'a@test.local')$$, 'permission denied');
select t.raises('anon nao chama _log_action', format($$select public._log_action(%L, null, null, null, 'system', 'fake', '{}')$$, :'shop_a'), 'permission denied');

\echo '--- Token individual: so enxerga a propria senha ---'
select public.get_ticket_by_token(:'tok_a') as v \gset
select t.eq('token valido encontra a propria senha', (:'v'::jsonb)->'ticket'->>'name', 'Cliente Privado');
select t.eq('chaves da resposta (nivel raiz)',
  (select string_agg(k, ',' order by k) from jsonb_object_keys(:'v'::jsonb) k),
  'alert_threshold,can_withdraw,estimated_wait_minutes,found,notice,people_ahead,position,queue,shop,ticket,token');
select t.eq('chaves do bloco ticket',
  (select string_agg(k, ',' order by k) from jsonb_object_keys((:'v'::jsonb)->'ticket') k),
  'called_at,cancel_reason,finished_at,issued_at,name,number,service,source,status');
select t.ok('resposta nao contem telefone do dono',      not ((:'v'::jsonb)::text like '%98888%'));
select t.ok('resposta nao contem nomes de outros clientes', not ((:'v'::jsonb)::text like '%Rajada%'));
select t.ok('resposta nao contem dados de outra barbearia', not ((:'v'::jsonb)::text like '%Barbearia B%'));
select t.eq('token e da barbearia certa', (:'v'::jsonb)->'shop'->>'slug', 'barbearia-a');
select t.eq('token invalido (null)',          public.get_ticket_by_token(null)->>'found', 'false');
select t.eq('token invalido (vazio)',         public.get_ticket_by_token('')->>'found', 'false');
select t.eq('token invalido (curto)',         public.get_ticket_by_token('abc')->>'found', 'false');
select t.eq('token inexistente (formato ok)', public.get_ticket_by_token(repeat('f', 64))->>'found', 'false');
select t.eq('token com injecao de SQL',       public.get_ticket_by_token($q$' or '1'='1$q$)->>'found', 'false');
select t.ok('estado publico nao vaza telefones nem sobrenomes (so 1o nome das proximas, 0020)',
  not (public.get_public_queue('barbearia-a')::text ~* '(phone|Cliente Privado|98888)'));

\echo '--- Usuario logado que NAO e da equipe ---'
:as_c
select t.eq('RLS: nao ve senhas',    (select count(*) from public.tickets)::text, '0');
select t.eq('RLS: nao ve historico', (select count(*) from public.action_log)::text, '0');
select t.eq('RLS: nao ve filas',     (select count(*) from public.queues)::text, '0');
select t.eq('RLS: nao ve barbearias',(select count(*) from public.barbershops)::text, '0');
select t.eq('RLS: nao ve equipe',    (select count(*) from public.barbershop_staff)::text, '0');
select t.raises('admin_me',               $$select public.admin_me()$$, 'NOT_AUTHORIZED');
select t.raises('admin_dashboard',        format($$select public.admin_dashboard(%L)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('admin_get_history',      format($$select public.admin_get_history(%L)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('admin_open_queue',       format($$select public.admin_open_queue(%L)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('admin_pause_queue',      format($$select public.admin_pause_queue(%L)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('admin_resume_queue',     format($$select public.admin_resume_queue(%L)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('admin_close_queue',      format($$select public.admin_close_queue(%L)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('admin_add_walkin',       format($$select public.admin_add_walkin(%L, 'Invasor', null)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('admin_call_next',        format($$select public.admin_call_next(%L)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('admin_start_service',    format($$select public.admin_start_service(%L)$$, :'tid_a'), 'NOT_AUTHORIZED');
select t.raises('admin_finish_service',   format($$select public.admin_finish_service(%L)$$, :'tid_a'), 'NOT_AUTHORIZED');
select t.raises('admin_skip_ticket',      format($$select public.admin_skip_ticket(%L)$$, :'tid_a'), 'NOT_AUTHORIZED');
select t.raises('admin_restore_ticket',   format($$select public.admin_restore_ticket(%L)$$, :'tid_a'), 'NOT_AUTHORIZED');
select t.raises('admin_cancel_ticket',    format($$select public.admin_cancel_ticket(%L)$$, :'tid_a'), 'NOT_AUTHORIZED');
select t.raises('escrita direta em tickets',  $$update public.tickets set status = 'done'$$, 'permission denied');
select t.raises('escrita direta em queues',   $$delete from public.queues$$, 'permission denied');
select t.raises('escrita direta na equipe (auto-promocao)', format($$insert into public.barbershop_staff (barbershop_id, user_id) values (%L, %L)$$, :'shop_a', :'u_c'), 'permission denied');

\echo '--- Barbeiro da barbearia B nao acessa a barbearia A ---'
:as_b
select t.eq('B ve apenas a propria senha', (select count(*) from public.tickets)::text, '1');
select t.eq('B nao ve senhas da A', (select count(*) from public.tickets where barbershop_id = :'shop_a')::text, '0');
select t.eq('B nao ve historico da A', (select count(*) from public.action_log where barbershop_id = :'shop_a')::text, '0');
select t.eq('B ve so a propria barbearia', (select string_agg(slug, ',') from public.barbershops), 'barbearia-b');
select t.eq('admin_me da B', public.admin_me()->'barbershop'->>'slug', 'barbearia-b');
select t.raises('B nao abre dashboard da A',  format($$select public.admin_dashboard(%L)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('B nao chama senha da A',     format($$select public.admin_call_next(%L)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('B nao adiciona presencial na A', format($$select public.admin_add_walkin(%L, 'Invasor', null)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('B nao fecha fila da A',     format($$select public.admin_close_queue(%L)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.raises('B nao cancela senha da A',   format($$select public.admin_cancel_ticket(%L)$$, :'tid_a'), 'NOT_AUTHORIZED');
select t.raises('B nao pula senha da A',      format($$select public.admin_skip_ticket(%L)$$, :'tid_a'), 'NOT_AUTHORIZED');
select t.raises('B nao le historico da A',    format($$select public.admin_get_history(%L)$$, :'shop_a'), 'NOT_AUTHORIZED');
select t.ok('dashboard da B nao tem dados da A', not (public.admin_dashboard(:'shop_b')::text ~ '(Rajada|Cliente Privado|98888)'));
select t.eq('dashboard da B mostra o telefone dos proprios clientes', public.admin_dashboard(:'shop_b')->'tickets'->0->>'phone', '11977770000');
select t.raises('B nao escreve em tickets', $$update public.tickets set customer_name = 'x'$$, 'permission denied');
select t.raises('B nao apaga historico',    $$delete from public.action_log$$, 'permission denied');

\echo '--- Barbeiro da barbearia A: acesso legitimo ---'
:as_a
select t.eq('admin_me da A', public.admin_me()->'barbershop'->>'slug', 'barbearia-a');
select t.ok('A ve as proprias senhas', (select count(*) from public.tickets) >= 5);
select t.eq('A nao ve senhas da B', (select count(*) from public.tickets where barbershop_id = :'shop_b')::text, '0');
select t.eq('A ve a propria equipe', (select count(*) from public.barbershop_staff)::text, '1');
select t.eq('dashboard da A traz telefone ao barbeiro', (select count(*) from jsonb_array_elements(public.admin_dashboard(:'shop_a')->'tickets') x where x->>'phone' = '71988887777')::text, '1');
select t.raises('A nao altera historico', $$update public.action_log set action = 'x'$$, 'permission denied');
select t.raises('A nao apaga historico',  $$delete from public.action_log$$, 'permission denied');
select t.raises('A nao insere senha direto', $$insert into public.tickets (queue_id, barbershop_id, number, customer_name, source, public_token, issued_at) values (gen_random_uuid(), gen_random_uuid(), 99, 'x', 'online', repeat('a', 64), now())$$, 'permission denied');
select t.raises('A nao se promove / altera equipe', $$update public.barbershop_staff set role = 'owner'$$, 'permission denied');

\echo '--- Integridade no banco (mesmo ignorando as funcoes) ---'
:as_root
select t.raises('UNIQUE (fila, numero)', format($$insert into public.tickets (queue_id, barbershop_id, number, customer_name, source, public_token, issued_at) select queue_id, barbershop_id, 1, 'Dup', 'online', repeat('b', 64), now() from public.tickets where id = %L$$, :'tid_a'), 'duplicate key');
select t.raises('apenas uma senha chamada/em atendimento por fila', format($$update public.tickets set status = 'called' where queue_id = (select queue_id from public.tickets where id = %L) and number in (1, 2)$$, :'tid_a'), 'duplicate key');
select t.raises('token com formato invalido', format($$update public.tickets set public_token = 'curto' where id = %L$$, :'tid_a'), 'violates check constraint');
select t.raises('fuso invalido', format($$update public.barbershop_settings set timezone = 'Marte/Olympus' where barbershop_id = %L$$, :'shop_a'), 'INVALID_TIMEZONE');

\echo 'SEGURANCA: TODOS OS TESTES PASSARAM'
