// Teste de ponta a ponta (Chrome real). Roda via tests/e2e/run.sh.
// Cobre: dias bloqueados, login, abrir fila, emissão online e presencial, acompanhamento
// em "tempo real", alertas, chamar/iniciar/finalizar, pular/reativar/cancelar, pausar/retomar,
// encerrar expediente, privacidade e acesso indevido.
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.E2E_API_URL;
const OUT = process.env.E2E_OUT ?? '/tmp/e2e-shots';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const PASS = 'senha-de-teste';
const RT = { timeout: 6000 }; // atualização "em tempo real" deve chegar bem antes do polling de 20 s

let passed = 0;
const failures = [];
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' };
const desktop = { viewport: { width: 1280, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', permissions: ['clipboard-read', 'clipboard-write'] };

async function setTime(now) {
  await fetch(`${BASE}/__time`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ now }) });
}
async function newPage(opts) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`erro de JS na página: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|EventSource/.test(m.text())) failures.push(`console.error: ${m.text()}`); });
  return page;
}
async function shot(page, name) { await page.screenshot({ path: `${OUT}/${name}.png` }); }

async function step(name, fn) {
  const before = failures.length;
  try {
    await fn();
    if (failures.length > before) throw new Error(failures.slice(before).join(' | '));
    passed++;
    console.log(`ok   - ${name}`);
  } catch (e) {
    console.log(`FAIL - ${name}\n       ${String(e.message).split('\n')[0]}`);
    failures.push(`${name}: ${e.message.split('\n')[0]}`);
    throw e; // passos dependem uns dos outros: para no primeiro erro
  }
}
const eq = (a, b, msg) => { if (a !== b) throw new Error(`${msg}: esperado [${b}] obtido [${a}]`); };
const text = (page) => page.locator('body').innerText();
const rpcFromPage = (page, fn, args, token) =>
  page.evaluate(async ([base, fn, args, token]) => {
    const r = await fetch(`${base}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-token': token ?? '' }, body: JSON.stringify(args) });
    return { status: r.status, body: await r.text() };
  }, [BASE, fn, args, token]);

let admin, A, B, C;
/** Abas e menu do painel do barbeiro. */
const tabTo = (page, name) => page.getByRole('tab', { name, exact: true }).click();
async function menuTo(page, name, role = 'button') {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('navigation', { name: 'Menu' }).getByRole(role, { name: new RegExp('^' + name) }).click();
}

let tokenA = '', tokenB = '', tokenC = '', tokenD = '';

try {
  // ------------------------------------------------------------------ dias bloqueados
  await setTime('2027-01-13 10:00:00-03'); // quarta-feira
  admin = await newPage(desktop);

  await step('Quarta-feira: página do cliente mostra "Sem senha hoje" e bloqueia o botão', async () => {
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    await p.getByText('Sem senha hoje').waitFor();
    eq(await p.getByRole('button', { name: 'Pegar minha senha' }).isDisabled(), true, 'botão desabilitado');
    const r = await rpcFromPage(p, 'issue_ticket_online', { p_slug: 'barbearia-teste', p_name: 'Hacker', p_phone: null, p_request_id: crypto.randomUUID() });
    eq(r.status, 400, 'RPC direta recusada');
    if (!r.body.includes('NOT_OPERATING_DAY')) throw new Error(`motivo inesperado: ${r.body}`);
    await shot(p, '01-cliente-dia-fechado');
    await p.getByTestId('closed-day').getByText('Hoje não tem senha pelo celular').waitFor();
    await p.screenshot({ path: `${OUT}/01b-cliente-dia-fechado-inteira.png`, fullPage: true });
    await p.context().close();
  });

  // ------------------------------------------------------------------ login
  await step('Rota /admin sem login redireciona para o login', async () => {
    await admin.goto(`${BASE}/admin`);
    await admin.waitForURL('**/admin/login');
  });

  await step('Login com senha errada mostra erro e não entra', async () => {
    await admin.getByLabel('E-mail').fill('barbeiro@teste.local');
    await admin.getByLabel('Senha', { exact: true }).fill('errada');
    await admin.getByRole('button', { name: 'Entrar' }).click();
    await admin.getByText(/e-mail ou senha|incorret/i).waitFor();
    if (!admin.url().endsWith('/admin/login')) throw new Error('não deveria sair do login');
    await shot(admin, '02-login-erro');
  });

  await step('Usuário autenticado que NÃO é da equipe vê "Sem acesso"', async () => {
    await admin.getByLabel('E-mail').fill('intruso@teste.local');
    await admin.getByLabel('Senha', { exact: true }).fill('outra-senha');
    await admin.getByRole('button', { name: 'Entrar' }).click();
    await admin.getByRole('heading', { name: 'Sem acesso' }).waitFor();
    await admin.getByRole('button', { name: 'Sair' }).click();
    await admin.waitForURL('**/admin/login');
  });

  await step('Barbeiro entra; quarta-feira: "Abrir fila" bloqueado com aviso', async () => {
    await admin.getByLabel('E-mail').fill('barbeiro@teste.local');
    await admin.getByLabel('Senha', { exact: true }).fill(PASS);
    await admin.getByRole('button', { name: 'Entrar' }).click();
    await admin.waitForURL('**/admin');
    await admin.getByText('Hoje não é dia de atendimento por senha').waitFor();
    eq(await admin.getByRole('button', { name: 'Abrir fila' }).isDisabled(), true, 'Abrir fila desabilitado');
    await shot(admin, '03-admin-dia-fechado');
  });

  // ------------------------------------------------------------------ sábado
  await setTime('2027-01-16 09:00:00-03'); // sábado
  await step('Sábado, fila ainda não aberta: cliente não pode pegar senha', async () => {
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    await p.getByText('Fila ainda não aberta').waitFor();
    eq(await p.getByRole('button', { name: 'Pegar minha senha' }).isDisabled(), true, 'botão desabilitado');
    const r = await rpcFromPage(p, 'issue_ticket_online', { p_slug: 'barbearia-teste', p_name: 'Cedo Demais', p_phone: null, p_request_id: crypto.randomUUID() });
    if (!r.body.includes('QUEUE_NOT_OPEN')) throw new Error(`esperava QUEUE_NOT_OPEN: ${r.body}`);
    await p.context().close();
  });

  await step('Barbeiro abre a fila (botão ABRIR FILA)', async () => {
    await admin.reload();
    await admin.getByRole('button', { name: 'Abrir fila' }).waitFor();
    await admin.getByRole('button', { name: 'Abrir fila' }).click();
    await admin.getByTestId('queue-status').getByText('Aberta').waitFor();
    eq(await admin.getByTestId('stat-issued').innerText().then((t) => t.replace(/\D/g, '')), '0', 'emitidas');
    await shot(admin, '04-admin-fila-aberta');
  });

  // ------------------------------------------------------------------ clientes online
  A = await newPage(mobile);
  await step('Cliente A pega senha online -> 001, individual, "Ninguém à sua frente"', async () => {
    await A.goto(`${BASE}/`);
    await A.getByText('Fila aberta').first().waitFor();
    await shot(A, '05-cliente-home-fila-aberta');
    await A.getByRole('button', { name: 'Pegar minha senha' }).click();
    await shot(A, '06-cliente-formulario');
    await A.getByLabel('Seu nome').fill('Carlos Silva');
    await A.getByLabel('Telefone (opcional)').fill('71988880001');
    await A.getByRole('button', { name: 'Confirmar senha' }).click();
    await A.waitForURL(/\/senha\/[0-9a-f]{64}$/);
    tokenA = A.url().split('/').pop();
    await A.getByTestId('ticket-number').waitFor();
    eq((await A.getByTestId('ticket-number').innerText()).trim(), '001', 'número');
    eq((await A.getByTestId('ahead-text').innerText()).trim(), 'Ninguém à sua frente.', 'texto de posição');
    if (!(await A.getByTestId('status-line').innerText()).includes('Aguardando')) throw new Error('falta a situação Aguardando');
    await shot(A, '07-cliente-senha-001');
  });

  B = await newPage(mobile);
  await step('Cliente B pega senha online -> 002, "1 pessoa à sua frente", aviso "Falta pouco para a sua vez!"', async () => {
    await B.goto(`${BASE}/`);
    await B.getByRole('button', { name: 'Pegar minha senha' }).click();
    await B.getByLabel('Seu nome').fill('Bruno Costa');
    await B.getByRole('button', { name: 'Confirmar senha' }).click();
    await B.waitForURL(/\/senha\/[0-9a-f]{64}$/);
    tokenB = B.url().split('/').pop();
    eq((await B.getByTestId('ticket-number').innerText()).trim(), '002', 'número');
    eq((await B.getByTestId('ahead-text').innerText()).trim(), 'Você tem 1 pessoa à sua frente.', 'texto de posição');
    await B.getByText('Falta pouco para a sua vez!').waitFor();
    await shot(B, '08-cliente-senha-002-alerta');
  });

  await step('Duplo envio: a mesma pessoa (mesmo nome e telefone) não pega 2ª senha', async () => {
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    await p.getByRole('button', { name: 'Pegar minha senha' }).click();
    await p.getByLabel('Seu nome').fill('Carlos Silva');
    await p.getByLabel('Telefone (opcional)').fill('71988880001');
    await p.getByRole('button', { name: 'Confirmar senha' }).click();
    await p.getByText(/já (tem|possui)|já existe|mesmo telefone/i).first().waitFor();
    await p.context().close();
  });

  await step('Cliente A fecha e reabre pelo link individual: continua com a senha 001', async () => {
    const fresh = await newPage(mobile);
    await fresh.goto(`${BASE}/senha/${tokenA}`);
    eq((await fresh.getByTestId('ticket-number').innerText()).trim(), '001', 'número pelo link');
    await fresh.context().close();
    await A.goto(`${BASE}/`);
    await A.getByText('Você já tem uma senha neste celular').waitFor();
  });
  await A.goto(`${BASE}/senha/${tokenA}`);
  await A.getByTestId('ticket-number').waitFor();

  // ------------------------------------------------------------------ presencial
  await step('Barbeiro adiciona cliente presencial -> 003 (mesma fila, ordem de emissão)', async () => {
    await admin.getByRole('button', { name: 'Adicionar cliente presencial' }).click();
    await admin.getByLabel('Nome (opcional)').fill('Diego Souza');
    await admin.getByRole('button', { name: 'Emitir senha' }).click();
    await admin.getByRole('dialog').getByText('003').first().waitFor();
    const m = (await admin.getByRole('dialog').innerText()).match(/\/senha\/([0-9a-f]{64})/);
    if (m) tokenD = m[1];
    await shot(admin, '09-admin-presencial-emitida');
    await admin.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true }).last().click();
    await admin.getByTestId('ticket-row-3').getByText('Diego Souza').waitFor();
    await admin.getByTestId('ticket-row-3').getByText(/presencial/i).waitFor();
  });

  C = await newPage(mobile);
  await step('Cliente C online depois do presencial -> 004, 3 pessoas à frente, sem alerta', async () => {
    await C.goto(`${BASE}/`);
    await C.getByRole('button', { name: 'Pegar minha senha' }).click();
    await C.getByLabel('Seu nome').fill('Eduardo Lima');
    await C.getByRole('button', { name: 'Confirmar senha' }).click();
    await C.waitForURL(/\/senha\/[0-9a-f]{64}$/);
    tokenC = C.url().split('/').pop();
    eq((await C.getByTestId('ticket-number').innerText()).trim(), '004', 'número');
    eq((await C.getByTestId('ahead-text').innerText()).trim(), 'Você tem 3 pessoas à sua frente.', 'texto de posição');
    eq(await C.locator('[data-alert]').count(), 0, 'sem alerta');
  });

  await step('Painel do barbeiro reflete tudo em tempo real: 4 emitidas, 4 aguardando', async () => {
    await admin.waitForFunction(() => document.querySelector('[data-testid="stat-issued"]')?.textContent?.includes('4'), null, RT);
    eq((await admin.getByTestId('stat-waiting').innerText()).replace(/\D/g, ''), '4', 'aguardando');
    for (const n of [1, 2, 3, 4]) await admin.getByTestId(`ticket-row-${n}`).waitFor();
    await shot(admin, '10-admin-4-senhas');
  });

  await step('Fila pública (sem login) mostra 4 aguardando e NÃO expõe nomes/telefones', async () => {
    const p = await newPage(mobile);
    await p.goto(`${BASE}/b/barbearia-teste`);
    await p.getByRole('button', { name: 'Acompanhar fila' }).click();
    await p.getByRole('heading', { name: 'Fila ao vivo' }).waitFor();
    const body = await text(p);
    for (const n of ['001', '002', '003', '004']) if (!body.includes(n)) throw new Error(`fila pública sem a senha ${n}`);
    for (const secret of ['Carlos', 'Bruno', 'Diego', 'Eduardo', '71988880001', '98888']) {
      if (body.includes(secret)) throw new Error(`vazou "${secret}" na fila pública`);
    }
    await shot(p, '11-cliente-fila-publica');
    await p.context().close();
  });

  // ------------------------------------------------------------------ chamar / atender
  await step('CHAMAR PRÓXIMO chama 001; cliente A vê "É sua vez!" SEM recarregar (tempo real)', async () => {
    await admin.getByRole('button', { name: 'Chamar próximo' }).click();
    await admin.getByTestId('current-card').waitFor();
    await A.getByText('É sua vez!').waitFor(RT);
    await A.getByText('Pode vir para a cadeira.').waitFor();
    await shot(A, '12-cliente-e-sua-vez');
    await shot(admin, '13-admin-chamado');
  });

  await step('Com alguém na cadeira, o botão diz quem finaliza e quem chama (igual à TV)', async () => {
    await admin.getByTestId('call-hint').getByText(/^Finaliza a 001 e chama a 002/).waitFor();
    // chamada direta SEM token (= anônimo) à função administrativa deve ser recusada pelo banco
    const r = await rpcFromPage(admin, 'admin_call_next', { p_barbershop_id: '00000000-0000-0000-0000-000000000000' }, '');
    eq(r.status === 403 || r.status === 400, true, 'RPC anônima recusada');
    const r2 = await rpcFromPage(admin, 'admin_advance', { p_shop: '00000000-0000-0000-0000-000000000000' }, '');
    eq(r2.status === 403 || r2.status === 400, true, 'RPC anônima recusada (admin_advance)');
  });

  await step('Cliente B passa a ser alertado em tempo real (pessoas à frente continua 1 até finalizar)', async () => {
    await B.getByText('Falta pouco para a sua vez!').waitFor(RT);
  });

  await step('CHAMAR PRÓXIMO com A na cadeira: A vê "Atendimento concluído." e B é chamado', async () => {
    await admin.getByRole('button', { name: 'Chamar próximo' }).click();
    await A.getByText('Atendimento concluído.').waitFor(RT);
    await A.getByText('Valeu pela preferência! Volte sempre.').waitFor();
    await B.getByText('É sua vez!').waitFor(RT);
    await shot(A, '14-cliente-concluido');
    eq((await admin.getByTestId('stat-done').innerText()).replace(/\D/g, ''), '1', 'atendidos');
  });

  // ------------------------------------------------------------------ não veio / reativar
  await step('NÃO VEIO: B vê "Você perdeu a vez" e a 003 é chamada; ao voltar, B perde a vez e vai para o fim', async () => {
    await admin.getByRole('button', { name: 'Não veio' }).click();
    await B.getByText('Você perdeu a vez').waitFor(RT);
    await B.getByRole('button', { name: 'Pegar senha nova' }).waitFor();
    if (await B.getByRole('button', { name: 'Desistir da senha' }).count()) throw new Error('quem perdeu a vez não desiste, pega outra');
    await admin.getByTestId('current-card').getByText('003').waitFor(RT);
    await admin.getByTestId('ticket-row-2').getByRole('button', { name: 'Voltar para o fim' }).click();
    await B.getByTestId('ahead-text').getByText('Você tem 2 pessoas à sua frente.').waitFor(RT);
  });

  // ------------------------------------------------------------------ cancelar
  await step('CANCELAR SENHA 003 (presencial, chamada) com motivo; some da fila e vai para canceladas', async () => {
    await admin.getByTestId('current-card').getByRole('button', { name: 'Cancelar', exact: true }).click(); // 003 foi chamada no "Não veio"
    await admin.getByLabel('Motivo (opcional)').fill('Cliente foi embora');
    await admin.getByRole('dialog').getByRole('button', { name: 'Cancelar senha' }).click();
    await admin.waitForFunction(() => !document.querySelector('[data-testid="ticket-row-3"]'));
    eq((await admin.getByTestId('stat-cancelled').innerText()).replace(/\D/g, ''), '1', 'cancelados');
  });

  await step('C (004) passa a ser o primeiro e B (002), que perdeu a vez, fica atrás', async () => {
    await C.getByTestId('ahead-text').getByText('Ninguém à sua frente.').waitFor(RT);
    await B.getByTestId('ahead-text').getByText('Você tem 1 pessoa à sua frente.').waitFor(RT);
  });

  // ------------------------------------------------------------------ pausar
  await step('PAUSAR FILA (almoço): cliente novo não consegue pegar senha; quem já tem mantém a posição e vê o aviso', async () => {
    await admin.getByRole('button', { name: 'Pausar fila' }).click();
    const dlg = admin.getByRole('dialog');
    await dlg.getByRole('radio', { name: 'Almoço' }).waitFor();
    await dlg.getByLabel('Volto às').fill('13:00');
    await shot(admin, '15b-admin-pausa-almoco');
    await dlg.getByRole('button', { name: 'Pausar fila' }).click();
    await admin.getByTestId('queue-status').getByText('Pausada').waitFor();
    await B.getByTestId('notice-banner').getByText('Pausa para o almoço. Volto às 13:00.').waitFor(RT);
    await B.getByText('O barbeiro deu uma pausa. Seu lugar na fila está garantido.').waitFor(RT);
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    await p.getByText('Fila pausada').first().waitFor();
    eq(await p.getByRole('button', { name: 'Pegar minha senha' }).isDisabled(), true, 'botão desabilitado');
    const r = await rpcFromPage(p, 'issue_ticket_online', { p_slug: 'barbearia-teste', p_name: 'Furão', p_phone: null, p_request_id: crypto.randomUUID() });
    if (!r.body.includes('QUEUE_PAUSED')) throw new Error(`esperava QUEUE_PAUSED: ${r.body}`);
    await shot(p, '15-cliente-fila-pausada');
    await p.context().close();
    eq(await admin.getByRole('button', { name: 'Chamar próximo' }).isDisabled(), true, 'não chama com a fila pausada');
  });

  await step('RETOMAR FILA e numeração continua (nova senha online = 005, não reinicia)', async () => {
    await admin.getByRole('button', { name: 'Retomar fila' }).click();
    await admin.getByTestId('queue-status').getByText('Aberta').waitFor();
    await B.getByTestId('notice-banner').waitFor({ state: 'detached', timeout: 8000 });
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    await p.getByRole('button', { name: 'Pegar minha senha' }).click();
    await p.getByLabel('Seu nome').fill('Fabio Reis');
    await p.getByRole('button', { name: 'Confirmar senha' }).click();
    await p.waitForURL(/\/senha\/[0-9a-f]{64}$/);
    eq((await p.getByTestId('ticket-number').innerText()).trim(), '005', 'número após pausa');
    await p.context().close();
  });

  // ------------------------------------------------------------------ histórico / encerrar
  await step('Histórico administrativo registra as ações', async () => {
    await admin.reload();
    await admin.getByTestId('queue-status').getByText('Aberta').waitFor();
    await tabTo(admin, 'Dia');
    await admin.getByRole('button', { name: /Histórico de ações/ }).click();
    await admin.getByText('Nada registrado ainda.').or(admin.getByText('Senha emitida').first()).waitFor();
    const body = await text(admin);
    for (const needle of ['Fila aberta', 'Senha emitida', 'Senha chamada', 'Fila pausada', 'Fila retomada', 'Senha cancelada']) {
      if (!body.includes(needle)) throw new Error(`histórico sem "${needle}"`);
    }
  });

  await step('ENCERRAR EXPEDIENTE: cancela quem aguardava; clientes veem "Expediente encerrado"', async () => {
    // 002 e 004/005 aguardam: terminar o 002 antes para não haver atendimento em curso
    await tabTo(admin, 'Fila');
    await admin.getByRole('button', { name: 'Encerrar expediente' }).click();
    await admin.getByRole('button', { name: 'Encerrar agora' }).click();
    await admin.getByTestId('queue-status').getByText('Encerrada').waitFor();
    await C.getByText('Expediente encerrado').first().waitFor(RT);
    await shot(C, '16-cliente-encerrado');
    await tabTo(admin, 'Dia');
    await admin.getByTestId('day-summary').waitFor();
    eq(await admin.getByTestId('sum-done').innerText(), (await admin.getByTestId('stat-done').innerText()).replace(/\D/g, ''), 'resumo: cortes = atendidos');
    await admin.getByTestId('sum-peak').waitFor();
    await admin.getByTestId('day-summary').scrollIntoViewIfNeeded();
    await shot(admin, '17-admin-encerrado');
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    await p.getByText('Expediente encerrado').first().waitFor();
    eq(await p.getByRole('button', { name: 'Pegar minha senha' }).isDisabled(), true, 'botão desabilitado');
    await p.context().close();
  });

  // ------------------------------------------------------------------ segurança
  await step('Segurança: nenhuma resposta ao anônimo contém telefone de cliente', async () => {
    const log = await (await fetch(`${BASE}/__log`)).json();
    const anon = log.filter((l) => l.role === 'anon' && l.status === 200);
    if (anon.length < 10) throw new Error(`log anônimo pequeno demais (${anon.length})`);
    const leaked = anon.filter((l) => /71988880001|988880001|customer_phone|"phone"/.test(l.body));
    if (leaked.length) throw new Error(`vazamento em ${leaked[0].fn}: ${leaked[0].body.slice(0, 120)}`);
  });

  await step('Segurança: anônimo não executa funções administrativas', async () => {
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    for (const fn of ['admin_dashboard', 'admin_call_next', 'admin_open_queue', 'admin_close_queue']) {
      const r = await rpcFromPage(p, fn, { p_barbershop_id: '00000000-0000-0000-0000-000000000000' }, '');
      if (r.status === 200) throw new Error(`${fn} respondeu 200 para anônimo`);
    }
    const r2 = await rpcFromPage(p, 'get_ticket_by_token', { p_token: 'a'.repeat(64) }, '');
    if (r2.status !== 200 || !r2.body.includes('"found": false') && !r2.body.includes('"found":false')) throw new Error(`token inválido deveria retornar found=false: ${r2.body}`);
    await p.context().close();
  });

  await step('Sair do painel volta ao login e /admin passa a exigir login de novo', async () => {
    await menuTo(admin, 'Sair');
    await admin.waitForURL('**/admin/login');
    await admin.goto(`${BASE}/admin`);
    await admin.waitForURL('**/admin/login');
  });
} catch {
  /* mensagem já impressa em step() */
}

await browser.close();
const bad = failures.length;
console.log(`\n${passed} passos ok, ${bad} problema(s).`);
if (bad) { for (const f of failures) console.log(' -', f); process.exit(1); }
console.log('✅  E2E: todos os passos passaram');
