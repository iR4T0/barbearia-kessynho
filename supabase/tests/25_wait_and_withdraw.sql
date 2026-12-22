-- =============================================================================
-- Tempo estimado de espera, desistência do cliente e retry após pausa
-- (roda depois de 10_rules_and_flow.sql e 20_security.sql)
-- =============================================================================
\i supabase/tests/macros.psql

:as_root
select id as shop_a from public.barbershops where slug = 'barbearia-a' \gset
select t.at('2027-01-23 09:00:00-03');
:as_a
select public.admin_open_queue(:'shop_a') as x \gset

\echo '--- Tempo estimado (sem historico usa o padrao de 30 min) ---'
:as_anon
select t.eq('fila vazia: espera 0 min', public.get_public_queue('barbearia-a')->'queue'->>'estimated_wait_minutes', '0');
select public.issue_ticket_online('barbearia-a', 'Espera Um', null, null) as r1 \gset
select public.issue_ticket_online('barbearia-a', 'Espera Dois', null, null) as r2 \gset
select public.issue_ticket_online('barbearia-a', 'Espera Tres', null, null) as r3 \gset
select t.eq('#1 sem ninguem a frente: 0 min', (:'r1'::jsonb)->>'estimated_wait_minutes', '0');
select t.eq('#3 com 2 a frente: 60 min (padrao)', (:'r3'::jsonb)->>'estimated_wait_minutes', '60');
select t.eq('quem chega agora: 3 a frente = 90 min', public.get_public_queue('barbearia-a')->'queue'->>'estimated_wait_minutes', '90');
select t.eq('pode desistir enquanto aguarda', (:'r3'::jsonb)->>'can_withdraw', 'true');

\echo '--- Tempo estimado aprende com os atendimentos do dia ---'
-- Dois atendimentos de 20 min
:as_root
select t.at('2027-01-23 09:00:00-03');
:as_a
select public.admin_call_next(:'shop_a') as x \gset
select public.admin_start_service(t.tid(:'shop_a', '2027-01-23', 1)) as x \gset
:as_root
select t.at('2027-01-23 09:20:00-03');
:as_a
select public.admin_finish_service(t.tid(:'shop_a', '2027-01-23', 1)) as x \gset
select public.admin_call_next(:'shop_a') as x \gset
select public.admin_start_service(t.tid(:'shop_a', '2027-01-23', 2)) as x \gset
:as_root
select t.at('2027-01-23 09:40:00-03');
:as_a
select public.admin_finish_service(t.tid(:'shop_a', '2027-01-23', 2)) as x \gset
:as_anon
select t.eq('media do dia: 20 min', public.get_public_queue('barbearia-a')->'queue'->>'avg_service_minutes', '20.0');
select public.issue_ticket_online('barbearia-a', 'Espera Quatro', null, null) as r4 \gset
select t.eq('#4 com 1 a frente: 20 min', (:'r4'::jsonb)->>'estimated_wait_minutes', '20');
select t.ok('fila publica nao traz sobrenome de quem aguarda', not (public.get_public_queue('barbearia-a')::text ~ 'Espera (Um|Dois|Tres|Quatro)'));
select t.eq('TV: primeiro nome das proximas (0020)', public.get_public_queue('barbearia-a')->'queue'->'next_names'->>'3', 'Espera');

\echo '--- Desistencia pelo proprio cliente ---'
select public.withdraw_ticket_by_token((:'r3'::jsonb)->>'token') as w \gset
select t.eq('desistir: senha cancelada', (:'w'::jsonb)->'ticket'->>'status', 'cancelled');
select t.eq('desistir: motivo registrado', (:'w'::jsonb)->'ticket'->>'cancel_reason', 'Desistência do cliente');
select t.eq('desistir: nao pode desistir de novo', (:'w'::jsonb)->>'can_withdraw', 'false');
select t.raises('desistir duas vezes', format($$select public.withdraw_ticket_by_token(%L)$$, (:'r3'::jsonb)->>'token'), 'INVALID_TICKET_STATUS');
select t.eq('#4 andou na fila (0 a frente)', public.get_ticket_by_token((:'r4'::jsonb)->>'token')->>'people_ahead', '0');
select t.raises('token invalido', $$select public.withdraw_ticket_by_token('abc')$$, 'TICKET_NOT_FOUND');
select t.raises('token inexistente', format($$select public.withdraw_ticket_by_token(%L)$$, repeat('e', 64)), 'TICKET_NOT_FOUND');
:as_root
select t.eq('historico registra a desistencia sem telefone', (select count(*)::text from public.action_log where action = 'ticket_withdrawn' and details::text not like '%phone%'), '1');

-- Chamado pode desistir (libera o barbeiro); em atendimento nao pode.
:as_a
select public.admin_call_next(:'shop_a') as x \gset
:as_anon
select t.eq('chamado ainda pode desistir', public.get_ticket_by_token((:'r4'::jsonb)->>'token')->>'can_withdraw', 'true');
:as_a
select public.admin_start_service(t.tid(:'shop_a', '2027-01-23', 4)) as x \gset
:as_anon
select t.eq('em atendimento nao oferece desistir', public.get_ticket_by_token((:'r4'::jsonb)->>'token')->>'can_withdraw', 'false');
select t.raises('em atendimento: desistencia recusada', format($$select public.withdraw_ticket_by_token(%L)$$, (:'r4'::jsonb)->>'token'), 'INVALID_TICKET_STATUS');

\echo '--- 0018: espera desconta o tempo de quem esta na cadeira ---'
:as_root
select t.at('2027-01-23 09:50:00-03');
:as_anon
-- #4 na cadeira ha 10 min, media 20: quem chega agora espera uns 10 min
select t.eq('0018: desconta os 10 min ja passados', public.get_public_queue('barbearia-a')->'queue'->>'estimated_wait_minutes', '10');
:as_root
select t.at('2027-01-23 10:30:00-03');
:as_anon
select t.eq('0018: passou da media, ainda conta 1/4 da media', public.get_public_queue('barbearia-a')->'queue'->>'estimated_wait_minutes', '5');
:as_root
select t.ok('0018: guarda a hora da 1a chamada', (select first_called_at is not null from public.tickets where id = t.tid(:'shop_a', '2027-01-23', 4)));

\echo '--- Retry da mesma requisicao depois que a fila foi pausada ---'
select public.issue_ticket_online('barbearia-a', 'Retry Pausa', null, '22222222-2222-2222-2222-222222222222') as rp \gset
:as_a
select public.admin_pause_queue(:'shop_a') as x \gset
:as_anon
select public.issue_ticket_online('barbearia-a', 'Retry Pausa', null, '22222222-2222-2222-2222-222222222222') as rp2 \gset
select t.eq('retry apos pausa devolve a mesma senha', (:'rp2'::jsonb)->>'token', (:'rp'::jsonb)->>'token');
select t.raises('senha NOVA continua bloqueada na pausa', $$select public.issue_ticket_online('barbearia-a','Outro',null,null)$$, 'QUEUE_PAUSED');

\echo '--- Seguranca ---'
select t.raises('anon nao chama _avg_service_minutes', format($$select public._avg_service_minutes(%L)$$, :'shop_a'), 'permission denied');
select t.raises('anon nao chama _get_public_queue_base', $$select public._get_public_queue_base('barbearia-a')$$, 'permission denied');
select t.raises('anon nao chama _ticket_customer_json_base', format($$select public._ticket_customer_json_base(%L)$$, :'shop_a'), 'permission denied');


\echo '--- Informações públicas da barbearia (0008) ---'
:as_anon
select t.eq('sem dados: instagram vazio', coalesce(public.get_public_queue('barbearia-a')->'info'->>'instagram', '-'), '-');
:as_root
update public.barbershops set instagram = 'barbearia.a', whatsapp = '28999990000' where slug = 'barbearia-a';
:as_anon
select t.eq('instagram aparece', public.get_public_queue('barbearia-a')->'info'->>'instagram', 'barbearia.a');
select t.eq('whatsapp aparece', public.get_public_queue('barbearia-a')->'info'->>'whatsapp', '28999990000');
select t.eq('fila continua vindo junto', (public.get_public_queue('barbearia-a') ? 'queue')::text, 'true');
select t.eq('slug inexistente sem info', (public.get_public_queue('nao-existe') ? 'info')::text, 'false');
select t.raises('anon nao altera a barbearia', $$update public.barbershops set instagram = 'x' where slug = 'barbearia-a'$$, 'permission denied');
:as_root
select t.raises('whatsapp com espaco recusado', $$update public.barbershops set whatsapp = '28 9999-0000' where slug = 'barbearia-a'$$, 'check');


\echo '--- Número inicial da senha (0009) ---'
:as_root
select t.at('2027-01-30 08:00:00-03');
:as_a
select public.admin_open_queue(:'shop_a', 250) as x \gset
:as_anon
select public.issue_ticket_online('barbearia-a', 'Papel Um', null, null) as p1 \gset
select t.eq('fila aberta em 250: primeira senha e 250', (:'p1'::jsonb)->'ticket'->>'number', '250');
select t.eq('emitidas conta senhas, nao o numero', public.get_public_queue('barbearia-a')->'queue'->>'issued_count', '1');
:as_a
select t.raises('proxima nao pode ser menor que a ultima', format($$select public.admin_set_next_number(%L, 250)$$, :'shop_a'), 'NEXT_NUMBER_TOO_LOW');
select (public.admin_set_next_number(:'shop_a', 300))->>'next_number' as nn \gset
select t.eq('so as proximas: proxima vira 300', :'nn', '300');
:as_anon
select public.issue_ticket_online('barbearia-a', 'Papel Dois', null, null) as p2 \gset
select t.eq('nova senha sai 300', (:'p2'::jsonb)->'ticket'->>'number', '300');
select t.eq('a 250 continua 250', public.get_ticket_by_token((:'p1'::jsonb)->>'token')->'ticket'->>'number', '250');
:as_a
select (public.admin_set_next_number(:'shop_a', 500, true))->>'next_number' as nn \gset
select t.eq('renumerar: proxima depois de 500 e 550 e 551', :'nn', '551');
:as_anon
select t.eq('renumerar: primeira vira 500', public.get_ticket_by_token((:'p1'::jsonb)->>'token')->'ticket'->>'number', '500');
select t.eq('renumerar: segunda vira 550 (mantem a distancia)', public.get_ticket_by_token((:'p2'::jsonb)->>'token')->'ticket'->>'number', '550');
select t.eq('publico: proximas renumeradas', (public.get_public_queue('barbearia-a')->'queue'->'next_numbers')::text, '[500, 550]');
:as_a
select t.raises('numero invalido', format($$select public.admin_set_start_number(%L, 0)$$, :'shop_a'), 'INVALID_START_NUMBER');
:as_anon
select t.raises('anon nao define numero', format($$select public.admin_set_start_number(%L, 10)$$, :'shop_a'), 'permission denied');
:as_root
select t.at('2027-02-06 08:00:00-03');
:as_a
select public.admin_open_queue(:'shop_a') as x \gset
select (public.admin_set_start_number(:'shop_a', 280))->>'next_number' as nn \gset
select t.eq('corrige o numero com a fila vazia', :'nn', '280');
select (public.admin_add_walkin(:'shop_a', 'Balcao', null))->>'number' as wn \gset
select t.eq('presencial segue o numero escolhido', :'wn', '280');


\echo '--- Ajustes do barbeiro (0011) ---'
:as_root
select t.at('2027-02-13 08:00:00-03');
:as_a
select public.admin_open_queue(:'shop_a') as x \gset
select public.admin_save_settings(:'shop_a', '{"weekdays":[6,0],"daily_limit":"2","online_until":"17:00","default_service_minutes":"25","whatsapp":"+55 (28) 99916-1334","instagram":"@kessynho07","hours_note":"Sábado, das 8h às 19h.","address":""}'::jsonb) as st \gset
select t.eq('salva dias', (:'st'::jsonb)->>'weekdays', '[0, 6]');
select t.eq('limpa whatsapp (tira 55 e simbolos)', (:'st'::jsonb)->>'whatsapp', '28999161334');
select t.eq('tira @ do instagram', (:'st'::jsonb)->>'instagram', 'kessynho07');
select t.eq('endereco vazio vira nulo', coalesce((:'st'::jsonb)->>'address', '-'), '-');
select t.eq('horario para parar', (:'st'::jsonb)->>'online_until', '17:00');
select t.raises('sem nenhum dia', format($$select public.admin_save_settings(%L, '{"weekdays":[],"default_service_minutes":"30"}')$$, :'shop_a'), 'NO_WEEKDAYS');
select t.raises('limite invalido', format($$select public.admin_save_settings(%L, '{"weekdays":[6],"daily_limit":"0","default_service_minutes":"30"}')$$, :'shop_a'), 'INVALID_DAILY_LIMIT');
select t.raises('hora invalida', format($$select public.admin_save_settings(%L, '{"weekdays":[6],"online_until":"25:00","default_service_minutes":"30"}')$$, :'shop_a'), 'INVALID_ONLINE_UNTIL');
select t.raises('whatsapp invalido', format($$select public.admin_save_settings(%L, '{"weekdays":[6],"whatsapp":"123","default_service_minutes":"30"}')$$, :'shop_a'), 'INVALID_WHATSAPP');
:as_anon
select t.raises('anon nao le ajustes', format($$select public.admin_get_settings(%L)$$, :'shop_a'), 'permission denied');
select t.eq('publico: restam 2 senhas', public.get_public_queue('barbearia-a')->'online'->>'remaining', '2');
select public.issue_ticket_online('barbearia-a', 'Lim Um', null, null) as l1 \gset
select public.issue_ticket_online('barbearia-a', 'Lim Dois', null, null) as l2 \gset
select t.raises('limite do dia pelo celular', $$select public.issue_ticket_online('barbearia-a', 'Lim Tres', null, null)$$, 'DAILY_LIMIT_REACHED');
select t.eq('publico: motivo limite', public.get_public_queue('barbearia-a')->'online'->>'closed_reason', 'limit');
:as_a
select (public.admin_add_walkin(:'shop_a', 'Balcao Livre', null))->>'status' as ws \gset
select t.eq('presencial passa do limite', :'ws', 'waiting');
:as_root
select t.at('2027-02-13 17:05:00-03');
update public.barbershop_settings set daily_limit = null where barbershop_id = :'shop_a';
:as_anon
select t.raises('depois do horario pelo celular', $$select public.issue_ticket_online('barbearia-a', 'Tarde', null, null)$$, 'ONLINE_CLOSED_TODAY');
select t.eq('publico: motivo horario', public.get_public_queue('barbearia-a')->'online'->>'closed_reason', 'cutoff');
:as_root
select t.at('2027-02-14 09:00:00-03');
:as_a
select (public.admin_open_queue(:'shop_a'))->>'status' as os \gset
select t.eq('domingo virou dia de fila', :'os', 'open');

\echo '--- Recado do dia (0012) ---'
:as_anon
select t.eq('sem recado', coalesce(public.get_public_queue('barbearia-a')->>'notice', '-'), '-');
:as_a
select (public.admin_set_notice(:'shop_a', '  Volto   às 13h  '))->>'text' as nt \gset
select t.eq('recado salvo e limpo', :'nt', 'Volto às 13h');
select t.eq('painel mostra o recado', public.admin_dashboard(:'shop_a')->'notice'->>'text', 'Volto às 13h');
select t.raises('recado curto demais', format($$select public.admin_set_notice(%L, 'x')$$, :'shop_a'), 'INVALID_NOTICE');
select t.raises('recado longo demais', format($$select public.admin_set_notice(%L, %L)$$, :'shop_a', repeat('a', 141)), 'INVALID_NOTICE');
:as_anon
select t.eq('publico ve o recado', public.get_public_queue('barbearia-a')->'notice'->>'text', 'Volto às 13h');
select t.eq('senha ve o recado', public.get_ticket_by_token((:'l1'::jsonb)->>'token')->'notice'->>'text', 'Volto às 13h');
select t.raises('anon nao escreve recado', format($$select public.admin_set_notice(%L, 'oi oi')$$, :'shop_a'), 'permission denied');
:as_b
select t.raises('outra barbearia nao escreve recado', format($$select public.admin_set_notice(%L, 'oi oi')$$, :'shop_a'), 'NOT_AUTHORIZED');
:as_root
select t.at('2027-02-15 08:00:00-03');
:as_anon
select t.eq('recado some no dia seguinte', coalesce(public.get_public_queue('barbearia-a')->>'notice', '-'), '-');
:as_a
select public.admin_set_notice(:'shop_a', 'Hoje fecho às 17h') as x \gset
select coalesce(public.admin_set_notice(:'shop_a', '')::text, '-') as cl \gset
select t.eq('apagar recado', :'cl', '-');
:as_anon
select t.eq('publico sem recado depois de apagar', coalesce(public.get_public_queue('barbearia-a')->>'notice', '-'), '-');

\echo '--- Musica na TV (0013) ---'
:as_a
select public.admin_save_settings(:'shop_a', '{"weekdays":[6],"default_service_minutes":"30","tv_youtube":" https://www.youtube.com/playlist?list=PLabc123 "}'::jsonb) as st \gset
select t.eq('salva link do youtube', (:'st'::jsonb)->>'tv_youtube', 'https://www.youtube.com/playlist?list=PLabc123');
select t.raises('link que nao e do youtube', format($$select public.admin_save_settings(%L, '{"weekdays":[6],"default_service_minutes":"30","tv_youtube":"https://exemplo.com/x"}')$$, :'shop_a'), 'INVALID_YOUTUBE');
select t.eq('link invalido nao muda nada', public.admin_get_settings(:'shop_a')->>'tv_youtube', 'https://www.youtube.com/playlist?list=PLabc123');
:as_anon
select t.eq('TV recebe o link', public.get_public_queue('barbearia-a')->'tv'->>'youtube', 'https://www.youtube.com/playlist?list=PLabc123');
:as_a
select public.admin_save_settings(:'shop_a', '{"weekdays":[6],"default_service_minutes":"30","tv_youtube":""}'::jsonb) as st \gset
select t.eq('apaga o link', coalesce((:'st'::jsonb)->>'tv_youtube', '-'), '-');

\echo '--- Controle de musica (0014) ---'
:as_root
select t.at('2027-02-15 10:00:00-03');
:as_a
select public.admin_music(:'shop_a', 'add', '{"item":{"id":"aaaaaaaaaaa","title":"Musica A"}}') as m \gset
select t.eq('primeira musica ja toca', (:'m'::jsonb)->>'playing', 'true');
select public.admin_music(:'shop_a', 'add', '{"item":{"id":"bbbbbbbbbbb","title":"Musica B"}}') as m \gset
select public.admin_music(:'shop_a', 'add', '{"item":{"id":"ccccccccccc","title":"Musica C"},"play_now":true}') as m \gset
select t.eq('tocar agora entra depois da atual', (select string_agg(e->>'id', ',') from jsonb_array_elements((:'m'::jsonb)->'queue') e), 'aaaaaaaaaaa,ccccccccccc,bbbbbbbbbbb');
select t.eq('tocar agora vira a atual', (:'m'::jsonb)->>'idx', '1');
select t.raises('video invalido', format($$select public.admin_music(%L, 'add', '{"item":{"id":"x"}}')$$, :'shop_a'), 'INVALID_VIDEO');
select public.admin_music(:'shop_a', 'next') as m \gset
select t.eq('pular', (:'m'::jsonb)->>'idx', '2');
select public.admin_music(:'shop_a', 'next') as m \gset
select t.eq('pular no fim volta ao inicio', (:'m'::jsonb)->>'idx', '0');
select public.admin_music(:'shop_a', 'remove', jsonb_build_object('key', (:'m'::jsonb)->'queue'->1->>'key')) as m \gset
select t.eq('remover', jsonb_array_length((:'m'::jsonb)->'queue')::text, '2');
select public.admin_music(:'shop_a', 'pause') as m \gset
select t.eq('pausar', (:'m'::jsonb)->>'playing', 'false');
select public.admin_music(:'shop_a', 'volume', '{"value":40}') as m \gset
select t.eq('volume', (:'m'::jsonb)->>'volume', '40');
select public.admin_music(:'shop_a', 'resume') as m \gset
select (:'m'::jsonb)->>'version' as ver \gset
:as_anon
select t.eq('TV ve a fila de musicas', jsonb_array_length(public.get_public_queue('barbearia-a')->'tv'->'music'->'queue')::text, '2');
select t.raises('anon nao manda na musica', format($$select public.admin_music(%L, 'next')$$, :'shop_a'), 'permission denied');
select t.eq('TV nao pula antes de 15 s', public.tv_music_advance('barbearia-a', :'ver'::int)->>'idx', '0');
:as_root
select t.at('2027-02-15 10:05:00-03');
:as_anon
select t.eq('TV avanca quando a musica acaba', public.tv_music_advance('barbearia-a', :'ver'::int)->>'idx', '1');
select t.eq('versao velha nao avanca de novo', public.tv_music_advance('barbearia-a', :'ver'::int)->>'idx', '1');
:as_b
select t.raises('outra barbearia nao manda', format($$select public.admin_music(%L, 'next')$$, :'shop_a'), 'NOT_AUTHORIZED');
:as_a
select t.raises('chave invalida', format($$select public.admin_save_settings(%L, '{"weekdays":[6],"default_service_minutes":"30","youtube_api_key":"curta"}')$$, :'shop_a'), 'INVALID_YOUTUBE_KEY');
select public.admin_save_settings(:'shop_a', '{"weekdays":[6],"default_service_minutes":"30","youtube_api_key":"AIzaSyA-1234567890abcdefghijklmnopqrstu"}'::jsonb) as st \gset
select t.eq('salva chave', (:'st'::jsonb)->>'youtube_api_key', 'AIzaSyA-1234567890abcdefghijklmnopqrstu');
select public.admin_save_settings(:'shop_a', '{"weekdays":[6],"default_service_minutes":"30"}'::jsonb) as st \gset
select t.eq('sem o campo mantem a chave', (:'st'::jsonb)->>'youtube_api_key', 'AIzaSyA-1234567890abcdefghijklmnopqrstu');
:as_anon
select t.ok('chave nunca vai para o publico', not (public.get_public_queue('barbearia-a')::text ~ 'AIzaSy'));

\echo '--- Radio do YouTube (0016) ---'
:as_a
select public.admin_music(:'shop_a', 'clear') as m \gset
select public.admin_music(:'shop_a', 'add', '{"item":{"id":"ddddddddddd","title":"Musica D"}}') as m \gset
select t.eq('musica nova vem com radio', (:'m'::jsonb)->'queue'->0->>'radio', 'true');
select t.eq('comeca sem pulos', (:'m'::jsonb)->>'skip_seq', '0');
select public.admin_music(:'shop_a', 'add', '{"item":{"id":"eeeeeeeeeee","title":"Musica E"},"radio":false}') as m \gset
select t.eq('pode vir sem radio', (:'m'::jsonb)->'queue'->1->>'radio', 'false');
select public.admin_music(:'shop_a', 'pause') as m \gset
select (:'m'::jsonb)->>'version' as ver0 \gset
select public.admin_music(:'shop_a', 'skip') as m \gset
select t.eq('pular dentro do radio', (:'m'::jsonb)->>'skip_seq', '1');
select t.eq('pular no radio nao troca a musica da fila', (:'m'::jsonb)->>'idx', '0');
select t.eq('pular no radio volta a tocar', (:'m'::jsonb)->>'playing', 'true');
select t.ok('pular muda a versao', ((:'m'::jsonb)->>'version')::int > :'ver0'::int);
select public.admin_music(:'shop_a', 'back') as m \gset
select t.eq('voltar dentro do radio', (:'m'::jsonb)->>'back_seq', '1');
:as_anon
select t.eq('TV ve os pulos', public.get_public_queue('barbearia-a')->'tv'->'music'->>'skip_seq', '1');

\echo '--- Controle remoto da TV (0017) ---'
:as_a
select public.admin_get_settings(:'shop_a')->>'tv_code' as tvcode \gset
select t.ok('ajustes mostram o codigo da TV (6 numeros)', :'tvcode' ~ '^[0-9]{6}$');
:as_anon
select t.raises('codigo errado nao entra', $$select public.tv_remote('barbearia-a', '000000x', 'check')$$, 'INVALID_TV_CODE');
select t.eq('codigo certo entra', public.tv_remote('barbearia-a', :'tvcode', 'check')->>'ok', 'true');
select t.eq('TV recebe a chave para pesquisar', public.tv_remote('barbearia-a', :'tvcode', 'check')->>'youtube_api_key', 'AIzaSyA-1234567890abcdefghijklmnopqrstu');
select public.tv_remote('barbearia-a', :'tvcode', 'add', '{"item":{"id":"fffffffffff","title":"Pela TV"},"play_now":true}') as m \gset
select t.eq('TV toca a musica escolhida no controle', (:'m'::jsonb)->'queue'->((:'m'::jsonb)->>'idx')::int->>'id', 'fffffffffff');
select t.raises('TV nao limpa a fila', format($$select public.tv_remote('barbearia-a', %L, 'clear')$$, :'tvcode'), 'INVALID_ACTION');
select t.raises('TV de outra barbearia nao usa o codigo', format($$select public.tv_remote('barbearia-b', %L, 'check')$$, :'tvcode'), 'INVALID_TV_CODE');
:as_a
select t.eq('painel continua mandando na musica', public.admin_music(:'shop_a', 'pause')->>'playing', 'false');

\echo '--- Chamar de novo e servicos (0015) ---'
:as_root
select t.at('2027-02-20 09:00:00-03');
:as_a
select public.admin_open_queue(:'shop_a') as x \gset
select public.admin_save_services(:'shop_a', '[{"name":"Corte","price_cents":3500,"minutes":30},{"name":"Barba","price_cents":2000},{"name":"Corte + barba","price_cents":5000,"minutes":45}]'::jsonb) as sv \gset
select t.eq('3 servicos', jsonb_array_length(:'sv'::jsonb)::text, '3');
select (:'sv'::jsonb)->0->>'id' as svc_corte \gset
select (:'sv'::jsonb)->1->>'id' as svc_barba \gset
select t.raises('nome curto', format($$select public.admin_save_services(%L, '[{"name":"x"}]')$$, :'shop_a'), 'INVALID_SERVICE_NAME');
:as_anon
select t.eq('publico ve a tabela', public.get_public_queue('barbearia-a')->'services'->2->>'name', 'Corte + barba');
select public.issue_ticket_online('barbearia-a', 'Com Servico', null, null, :'svc_corte'::uuid) as sx \gset
select t.eq('cliente ve o servico', (:'sx'::jsonb)->'ticket'->>'service', 'Corte');
select t.raises('servico de outra loja/inexistente', format($$select public.issue_ticket_online('barbearia-a', 'Xis', null, null, %L)$$, gen_random_uuid()), 'INVALID_SERVICE');
select public.issue_ticket_online('barbearia-a', 'Sem Servico', null, null) as sy \gset
select t.eq('sem servico continua funcionando', coalesce((:'sy'::jsonb)->'ticket'->>'service', '-'), '-');
:as_a
select (public.admin_add_walkin(:'shop_a', 'Balcao Barba', null, :'svc_barba'::uuid))->>'service' as ws \gset
select t.eq('balcao com servico', :'ws', 'Barba');
-- tira a Barba da tabela: fica desativada, senha antiga mantem o nome
select public.admin_save_services(:'shop_a', jsonb_build_array(jsonb_build_object('id', :'svc_corte', 'name', 'Corte masculino', 'price_cents', 4000))) as sv \gset
select t.eq('editar mantem o id', (:'sv'::jsonb)->0->>'id', :'svc_corte');
select t.eq('tabela com 1', jsonb_array_length(:'sv'::jsonb)::text, '1');
:as_root
select t.eq('senha antiga mantem o servico', (select s.name from public.tickets t join public.services s on s.id = t.service_id where t.customer_name = 'Balcao Barba'), 'Barba');
-- chamar de novo
:as_a
select (public.admin_call_next(:'shop_a'))->>'id' as cid \gset
:as_anon
select public.get_public_queue('barbearia-a')->'queue'->>'current_called_at' as c1 \gset
:as_root
select t.at('2027-02-20 09:07:00-03');
:as_a
select (public.admin_recall_ticket(:'cid'::uuid))->>'recalls' as rc \gset
select t.eq('chamou de novo', :'rc', '1');
:as_anon
select t.ok('TV ve a nova chamada', public.get_public_queue('barbearia-a')->'queue'->>'current_called_at' <> :'c1');
select t.raises('anon nao chama de novo', format($$select public.admin_recall_ticket(%L)$$, :'cid'), 'permission denied');
:as_a
select public.admin_start_service(:'cid'::uuid) as x \gset
select t.raises('so chama de novo quem foi chamado', format($$select public.admin_recall_ticket(%L)$$, :'cid'), 'INVALID_TICKET_STATUS');

\echo '--- Chamar pelo controle da TV e nome na TV (0017) ---'
:as_anon
select t.eq('TV mostra o nome de quem esta na cadeira', public.get_public_queue('barbearia-a')->'queue'->>'current_name', 'Com Servico');
select public.tv_remote('barbearia-a', :'tvcode', 'call_next') as r \gset
select t.eq('controle: encerra quem estava e chama o proximo', (:'r'::jsonb)->'queue'->>'current_name', 'Sem Servico');
:as_root
select t.eq('quem estava na cadeira ficou atendido', (select status::text from public.tickets where id = :'cid'::uuid), 'done');
select t.at('2027-02-20 09:12:00-03');
:as_anon
select (public.tv_remote('barbearia-a', :'tvcode', 'recall'))->'queue'->>'current_called_at' as c2 \gset
select t.ok('controle: chamar de novo', :'c2' is not null);
select t.raises('controle sem codigo nao chama', $$select public.tv_remote('barbearia-a', '', 'call_next')$$, 'INVALID_TV_CODE');
select t.ok('fila publica nao mostra nome de quem aguarda', not (public.get_public_queue('barbearia-a')::text ~ 'Balcao Barba'));

\echo '--- Nao veio e fim da fila pelo controle (0019) ---'
:as_root
select id as nsid from public.tickets where barbershop_id = :'shop_a' and status = 'called' order by called_at desc limit 1 \gset
:as_anon
select public.tv_remote('barbearia-a', :'tvcode', 'no_show') as r \gset
:as_root
select t.eq('nao veio: perde a vez', (select status::text from public.tickets where id = :'nsid'::uuid), 'skipped');
:as_anon
select t.ok('nao veio: chama o proximo', (:'r'::jsonb)->'queue'->>'current_number' is not null);
select format('do $d$ begin while (public.get_public_queue(%L)->''queue''->>''waiting_count'')::int > 0 loop perform public.tv_remote(%L, %L, ''call_next''); end loop; end $d$', 'barbearia-a', 'barbearia-a', :'tvcode') \gexec
select public.tv_remote('barbearia-a', :'tvcode', 'call_next') as r \gset
select t.ok('ninguem esperando: so finaliza quem estava na cadeira', (:'r'::jsonb)->'queue'->>'current_number' is null);
select t.raises('nao veio sem ninguem chamado', format($$select public.tv_remote('barbearia-a', %L, 'no_show')$$, :'tvcode'), 'NO_CURRENT_TICKET');
select t.raises('chamar proximo com tudo vazio continua avisando', format($$select public.tv_remote('barbearia-a', %L, 'call_next')$$, :'tvcode'), 'NO_WAITING_TICKETS');

\echo '--- Painel: um botao so, igual a TV (0020) ---'
:as_anon
select public.issue_ticket_online('barbearia-a', 'Painel Um', null, null) as p1 \gset
select public.issue_ticket_online('barbearia-a', 'Painel Dois', null, null) as p2 \gset
:as_a
select public.admin_advance(:'shop_a') as a1 \gset
select t.eq('painel: chama o primeiro', (:'a1'::jsonb)->>'name', 'Painel Um');
select public.admin_advance(:'shop_a') as a2 \gset
select t.eq('painel: chamar proximo ja finaliza quem estava', public.get_ticket_by_token((:'p1'::jsonb)->>'token')->'ticket'->>'status', 'done');
select t.eq('painel: chama o segundo', (:'a2'::jsonb)->>'name', 'Painel Dois');
select public.admin_advance(:'shop_a', 'no_show') as a3 \gset
select t.eq('painel: nao veio passa a vez', public.get_ticket_by_token((:'p2'::jsonb)->>'token')->'ticket'->>'status', 'skipped');
select t.raises('painel: acao invalida', format($$select public.admin_advance(%L, 'x')$$, :'shop_a'), 'INVALID_ACTION');
:as_anon
select t.raises('anon nao chama admin_advance', format($$select public.admin_advance(%L)$$, :'shop_a'), 'permission denied');

\echo '--- Avaliacao no Google (0021) ---'
:as_a
select t.raises('link que nao e do Google', format($$select public.admin_save_settings(%L, public.admin_get_settings(%L) || '{"google_review_url":"https://exemplo.com/x"}'::jsonb)$$, :'shop_a', :'shop_a'), 'INVALID_REVIEW_URL');
select public.admin_save_settings(:'shop_a', public.admin_get_settings(:'shop_a') || '{"google_review_url":"https://g.page/r/abc123/review"}'::jsonb) as gs \gset
select t.eq('ajustes guardam o link', (:'gs'::jsonb)->>'google_review_url', 'https://g.page/r/abc123/review');
select public.admin_save_settings(:'shop_a', (public.admin_get_settings(:'shop_a') - 'google_review_url') || '{"instagram":"outro"}'::jsonb) as gs2 \gset
select t.eq('salvar sem o campo mantem o link', (:'gs2'::jsonb)->>'google_review_url', 'https://g.page/r/abc123/review');
:as_anon
select t.eq('pagina publica mostra o link', public.get_public_queue('barbearia-a')->'info'->>'google_review', 'https://g.page/r/abc123/review');

:as_a
select t.ok('aceita link share.google', (public.admin_save_settings(:'shop_a', public.admin_get_settings(:'shop_a') || '{"google_review_url":"https://share.google/abc"}'::jsonb))->>'google_review_url' = 'https://share.google/abc');

\echo '--- Varias senhas no mesmo celular: filho, amigo (0022) ---'
:as_anon
select public.issue_ticket_online('barbearia-a', 'Pai Teste', '(27) 98888-1111', null) as m1 \gset
select public.issue_ticket_online('barbearia-a', 'Filho Teste', '(27) 98888-1111', null) as m2 \gset
select t.ok('mesmo telefone pega senha para o filho', (:'m2'::jsonb)->'ticket'->>'number' is not null and (:'m2'::jsonb)->>'token' <> (:'m1'::jsonb)->>'token');
select t.raises('mesma pessoa duas vezes continua barrada', $$select public.issue_ticket_online('barbearia-a','pai teste','27988881111',null)$$, 'PHONE_ALREADY_HAS_TICKET');
select public.issue_ticket_online('barbearia-a', 'Amigo Teste', '(27) 98888-1111', null) as m3 \gset
select public.issue_ticket_online('barbearia-a', 'Primo Teste', '(27) 98888-1111', null) as m4 \gset
select t.raises('no maximo 4 senhas por telefone', $$select public.issue_ticket_online('barbearia-a','Tio Teste','27988881111',null)$$, 'PHONE_ALREADY_HAS_TICKET');

\echo '--- Som da chamada (0023) ---'
:as_a
select t.eq('som ligado por padrao', (public.admin_get_settings(:'shop_a'))->>'call_sound_on', 'true');
select public.admin_save_settings(:'shop_a', public.admin_get_settings(:'shop_a') || '{"call_sound_on":false,"call_sound_type":"sino","call_sound_volume":40}'::jsonb) as cs \gset
select t.eq('guarda tipo e volume', (:'cs'::jsonb)->>'call_sound_type' || '/' || ((:'cs'::jsonb)->>'call_sound_volume'), 'sino/40');
select t.raises('tipo de som invalido', format($$select public.admin_save_settings(%L, public.admin_get_settings(%L) || '{"call_sound_type":"buzina"}'::jsonb)$$, :'shop_a', :'shop_a'), 'INVALID_CALL_SOUND');
select t.raises('volume invalido', format($$select public.admin_save_settings(%L, public.admin_get_settings(%L) || '{"call_sound_volume":150}'::jsonb)$$, :'shop_a', :'shop_a'), 'INVALID_CALL_SOUND');
:as_anon
select t.eq('tv recebe o som', (public.get_public_queue('barbearia-a'))->'info'->'call_sound'->>'on', 'false');

\echo 'MELHORIAS: TODOS OS TESTES PASSARAM'
