// SOMENTE PARA TESTES. Servidor local que:
//  1. serve o bundle de teste (SPA);
//  2. expõe /rest/v1/rpc/<fn> e /auth/v1/token como o Supabase, mas executando no Postgres REAL
//     (via psql) com SET ROLE anon|authenticated e claims JWT => RLS e GRANTs valem de verdade;
//  3. publica eventos SSE (/__events) após cada escrita, para os testes de "tempo real".
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const PORT = Number(process.env.E2E_PORT ?? 4173);
const DIST = process.env.E2E_DIST ?? '/tmp/e2e-dist';
const DB = process.env.E2E_DB ?? 'barbearia_test';
const USERS = JSON.parse(process.env.E2E_USERS ?? '{}'); // { email: { password, id } }

const tokens = new Map(); // token -> user id
const sse = new Set();
const log = []; // { role, fn, status, body }
let fakeNow = null;

const ALLOWED = /^(get_public_queue|get_ticket_by_token|issue_ticket_online|withdraw_ticket_by_token|tv_music_advance|tv_remote|admin_[a-z_]+)$/;
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html', '.woff2': 'font/woff2', '.woff': 'font/woff' };

const quote = (x) => `'${String(x).replaceAll("'", "''")}'`;
const lit = (v) =>
  v === null || v === undefined
    ? 'null'
    : typeof v === 'number' || typeof v === 'boolean'
      ? String(v)
      : typeof v === 'object'
        ? `${quote(JSON.stringify(v))}::jsonb`
        : quote(v);

function psql(sql) {
  return new Promise((resolve) => {
    execFile('psql', ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-c', sql], { maxBuffer: 20e6 }, (err, stdout, stderr) => {
      resolve({ err, stdout, stderr });
    });
  });
}

async function rpc(fn, args, userId) {
  const params = Object.entries(args ?? {}).map(([k, v]) => `${k.replace(/[^a-z_]/gi, '')} => ${lit(v)}`).join(', ');
  const claims = userId ? JSON.stringify({ sub: userId, role: 'authenticated' }) : JSON.stringify({ role: 'anon' });
  const sql = [
    'begin',
    fakeNow ? `select t.at(${lit(fakeNow)})` : null,
    `select t.claims(${lit(claims)})`,
    `set local role ${userId ? 'authenticated' : 'anon'}`,
    `select coalesce(to_json(public.${fn}(${params}))::text, 'null')`,
    'commit',
  ].filter(Boolean).join('; ');
  const { err, stdout, stderr } = await psql(sql);
  if (err) {
    const m = stderr.match(/ERROR:\s+(.*)/);
    return { status: /permission denied|NOT_AUTHORIZED/.test(m?.[1] ?? '') ? 403 : 400, body: { message: m?.[1] ?? 'erro', code: /NOT_AUTHORIZED/.test(m?.[1] ?? '') ? '42501' : 'P0001' } };
  }
  const line = stdout.split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? 'null';
  return { status: 200, body: JSON.parse(line) };
}

const readBody = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => r(d ? JSON.parse(d) : {})); });
const send = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(body)); };

function broadcast() {
  for (const table of ['tickets', 'queues', 'queue_public_state']) {
    for (const r of sse) r.write(`data: ${JSON.stringify({ table })}\n\n`);
  }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
    return res.end();
  }

  if (url.pathname === '/__events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'access-control-allow-origin': '*' });
    res.write('retry: 500\n\n');
    sse.add(res);
    req.on('close', () => sse.delete(res));
    return;
  }
  if (url.pathname === '/__time' && req.method === 'POST') {
    const { now } = await readBody(req);
    fakeNow = now ?? null;
    return send(res, 200, { now: fakeNow });
  }
  if (url.pathname === '/__log') return send(res, 200, log);
  if (url.pathname === '/__log/clear') { log.length = 0; return send(res, 200, {}); }

  if (url.pathname === '/auth/v1/token' && req.method === 'POST') {
    const { email, password } = await readBody(req);
    const u = USERS[String(email).toLowerCase()];
    if (!u || u.password !== password) return send(res, 400, { message: 'Invalid login credentials' });
    const token = `tok-${Math.random().toString(36).slice(2)}`;
    tokens.set(token, u.id);
    return send(res, 200, { access_token: token, user: { id: u.id, email } });
  }

  const m = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
  if (m && req.method === 'POST') {
    const fn = m[1];
    if (!ALLOWED.test(fn)) return send(res, 404, { message: 'not found' });
    const userId = tokens.get(req.headers['x-token'] ?? '') ?? null;
    const args = await readBody(req);
    const { status, body } = await rpc(fn, args, userId);
    log.push({ role: userId ? 'authenticated' : 'anon', fn, status, body: JSON.stringify(body) });
    if (status === 200 && !fn.startsWith('get_') && fn !== 'admin_dashboard' && fn !== 'admin_me' && fn !== 'admin_get_history') setTimeout(broadcast, 30);
    return send(res, status, body);
  }

  // Arquivos estáticos + fallback SPA
  let file = path.join(DIST, url.pathname === '/' ? 'index.html' : url.pathname);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`e2e server em http://127.0.0.1:${PORT}`));
