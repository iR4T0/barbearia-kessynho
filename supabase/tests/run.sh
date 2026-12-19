#!/usr/bin/env bash
# =============================================================================
# Testa as migrações contra um Postgres local DESCARTÁVEL que imita o Supabase
# (papéis anon/authenticated, auth.uid(), publicação Realtime).
#
#   bash supabase/tests/run.sh
#
# Requer binários do PostgreSQL (initdb, pg_ctl, psql, pgbench) — ver PGBIN.
# Nada aqui toca em um projeto Supabase real.
# =============================================================================
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

PGBIN="${PGBIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb 2>/dev/null | sort -V | tail -1)")}"
WORK="${PGTEST_DIR:-/tmp/pgtest-barbearia}"
PORT="${PGTEST_PORT:-54329}"
DB=barbearia_test

# O Postgres não roda como root: nesse caso usamos o usuário "postgres".
as_pg() { if [ "$(id -u)" = "0" ]; then runuser -u postgres -- "$@"; else "$@"; fi; }

cleanup() { as_pg "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup
rm -rf "$WORK"; mkdir -p "$WORK"
[ "$(id -u)" = "0" ] && chown postgres:postgres "$WORK"

as_pg "$PGBIN/initdb" -D "$WORK/data" -A trust -U postgres -E UTF8 >/dev/null
as_pg "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses='' -c max_connections=100" \
  -l "$WORK/pg.log" -w start >/dev/null

export PGHOST="$WORK" PGPORT="$PORT" PGUSER=postgres PGOPTIONS='--client-min-messages=notice'
export PATH="$PGBIN:$PATH"
"$PGBIN/createdb" "$DB"
PSQL=("$PGBIN/psql" -X -q -v ON_ERROR_STOP=1 -d "$DB")

echo "== 1/4  Migrações =="
"${PSQL[@]}" -f supabase/tests/00_stub_supabase.sql
for f in supabase/migrations/*.sql; do echo "   aplicando $(basename "$f")"; "${PSQL[@]}" -f "$f"; done
"${PSQL[@]}" -f supabase/tests/01_test_helpers.sql

echo "== 2/4  Regras de negócio e fluxo =="
"${PSQL[@]}" -o /dev/null -f supabase/tests/10_rules_and_flow.sql 2>&1 | sed -e 's/^psql:[^ ]* NOTICE:  //' -e 's/^NOTICE:  //'

echo "== 3/4  Segurança (RLS, permissões, vazamento) =="
"${PSQL[@]}" -o /dev/null -f supabase/tests/20_security.sql 2>&1 | sed -e 's/^psql:[^ ]* NOTICE:  //' -e 's/^NOTICE:  //'

echo "== 3b/4 Tempo estimado e desistência =="
"${PSQL[@]}" -o /dev/null -f supabase/tests/25_wait_and_withdraw.sql 2>&1 | sed -e 's/^psql:[^ ]* NOTICE:  //' -e 's/^NOTICE:  //'

echo "== 4/4  Concorrência (pgbench, sessões simultâneas reais) =="
SHOP_A=$("${PSQL[@]}" -t -A -c "select id from public.barbershops where slug='barbearia-a'")
"${PSQL[@]}" -o /dev/null <<SQL
select t.at('2027-01-16 12:00:00-03');
update public.barbershop_settings set online_burst_limit = 200, max_waiting = 500 where barbershop_id = '$SHOP_A';
select t.claims('{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}');
set role authenticated;
select public.admin_open_queue('$SHOP_A');
SQL

echo "   200 emissões online simultâneas (20 clientes x 10)…"
"$PGBIN/pgbench" -n -c 20 -j 2 -t 10 -f supabase/tests/pgbench/issue.sql "$DB" 2>&1 | grep -E "number of failed|number of transactions actually|tps =" || true

"${PSQL[@]}" -o /dev/null 2>&1 <<SQL | sed -e 's/^psql:[^ ]* NOTICE:  //' -e 's/^NOTICE:  //'
\set ON_ERROR_STOP on
select t.eq('200 senhas emitidas', (select count(*)::text from public.tickets t join public.queues q on q.id=t.queue_id where q.queue_date='2027-01-16'), '200');
select t.eq('numeros distintos (sem duplicidade)', (select count(distinct t.number)::text from public.tickets t join public.queues q on q.id=t.queue_id where q.queue_date='2027-01-16'), '200');
select t.eq('sequencia contigua 1..200 (sem buracos)', (select (min(t.number)||'-'||max(t.number))::text from public.tickets t join public.queues q on q.id=t.queue_id where q.queue_date='2027-01-16'), '1-200');
select t.eq('tokens todos distintos', (select count(distinct t.public_token)::text from public.tickets t join public.queues q on q.id=t.queue_id where q.queue_date='2027-01-16'), '200');
select t.eq('contador da fila = 200', (select last_number::text from public.queues where queue_date='2027-01-16'), '200');
select t.eq('estado publico coerente (emitidas)', (select issued_count::text from public.queue_public_state s join public.queues q on q.id=s.queue_id where q.queue_date='2027-01-16'), '200');
select t.eq('estado publico coerente (aguardando)', (select waiting_count::text from public.queue_public_state s join public.queues q on q.id=s.queue_id where q.queue_date='2027-01-16'), '200');
select t.eq('historico registrou as 200 emissoes', (select count(*)::text from public.action_log l join public.queues q on q.id=l.queue_id where q.queue_date='2027-01-16' and l.action='ticket_issued'), '200');
SQL

echo "   30 sessões enviando a MESMA requisição (duplo clique / retry de rede)…"
"$PGBIN/pgbench" -n -c 30 -j 2 -t 1 -f supabase/tests/pgbench/issue_same_request.sql "$DB" 2>&1 | grep -E "number of failed" || true
echo "   30 sessões tentando emitir senha para o MESMO telefone…"
"$PGBIN/pgbench" -n -c 30 -j 2 -t 1 -f supabase/tests/pgbench/issue_same_phone.sql "$DB" 2>&1 | grep -E "number of failed" || true
"${PSQL[@]}" -o /dev/null 2>&1 <<SQL | sed -e 's/^psql:[^ ]* NOTICE:  //' -e 's/^NOTICE:  //'
\set ON_ERROR_STOP on
select t.eq('mesma requisicao: 30 respostas', (select count(*)::text from t.race_log where label='same_request'), '30');
select t.eq('mesma requisicao: todas devolvem o mesmo token', (select count(distinct result)::text from t.race_log where label='same_request' and result ~ '^[0-9a-f]{64}$'), '1');
select t.eq('mesma requisicao: nenhuma falhou', (select count(*)::text from t.race_log where label='same_request' and result !~ '^[0-9a-f]{64}$'), '0');
select t.eq('mesma requisicao: apenas 1 senha criada', (select count(*)::text from public.tickets where request_id='99999999-9999-9999-9999-999999999999'), '1');
select t.eq('mesmo telefone: apenas 1 senha criada', (select count(*)::text from public.tickets where customer_phone='71977770001'), '1');
select t.eq('mesmo telefone: 1 sucesso', (select count(*)::text from t.race_log where label='same_phone' and result ~ '^[0-9a-f]{64}$'), '1');
select t.eq('mesmo telefone: 29 recusas limpas', (select count(*)::text from t.race_log where label='same_phone' and result = 'PHONE_ALREADY_HAS_TICKET'), '29');
select t.eq('numeracao segue contigua apos as disputas', (select (max(t.number) - count(*))::text from public.tickets t join public.queues q on q.id=t.queue_id where q.queue_date='2027-01-16'), '0');
SQL

echo "   50 tentativas simultâneas de CHAMAR PRÓXIMO (10 clientes x 5)…"
"$PGBIN/pgbench" -n -c 10 -j 2 -t 5 -D "shop='$SHOP_A'" -f supabase/tests/pgbench/call_next.sql "$DB" 2>&1 | grep -E "number of failed|number of transactions actually" || true
"${PSQL[@]}" -o /dev/null 2>&1 <<SQL | sed -e 's/^psql:[^ ]* NOTICE:  //' -e 's/^NOTICE:  //'
\set ON_ERROR_STOP on
select t.eq('so UMA senha chamada apos a disputa', (select count(*)::text from public.tickets t join public.queues q on q.id=t.queue_id where q.queue_date='2027-01-16' and t.status in ('called','in_service')), '1');
select t.eq('a chamada foi a senha 1 (ordem de emissao)', (select t.number::text from public.tickets t join public.queues q on q.id=t.queue_id where q.queue_date='2027-01-16' and t.status='called'), '1');
select t.eq('historico: exatamente 1 chamada registrada', (select count(*)::text from public.action_log l join public.queues q on q.id=l.queue_id where q.queue_date='2027-01-16' and l.action='ticket_called'), '1');
SQL

echo
echo "✅  BANCO DE DADOS: todos os testes passaram"
