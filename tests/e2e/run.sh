#!/usr/bin/env bash
# =============================================================================
# Teste de ponta a ponta no NAVEGADOR (Chrome real via Playwright) com o Postgres REAL
# das migrações. Substitui apenas: supabase-js (shim), Vite (esbuild) e Realtime (SSE).
#
#   bash tests/e2e/run.sh
# =============================================================================
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

PGBIN="${PGBIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb 2>/dev/null | sort -V | tail -1)")}"
WORK="${E2E_PG_DIR:-/tmp/pge2e-barbearia}"
PGPORT_E2E="${E2E_PG_PORT:-54330}"
export E2E_PORT="${E2E_PORT:-4173}"
export E2E_DIST="${E2E_DIST:-/tmp/e2e-dist}"
export E2E_DB=barbearia_test
export E2E_SLUG=barbearia-teste
export E2E_API_URL="http://127.0.0.1:${E2E_PORT}"
export E2E_OUT="${E2E_OUT:-/tmp/e2e-shots}"
export NODE_PATH="${NODE_PATH:-/opt/npm-tools/node_modules}"

as_pg() { if [ "$(id -u)" = "0" ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
SERVER_PID=""
cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true
  as_pg "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup
rm -rf "$WORK"; mkdir -p "$WORK"
[ "$(id -u)" = "0" ] && chown postgres:postgres "$WORK"
as_pg "$PGBIN/initdb" -D "$WORK/data" -A trust -U postgres -E UTF8 >/dev/null
as_pg "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PGPORT_E2E -k $WORK -c listen_addresses='' -c max_connections=100" -l "$WORK/pg.log" -w start >/dev/null

export PGHOST="$WORK" PGPORT="$PGPORT_E2E" PGUSER=postgres
export PATH="$PGBIN:$PATH"
createdb "$E2E_DB"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$E2E_DB")

echo "== Banco: migrações reais =="
"${PSQL[@]}" -f supabase/tests/00_stub_supabase.sql
for f in supabase/migrations/*.sql; do "${PSQL[@]}" -f "$f"; done
"${PSQL[@]}" -f supabase/tests/01_test_helpers.sql   # só para fixar o relógio (sábado)

BARBER_ID="11111111-1111-1111-1111-111111111111"
OTHER_ID="22222222-2222-2222-2222-222222222222"
"${PSQL[@]}" -c "insert into auth.users(id,email) values ('$BARBER_ID','barbeiro@teste.local'),('$OTHER_ID','intruso@teste.local')"
"${PSQL[@]}" -c "select public.bootstrap_barbershop('Barbearia Teste','$E2E_SLUG','barbeiro@teste.local')" >/dev/null
"${PSQL[@]}" -c "update public.barbershops set instagram='barbeariateste', whatsapp='28999990000', hours_note='Seg, ter e qui a sáb, das 8h às 19h. Dom, das 8h às 12h. Fechado às quartas.' where slug='$E2E_SLUG'" >/dev/null
export E2E_USERS="{\"barbeiro@teste.local\":{\"password\":\"senha-de-teste\",\"id\":\"$BARBER_ID\"},\"intruso@teste.local\":{\"password\":\"outra-senha\",\"id\":\"$OTHER_ID\"}}"

echo "== Bundle de teste =="
node tests/e2e/build.mjs

echo "== Servidor local =="
node tests/e2e/server.mjs > "$WORK/server.log" 2>&1 &
SERVER_PID=$!
for i in $(seq 1 50); do curl -sf "http://127.0.0.1:${E2E_PORT}/__log" >/dev/null && break; sleep 0.2; done

echo "== Navegador (Chrome) =="
mkdir -p "$E2E_OUT"
node tests/e2e/flow.test.mjs
node tests/e2e/improvements.test.mjs
