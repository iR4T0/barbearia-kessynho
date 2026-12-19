-- =============================================================================
-- Regras de negócio e fluxo completo da fila
-- =============================================================================
\i supabase/tests/macros.psql

:as_root
insert into auth.users (id, email) values
  (:'u_a', 'a@test.local'), (:'u_b', 'b@test.local'), (:'u_c', 'c@test.local');
select public.bootstrap_barbershop('Barbearia A', 'barbearia-a', 'a@test.local') as shop_a \gset
select public.bootstrap_barbershop('Barbearia B', 'barbearia-b', 'b@test.local') as shop_b \gset

\echo '--- Dias de funcionamento (America/Sao_Paulo) ---'
-- Sexta
:as_root
select t.at('2026-12-18 10:00:00-03');
:as_a
select t.raises('sexta: abrir fila bloqueado', format($$select public.admin_open_queue(%L)$$, :'shop_a'), 'NOT_OPERATING_DAY');
:as_anon
select t.eq('sexta: estado publico', public.get_public_queue('barbearia-a')->>'state', 'closed_day');
select t.raises('sexta: emitir senha bloqueado', $$select public.issue_ticket_online('barbearia-a','Joao',null,null)$$, 'NOT_OPERATING_DAY');

-- Fuso: em UTC já é sábado, em São Paulo ainda é sexta 23:30
:as_root
select t.at('2026-12-19 02:30:00+00');
:as_anon
select t.eq('fuso: UTC sabado mas SP sexta => bloqueado', public.get_public_queue('barbearia-a')->>'state', 'closed_day');

-- Fuso: em UTC já é domingo, em São Paulo ainda é sábado 22:30
:as_root
select t.at('2026-12-20 01:30:00+00');
:as_anon
select t.eq('fuso: UTC domingo mas SP sabado => liberado', public.get_public_queue('barbearia-a')->>'state', 'not_started');

-- Domingo
:as_root
select t.at('2026-12-20 12:00:00-03');
:as_a
select t.raises('domingo: abrir fila bloqueado', format($$select public.admin_open_queue(%L)$$, :'shop_a'), 'NOT_OPERATING_DAY');
:as_anon
select t.eq('domingo: estado publico', public.get_public_queue('barbearia-a')->>'state', 'closed_day');

\echo '--- Sabado 19/12: abertura e emissao ---'
:as_root
select t.at('2026-12-19 10:00:00-03');
:as_anon
select t.eq('sabado antes de abrir', public.get_public_queue('barbearia-a')->>'state', 'not_started');
select t.raises('emitir antes de abrir', $$select public.issue_ticket_online('barbearia-a','Joao',null,null)$$, 'QUEUE_NOT_OPEN');

:as_a
select (public.admin_open_queue(:'shop_a'))->>'status' as st \gset
select t.eq('abrir fila', :'st', 'open');
select (public.admin_open_queue(:'shop_a'))->>'status' as st \gset
select t.eq('abrir fila e idempotente', :'st', 'open');

:as_anon
select t.eq('estado publico aberto', public.get_public_queue('barbearia-a')->>'state', 'open');
select t.eq('fila vazia', public.get_public_queue('barbearia-a')->'queue'->>'waiting_count', '0');

-- Senha 1: nome com espaços e caracteres de controle
select public.issue_ticket_online('barbearia-a', E'  Joao   \tSilva ', null, null) as r \gset
select t.eq('senha #1 numero', (:'r'::jsonb)->'ticket'->>'number', '1');
select t.eq('senha #1 nome normalizado', (:'r'::jsonb)->'ticket'->>'name', 'Joao Silva');
select t.eq('senha #1 ninguem a frente', (:'r'::jsonb)->>'people_ahead', '0');
select t.eq('senha #1 posicao', (:'r'::jsonb)->>'position', '1');
select t.eq('senha #1 token 64 hex', ((:'r'::jsonb)->>'token' ~ '^[0-9a-f]{64}$')::text, 'true');
select t.ok('senha #1 resposta nao traz telefone', not ((:'r'::jsonb)::text like '%phone%'));

-- Senha 2 com telefone e request_id (idempotência)
select public.issue_ticket_online('barbearia-a', 'Maria', '(71) 99999-1234', '11111111-1111-1111-1111-111111111111') as r \gset
select t.eq('senha #2 numero', (:'r'::jsonb)->'ticket'->>'number', '2');
select t.eq('senha #2 pessoas a frente', (:'r'::jsonb)->>'people_ahead', '1');
select public.issue_ticket_online('barbearia-a', 'Maria', '(71) 99999-1234', '11111111-1111-1111-1111-111111111111') as r2 \gset
select t.eq('mesma requisicao devolve a mesma senha', (:'r2'::jsonb)->'ticket'->>'number', '2');
select t.eq('mesma requisicao devolve o mesmo token', (:'r2'::jsonb)->>'token', (:'r'::jsonb)->>'token');
select t.eq('idempotencia nao cria senha extra', (public.get_public_queue('barbearia-a'))->'queue'->>'issued_count', '2');

-- Duplicidade por telefone (várias formas de escrever o mesmo número)
select t.raises('telefone duplicado (so digitos)', $$select public.issue_ticket_online('barbearia-a','Outra',  '71999991234', null)$$, 'PHONE_ALREADY_HAS_TICKET');
select t.raises('telefone duplicado (+55)',        $$select public.issue_ticket_online('barbearia-a','Outra','+55 71 99999-1234', null)$$, 'PHONE_ALREADY_HAS_TICKET');

-- Validações
select t.raises('nome muito curto',  $$select public.issue_ticket_online('barbearia-a','A',null,null)$$, 'INVALID_NAME');
select t.raises('nome vazio',        $$select public.issue_ticket_online('barbearia-a','   ',null,null)$$, 'INVALID_NAME');
select t.raises('nome nulo',         $$select public.issue_ticket_online('barbearia-a',null,null,null)$$, 'INVALID_NAME');
select t.raises('nome gigante',      format($$select public.issue_ticket_online('barbearia-a',%L,null,null)$$, repeat('x', 61)), 'INVALID_NAME');
select t.raises('telefone curto',    $$select public.issue_ticket_online('barbearia-a','Pedro','12345',null)$$, 'INVALID_PHONE');
select t.raises('barbearia inexistente', $$select public.issue_ticket_online('nao-existe','Pedro',null,null)$$, 'SHOP_NOT_FOUND');
select t.eq('numeracao nao avanca com erro', public.get_public_queue('barbearia-a')->'queue'->>'issued_count', '2');

-- Presencial
:as_a
select (public.admin_add_walkin(:'shop_a', 'Pedro', null)) as w \gset
select t.eq('presencial #3 numero', (:'w'::jsonb)->>'number', '3');
select t.eq('presencial #3 origem', (:'w'::jsonb)->>'source', 'walk_in');
select (public.admin_add_walkin(:'shop_a', '   ', null)) as w \gset
select t.eq('presencial #4 nome padrao', (:'w'::jsonb)->>'name', 'Cliente presencial');

:as_anon
select t.eq('fila unica: aguardando=4', public.get_public_queue('barbearia-a')->'queue'->>'waiting_count', '4');
select t.eq('fila unica: proximas na ordem de emissao', (public.get_public_queue('barbearia-a')->'queue'->'next_numbers')::text, '[1, 2, 3, 4]');

\echo '--- Pausa / retomada: numeracao nao reinicia ---'
:as_a
select (public.admin_pause_queue(:'shop_a'))->>'status' as st \gset
select t.eq('pausar', :'st', 'paused');
select t.raises('pausar de novo', format($$select public.admin_pause_queue(%L)$$, :'shop_a'), 'INVALID_QUEUE_STATUS');
select t.raises('chamar durante pausa', format($$select public.admin_call_next(%L)$$, :'shop_a'), 'QUEUE_PAUSED');
select (public.admin_add_walkin(:'shop_a', 'Presencial na pausa', null))->>'number' as n \gset
select t.eq('presencial durante pausa continua a numeracao', :'n', '5');
:as_anon
select t.eq('estado publico pausado', public.get_public_queue('barbearia-a')->>'state', 'paused');
select t.raises('online durante pausa', $$select public.issue_ticket_online('barbearia-a','Carlos',null,null)$$, 'QUEUE_PAUSED');
:as_a
select (public.admin_resume_queue(:'shop_a'))->>'status' as st \gset
select t.eq('retomar', :'st', 'open');
select t.raises('retomar de novo', format($$select public.admin_resume_queue(%L)$$, :'shop_a'), 'INVALID_QUEUE_STATUS');
:as_anon
select public.issue_ticket_online('barbearia-a', 'Carlos', null, null)->'ticket'->>'number' as n \gset
select t.eq('apos retomar a numeracao continua (#6)', :'n', '6');

\echo '--- Chamar / iniciar / finalizar / pular / restaurar / cancelar ---'
:as_a
select (public.admin_call_next(:'shop_a')) as c \gset
select t.eq('chamar proximo => #1', (:'c'::jsonb)->>'number', '1');
select t.eq('status chamada', (:'c'::jsonb)->>'status', 'called');
select t.raises('nao chama outro com atendimento em andamento', format($$select public.admin_call_next(%L)$$, :'shop_a'), 'ACTIVE_TICKET_IN_PROGRESS');
:as_anon
select t.eq('publico: senha atual = 1', public.get_public_queue('barbearia-a')->'queue'->>'current_number', '1');
select t.eq('publico: aguardando = 5', public.get_public_queue('barbearia-a')->'queue'->>'waiting_count', '5');
select t.eq('#2: 1 pessoa a frente (a chamada)', public.get_ticket_by_token(t.tok(:'shop_a','2026-12-19',2))->>'people_ahead', '1');
select t.eq('#1: status called visto pelo cliente', public.get_ticket_by_token(t.tok(:'shop_a','2026-12-19',1))->'ticket'->>'status', 'called');

:as_a
select t.raises('iniciar senha que nao foi chamada', format($$select public.admin_start_service(%L)$$, t.tid(:'shop_a','2026-12-19',2)), 'INVALID_TICKET_STATUS');
select t.raises('finalizar antes de iniciar', format($$select public.admin_finish_service(%L)$$, t.tid(:'shop_a','2026-12-19',1)), 'INVALID_TICKET_STATUS');
select (public.admin_start_service(t.tid(:'shop_a','2026-12-19',1)))->>'status' as st \gset
select t.eq('iniciar atendimento', :'st', 'in_service');
select t.raises('nao chama outro durante atendimento', format($$select public.admin_call_next(%L)$$, :'shop_a'), 'ACTIVE_TICKET_IN_PROGRESS');
select (public.admin_finish_service(t.tid(:'shop_a','2026-12-19',1)))->>'status' as st \gset
select t.eq('finalizar atendimento', :'st', 'done');
select t.raises('finalizar duas vezes', format($$select public.admin_finish_service(%L)$$, t.tid(:'shop_a','2026-12-19',1)), 'INVALID_TICKET_STATUS');

-- Pular a chamada (cliente ausente) libera chamar o próximo
select (public.admin_call_next(:'shop_a'))->>'number' as n \gset
select t.eq('chamar #2', :'n', '2');
select (public.admin_skip_ticket(t.tid(:'shop_a','2026-12-19',2)))->>'status' as st \gset
select t.eq('pular #2', :'st', 'skipped');
select (public.admin_call_next(:'shop_a'))->>'number' as n \gset
select t.eq('apos pular, chama #3', :'n', '3');
:as_anon
select t.eq('publico: proximas nao incluem a pulada', (public.get_public_queue('barbearia-a')->'queue'->'next_numbers')::text, '[4, 5, 6]');
select t.eq('cliente pulado ve status skipped', public.get_ticket_by_token(t.tok(:'shop_a','2026-12-19',2))->'ticket'->>'status', 'skipped');

:as_a
select (public.admin_start_service(t.tid(:'shop_a','2026-12-19',3)))->>'status' as st \gset
select (public.admin_finish_service(t.tid(:'shop_a','2026-12-19',3)))->>'status' as st \gset
select t.eq('#3 concluida', :'st', 'done');

-- Restaurar: quem não apareceu perdeu a vez e volta para o FIM da fila
select (public.admin_restore_ticket(t.tid(:'shop_a','2026-12-19',2)))->>'status' as st \gset
select t.eq('restaurar #2', :'st', 'waiting');
select t.raises('restaurar quem nao esta pulada', format($$select public.admin_restore_ticket(%L)$$, t.tid(:'shop_a','2026-12-19',4)), 'INVALID_TICKET_STATUS');
:as_anon
select t.eq('publico: #2 restaurada vai para o fim', (public.get_public_queue('barbearia-a')->'queue'->'next_numbers')::text, '[4, 5, 6, 2]');
select t.eq('cliente #2 ve 3 pessoas na frente', public.get_ticket_by_token(t.tok(:'shop_a','2026-12-19',2))->>'people_ahead', '3');
select t.eq('cliente #4 continua o primeiro', public.get_ticket_by_token(t.tok(:'shop_a','2026-12-19',4))->>'people_ahead', '0');
:as_a
select (public.admin_call_next(:'shop_a'))->>'number' as n \gset
select t.eq('apos restaurar, chama #4 (a #2 perdeu a vez)', :'n', '4');

-- Cancelar em atendimento
select (public.admin_start_service(t.tid(:'shop_a','2026-12-19',4)))->>'status' as st \gset
select (public.admin_cancel_ticket(t.tid(:'shop_a','2026-12-19',4), E' Cliente   foi embora\t'))->>'status' as st \gset
select t.eq('cancelar em atendimento', :'st', 'cancelled');
:as_anon
select t.eq('cliente ve cancelamento', public.get_ticket_by_token(t.tok(:'shop_a','2026-12-19',4))->'ticket'->>'status', 'cancelled');
select t.eq('cliente ve o motivo', public.get_ticket_by_token(t.tok(:'shop_a','2026-12-19',4))->'ticket'->>'cancel_reason', 'Cliente foi embora');
:as_a
select t.raises('cancelar de novo', format($$select public.admin_cancel_ticket(%L)$$, t.tid(:'shop_a','2026-12-19',4)), 'INVALID_TICKET_STATUS');

\echo '--- Encerrar expediente ---'
select (public.admin_call_next(:'shop_a'))->>'number' as n \gset
select t.eq('chamar #5', :'n', '5');
select t.raises('nao encerra com atendimento em andamento', format($$select public.admin_close_queue(%L)$$, :'shop_a'), 'ACTIVE_TICKET_IN_PROGRESS');
select (public.admin_skip_ticket(t.tid(:'shop_a','2026-12-19',5)))->>'status' as st \gset
select (public.admin_close_queue(:'shop_a')) as c \gset
select t.eq('encerrar expediente', (:'c'::jsonb)->>'status', 'closed');
select t.eq('encerrar cancela quem ainda aguardava (#5 pulada, #6, #2)', (:'c'::jsonb)->>'cancelled', '3');
select t.raises('encerrar de novo', format($$select public.admin_close_queue(%L)$$, :'shop_a'), 'QUEUE_CLOSED');
select t.raises('chamar com fila encerrada', format($$select public.admin_call_next(%L)$$, :'shop_a'), 'QUEUE_CLOSED');
select t.raises('presencial com fila encerrada', format($$select public.admin_add_walkin(%L,'X Y',null)$$, :'shop_a'), 'QUEUE_CLOSED');
:as_anon
select t.eq('estado publico encerrado', public.get_public_queue('barbearia-a')->>'state', 'ended');
select t.raises('online com fila encerrada', $$select public.issue_ticket_online('barbearia-a','Carlos',null,null)$$, 'QUEUE_CLOSED');
select t.eq('cliente que aguardava ve motivo do cancelamento', public.get_ticket_by_token(t.tok(:'shop_a','2026-12-19',5))->'ticket'->>'cancel_reason', 'Expediente encerrado');
select t.eq('visao do cliente: fila encerrada', public.get_ticket_by_token(t.tok(:'shop_a','2026-12-19',5))->'queue'->>'state', 'ended');

-- Reabrir no mesmo dia: numeração continua (#7)
:as_a
select (public.admin_open_queue(:'shop_a'))->>'status' as st \gset
select t.eq('reabrir no mesmo sabado', :'st', 'open');
:as_anon
select public.issue_ticket_online('barbearia-a', 'Depois da reabertura', null, null)->'ticket'->>'number' as n \gset
select t.eq('numeracao continua apos reabrir (#7)', :'n', '7');

\echo '--- Painel e historico ---'
:as_a
select public.admin_dashboard(:'shop_a') as d \gset
select t.eq('painel: emitidas',    (:'d'::jsonb)->'counts'->>'issued', '7');
select t.eq('painel: aguardando',  (:'d'::jsonb)->'counts'->>'waiting', '1');
select t.eq('painel: atendidas',   (:'d'::jsonb)->'counts'->>'done', '2');
select t.eq('painel: canceladas',  (:'d'::jsonb)->'counts'->>'cancelled', '4');
select t.eq('painel: tickets listados', jsonb_array_length((:'d'::jsonb)->'tickets')::text, '7');
select t.ok('painel mostra telefone ao barbeiro', ((:'d'::jsonb)->'tickets'->1->>'phone') = '71999991234');
select t.ok('painel mostra origem', ((:'d'::jsonb)->'tickets'->2->>'source') = 'walk_in');
select public.admin_get_history(:'shop_a', 500) as h \gset
select t.ok('historico tem registros', jsonb_array_length((:'h'::jsonb)) >= 20);
select t.eq('historico: mais recente primeiro', (:'h'::jsonb)->0->>'action', 'ticket_issued');
select t.ok('historico nao guarda telefone', not ((:'h'::jsonb)::text like '%99999%'));

\echo '--- Novo sabado recomeca em 001; fila esquecida aberta e fechada sozinha ---'
:as_root
select t.at('2026-12-26 09:00:00-03');
:as_a
select (public.admin_open_queue(:'shop_a'))->>'status' as st \gset
select t.eq('novo sabado: abrir', :'st', 'open');
:as_anon
select public.issue_ticket_online('barbearia-a', 'Primeiro do dia', null, null)->'ticket'->>'number' as n \gset
select t.eq('novo sabado: recomeça em 1', :'n', '1');
select public.issue_ticket_online('barbearia-a', 'Segundo do dia', null, null)->'ticket'->>'number' as n \gset
:as_a
select (public.admin_call_next(:'shop_a'))->>'number' as n \gset
select (public.admin_start_service(t.tid(:'shop_a','2026-12-26',1)))->>'status' as st \gset
select t.eq('sabado 26: #1 em atendimento', :'st', 'in_service');
:as_root
select t.at('2026-12-27 10:00:00-03');
:as_anon
select t.eq('domingo: fila esquecida aparece como encerrada ao cliente', public.get_ticket_by_token(t.tok(:'shop_a','2026-12-26',2))->'queue'->>'state', 'ended');
select t.eq('domingo: estado publico bloqueado', public.get_public_queue('barbearia-a')->>'state', 'closed_day');
:as_a
select public.admin_dashboard(:'shop_a') as d \gset
select t.eq('domingo: painel sem fila', (:'d'::jsonb)->>'queue', null);
select t.eq('domingo: painel marca dia nao permitido', (:'d'::jsonb)->>'weekday_allowed', 'false');
select t.eq('fila esquecida: quem aguardava foi cancelado', t.status(:'shop_a','2026-12-26',2), 'cancelled');
select t.eq('fila esquecida: atendimento em andamento vira concluido', t.status(:'shop_a','2026-12-26',1), 'done');
:as_root
select t.eq('fila antiga fechada', (select status::text from public.queues where queue_date = '2026-12-26'), 'closed');

\echo '--- Limites de seguranca da fila ---'
:as_root
select t.at('2027-01-02 10:00:00-03');
update public.barbershop_settings set max_waiting = 2 where barbershop_id = :'shop_a';
:as_a
select public.admin_open_queue(:'shop_a') as x \gset
:as_anon
select public.issue_ticket_online('barbearia-a', 'Lotacao Um', null, null) as x \gset
select public.issue_ticket_online('barbearia-a', 'Lotacao Dois', null, null) as x \gset
select t.raises('fila cheia', $$select public.issue_ticket_online('barbearia-a','Lotacao Tres',null,null)$$, 'QUEUE_FULL');
:as_root
update public.barbershop_settings set max_waiting = 60 where barbershop_id = :'shop_a';

select t.at('2027-01-09 10:00:00-03');
update public.barbershop_settings set online_burst_limit = 3 where barbershop_id = :'shop_a';
:as_a
select public.admin_open_queue(:'shop_a') as x \gset
:as_anon
select public.issue_ticket_online('barbearia-a', 'Rajada Um', null, null) as x \gset
select public.issue_ticket_online('barbearia-a', 'Rajada Dois', null, null) as x \gset
select public.issue_ticket_online('barbearia-a', 'Rajada Tres', null, null) as x \gset
select t.raises('rajada de senhas online bloqueada', $$select public.issue_ticket_online('barbearia-a','Rajada Quatro',null,null)$$, 'TOO_MANY_REQUESTS');
:as_a
select (public.admin_add_walkin(:'shop_a', 'Presencial na rajada', null))->>'number' as n \gset
select t.eq('presencial nao sofre o limite de rajada', :'n', '4');
:as_root
update public.barbershop_settings set online_burst_limit = 20 where barbershop_id = :'shop_a';

\echo 'FLUXO: TODOS OS TESTES PASSARAM'
