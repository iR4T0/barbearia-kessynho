// Teste de ponta a ponta das melhorias (Chrome real). Roda via tests/e2e/run.sh, depois de flow.test.mjs.
// Cobre: tempo estimado (home e senha), desistência pelo cliente, tela de TV (senha grande,
// próximas, destaque ao chamar) e o link "Tela da TV" no painel.
import { chromium } from 'playwright';

const BASE = process.env.E2E_API_URL;
const OUT = process.env.E2E_OUT ?? '/tmp/e2e-shots';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const SLUG = process.env.E2E_SLUG ?? 'barbearia-teste';
const RT = { timeout: 6000 };

let passed = 0;
const failures = [];
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] });
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' };
const desktop = { viewport: { width: 1280, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' };
const tv = { viewport: { width: 1920, height: 1080 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' };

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
    console.log(`FAIL - ${name}\n       ${String(e.message).split("\n").slice(0,3).join(" ")}\n${(e.stack||"").split("\n").filter((l)=>l.includes("improvements.test")).slice(0,2).join("\n")}`);
    failures.push(`${name}: ${e.message.split('\n')[0]}`);
    throw e;
  }
}
const eq = (a, b, msg) => { if (a !== b) throw new Error(`${msg}: esperado [${b}] obtido [${a}]`); };
async function ytWait(page, fn, opts = { timeout: 6000 }) {
  try { await page.waitForFunction(fn, null, opts); }
  catch { throw new Error(`YT calls: ${JSON.stringify(await page.evaluate(() => window.__ytCalls))} esperando ${fn}`); }
}
const text = (page) => page.locator('body').innerText();

async function takeTicket(page, name) {
  await page.goto(`${BASE}/`);
  await page.getByText('Fila aberta').first().waitFor();
  await page.getByRole('button', { name: 'Pegar minha senha' }).click();
  await page.getByLabel('Seu nome').fill(name);
  await page.getByRole('button', { name: 'Confirmar senha' }).click();
  await page.waitForURL(/\/senha\/[0-9a-f]{64}$/);
  await page.getByTestId('ticket-number').waitFor();
}

let admin, TV, A, B, C;
/** Abas e menu do painel do barbeiro. */
const tabTo = (page, name) => page.getByRole('tab', { name, exact: true }).click();
async function menuTo(page, name, role = 'button') {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('navigation', { name: 'Menu' }).getByRole(role, { name: new RegExp('^' + name) }).click();
}


try {
  await setTime('2027-01-23 09:00:00-03'); // sábado novo
  admin = await newPage(desktop);

  await step('Barbeiro entra e abre a fila do novo sábado; painel tem o passo a passo "Colocar na TV"', async () => {
    await admin.goto(`${BASE}/admin/login`);
    await admin.getByLabel('E-mail').fill('barbeiro@teste.local');
    await admin.getByLabel('Senha', { exact: true }).fill('senha-de-teste');
    await admin.getByRole('button', { name: 'Entrar' }).click();
    await admin.waitForURL('**/admin');
    await admin.getByRole('button', { name: 'Abrir fila' }).click();
    await admin.getByTestId('queue-status').getByText('Aberta').waitFor();
    await menuTo(admin, 'Colocar na TV');
    const addr = (await admin.getByTestId('tv-address').innerText()).trim();
    eq(addr, `${BASE.replace(/^https?:\/\//, '')}/tv`, 'endereço curto da TV');
    eq(await admin.getByRole('dialog').getByRole('link', { name: 'Abrir a tela' }).getAttribute('href'), '/tv', 'link da TV');
    await shot(admin, '33-admin-colocar-na-tv');
    await admin.keyboard.press('Escape');
  });

  await step('Painel tem o link "QR Code" que abre o cartaz para imprimir', async () => {
    await admin.getByRole('button', { name: 'Menu', exact: true }).click();
    const href = await admin.getByRole('link', { name: 'QR Code' }).getAttribute('href');
    await admin.getByRole('button', { name: 'Fechar menu' }).click();
    eq(href, `/b/${SLUG}/qr`, 'link do QR');
    const p = await newPage(desktop);
    await p.goto(`${BASE}${href}`);
    await p.getByRole('img', { name: /QR Code para/ }).waitFor();
    eq((await p.getByTestId('qr-url').innerText()).trim(), BASE.replace(/^https?:\/\//, ''), 'endereço no cartaz');
    await p.getByRole('button', { name: 'Imprimir cartaz' }).waitFor();
    await p.screenshot({ path: `${OUT}/23-qr-cartaz.png`, fullPage: true });
    await p.emulateMedia({ media: 'print' });
    await p.screenshot({ path: `${OUT}/24-qr-impressao.png`, fullPage: true });
    await p.context().close();
  });

  TV = await newPage(tv);
  // Tempo agora (api.met.no) simulado
  await TV.context().route('https://api.met.no/**', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ properties: { timeseries: [{ data: { instant: { details: { air_temperature: 30.6 } }, next_1_hours: { summary: { symbol_code: 'partlycloudy_day' } }, next_6_hours: { details: { air_temperature_max: 33.4, air_temperature_min: 24.2 } } } }] } }) }),
  );
  // Registra o que a TV fala e os toques do "dim-dom" (o navegador de teste não tem alto-falante).
  await TV.addInitScript(() => {
    window.__spoken = [];
    window.__chimes = 0;
    const real = window.speechSynthesis;
    if (real) real.speak = (u) => window.__spoken.push(u.text);
    const Osc = window.OscillatorNode;
    if (Osc) {
      const start = Osc.prototype.start;
      Osc.prototype.start = function (...a) { window.__chimes++; return start.apply(this, a); };
    }
  });
  await step('Tela da TV abre com fila vazia, botão de ativar som e endereço para os clientes', async () => {
    await TV.goto(`${BASE}/tv`);
    await TV.getByTestId('tv-current').waitFor();
    eq((await TV.getByTestId('tv-current').innerText()).trim().toLowerCase(), 'fila aberta', 'fila vazia');
    await TV.getByTestId('tv-empty').getByText('Aguardando próximo cliente').waitFor();
    await TV.getByTestId('tv-qr').getByRole('img', { name: /QR Code/ }).waitFor();
    if (!(await text(TV)).includes('Pegue sua senha pelo celular')) throw new Error('falta o endereço para os clientes');
    const okBtn = TV.getByRole('button', { name: /Aperte OK no controle/ });
    await okBtn.waitFor();
    await shot(TV, '49-tv-antes-do-ok');
    // Controle remoto: qualquer tecla (OK) libera som e tela cheia
    await TV.keyboard.press('Enter');
    await okBtn.waitFor({ state: 'detached' });
    eq(await TV.getByTestId('tv-sound-toggle').count(), 0, 'sem botão de desligar som na TV');
    await shot(TV, '50-tv-vazia');
  });

  A = await newPage(mobile);
  B = await newPage(mobile);
  C = await newPage(mobile);
  await step('Página inicial mostra "Sem espera" com a fila vazia', async () => {
    await A.goto(`${BASE}/`);
    await A.getByTestId('home-wait-estimate').getByText('Sem espera').waitFor();
  });

  await step('Página inicial mostra horário, WhatsApp e Instagram da barbearia', async () => {
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    await p.getByRole('heading', { name: 'Horário' }).waitFor();
    eq(await p.getByRole('link', { name: /WhatsApp/ }).getAttribute('href'), 'https://wa.me/5528999990000', 'link do WhatsApp');
    eq(await p.getByRole('link', { name: '@barbeariateste' }).getAttribute('href'), 'https://instagram.com/barbeariateste', 'link do Instagram');
    const horas = await p.getByTestId('hours').innerText();
    if (!horas.includes('Domingo') || !horas.includes('8h às 12h') || !horas.includes('Fechado')) throw new Error(`horário não entendido: ${horas}`);
    await p.getByTestId('open-now').waitFor();
    await p.screenshot({ path: `${OUT}/20-landing-celular.png`, fullPage: true });
    await p.getByRole('button', { name: 'Pegar minha senha' }).click();
    await p.getByRole('dialog').getByLabel('Seu nome').waitFor();
    await shot(p, '21-landing-formulario');
    await p.context().close();
    const d = await newPage(desktop);
    await d.goto(`${BASE}/`);
    await d.getByRole('heading', { name: 'Horário' }).waitFor();
    await d.screenshot({ path: `${OUT}/22-landing-computador.png`, fullPage: true });
    await d.context().close();
  });

  await step('Página do cliente tem o botão discreto "Acesso do barbeiro" que leva ao login', async () => {
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    await p.getByText('Fila aberta').first().waitFor();
    await p.getByRole('link', { name: 'Acesso do barbeiro' }).click();
    await p.waitForURL('**/admin/login');
    await p.getByLabel('E-mail').waitFor();
    await p.context().close();
  });

  await step('Três clientes pegam senha; o 3º vê espera estimada de cerca de 1h (2 x 30 min padrão)', async () => {
    await takeTicket(A, 'Ana Desistente');
    await takeTicket(B, 'Bruno');
    await takeTicket(C, 'Caio');
    eq((await C.getByTestId('ticket-number').innerText()).trim(), '003', 'número');
    if (!(await C.getByTestId('wait-estimate').innerText()).includes('cerca de 1h')) throw new Error('estimativa');
    if (!/^\d{1,2}h(\d{2})?$/.test((await C.getByTestId('wait-clock').innerText()).trim())) throw new Error('falta o horário previsto');
    eq(await C.getByTestId('queue-dots').locator('span.rounded-full.size-2\\.5').count(), 2, 'fila desenhada com 2 na frente');
    // Hora de sair: C leva 15 min (ainda não é hora); B leva 30 min e a espera dele é ~30 min: hora de sair
    await C.getByTestId('travel').getByRole('button', { name: '15 min' }).click();
    await C.getByTestId('travel').getByText('A gente avisa quando for hora de sair', { exact: false }).waitFor();
    await shot(C, '05b-cliente-hora-de-sair-escolha');
    await B.getByTestId('travel').getByRole('button', { name: '30 min' }).click();
    await B.getByTestId('time-to-go').getByText('Hora de sair!').waitFor();
    await shot(B, '05c-cliente-hora-de-sair');
    if (await C.getByRole('button', { name: 'Me avisar com som' }).count()) throw new Error('escolher o tempo de caminho deveria ligar o aviso com som');
    if (await A.getByTestId('wait-estimate').count()) throw new Error('quem é o próximo não deveria ver estimativa de espera');
    await shot(C, '51-cliente-espera-estimada');
  });

  await step('Home de quem ainda não tem senha: "Se pegar a senha agora, espera estimada: cerca de 1h30"', async () => {
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    eq((await p.getByTestId('home-wait-estimate').innerText()).split(' · ')[0].trim(), 'Se pegar a senha agora, espera estimada: cerca de 1h30', 'estimativa na home');
    await shot(p, '52-home-espera-estimada');
    await p.context().close();
  });

  await step('TV mostra as próximas senhas e quantos aguardam, em tempo real', async () => {
    await TV.waitForFunction(() => document.querySelectorAll('[data-testid="tv-next"] li').length === 3, null, RT);
    const t = await text(TV);
    // As três próximas (sem recado), a primeira com "A seguir"
    if (!t.includes('001') || !t.includes('002') || !t.includes('003')) throw new Error('faltam próximas senhas');
    await TV.getByTestId('tv-next').locator('li').first().getByText('A seguir').waitFor();
    if (!/3\s+pessoas aguardando/.test(t)) throw new Error('falta "3 pessoas aguardando"');
    // Só o primeiro nome das próximas (pedido da barbearia)
    eq(await TV.getByTestId('tv-next').getByTestId('tv-next-name').first().innerText(), 'Ana', 'primeiro nome na TV');
    if (/Desistente/.test(t)) throw new Error('mostra sobrenome');
  });

  await step('Cliente A desiste pelo link (com confirmação); B e C andam na fila', async () => {
    await A.getByRole('button', { name: 'Desistir da senha' }).click();
    await shot(A, '53-cliente-confirmar-desistencia');
    await A.getByRole('button', { name: 'Continuar na fila' }).click();
    eq(await A.getByRole('dialog').count(), 0, 'diálogo fechou sem desistir');
    await A.getByRole('button', { name: 'Desistir da senha' }).click();
    await A.getByRole('button', { name: 'Sim, desistir' }).click();
    await A.getByText('Senha cancelada').waitFor(RT);
    await A.getByText('Motivo: Desistência do cliente.').waitFor();
    eq(await A.getByRole('button', { name: 'Desistir da senha' }).count(), 0, 'botão some depois de desistir');
    await B.getByText('Você é o próximo!').waitFor(RT);
    eq((await C.getByTestId('ahead-text').innerText()).trim(), 'Você tem 1 pessoa à sua frente.', 'C andou');
    await shot(A, '54-cliente-desistiu');
  });

  await step('Painel do barbeiro mostra a desistência no histórico e na lista de canceladas', async () => {
    await tabTo(admin, 'Dia');
    await admin.getByRole('button', { name: /Histórico de ações/ }).click();
    await admin.getByText('Cliente desistiu 001').waitFor(RT);
    await tabTo(admin, 'Fila');
    await admin.getByRole('tab', { name: /Canceladas/ }).click();
    await admin.getByTestId('ticket-row-1').getByText('Desistência do cliente').waitFor();
    await admin.getByRole('tab', { name: /Em fila/ }).click();
  });

  await step('Celular de A fica livre para pegar outra senha depois de desistir', async () => {
    await A.goto(`${BASE}/`);
    await A.getByText('Fila aberta').first().waitFor();
    if ((await text(A)).includes('Você já tem uma senha neste celular')) throw new Error('senha cancelada continua presa no aparelho');
  });

  await step('CHAMAR PRÓXIMO: TV mostra 002 em destaque, sem recarregar', async () => {
    const c0 = await TV.evaluate(() => window.__chimes);
    await admin.getByRole('button', { name: 'Chamar próximo' }).click();
    await TV.getByTestId('tv-call').getByText('002').waitFor(RT);
    const shownAt = Date.now();
    // Nome de quem foi chamado aparece junto (só o atual) e "Sua vez chegou!"
    await TV.getByTestId('tv-call-name').getByText('Bruno').waitFor(RT);
    eq((await TV.getByTestId('tv-call-msg').innerText()).trim().toLowerCase(), 'sua vez chegou!', 'mensagem da chamada');
    // Som: campainha de dois toques (2 toques x 3 parciais) e fala a senha
    await TV.waitForFunction(() => window.__spoken.some((t) => t.startsWith('Senha 2') && t.endsWith('Sua vez.')), null, RT);
    await TV.waitForTimeout(400);
    await shot(TV, '56-tv-chamada-tela-cheia');
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 });
    const shownMs = Date.now() - shownAt;
    if (shownMs < 2500 || shownMs > 3900) throw new Error(`chamada ficou ${shownMs} ms na tela (esperado 3 s)`);
    eq((await TV.evaluate(() => window.__chimes)) - c0, 6, 'campainha tocou uma vez só (dois toques)');
    // Recarregar a página não toca a mesma chamada de novo
    await TV.reload();
    await TV.getByTestId('tv-current').getByText('002').waitFor(RT);
    await TV.keyboard.press('Enter');
    await TV.waitForTimeout(1500);
    eq(await TV.getByTestId('tv-call').count(), 0, 'recarregar não repete a chamada');
    eq((await TV.getByTestId('tv-current').innerText()).trim(), '002', 'senha atual na TV');
    await TV.getByText('Sua vez', { exact: true }).first().waitFor();
    await shot(TV, '55-tv-chamando');
  });

  await step('Dois atendimentos de 20 min ensinam a estimativa: nova senha com 1 à frente vê cerca de 20 min', async () => {
    // TV mostra o primeiro nome das próximas
    await TV.getByTestId('tv-next').getByTestId('tv-next-name').first().waitFor(RT);
    // 002 chamada às 09:00; às 09:20 "Chamar próximo" finaliza a 002 e chama a 003 (um botão só)
    await setTime('2027-01-23 09:20:00-03');
    await admin.getByRole('button', { name: 'Chamar próximo' }).click();
    await TV.getByTestId('tv-current').getByText('003').waitFor(RT);
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 });
    eq((await TV.getByTestId('tv-current').innerText()).trim(), '003', 'chamado continua na TV');
    // segundo atendimento de 20 min (a média só é usada com 2+ atendimentos)
    await takeTicket(B, 'Bruno Volta'); // 004 (B já foi atendido e pega outra)
    await setTime('2027-01-23 09:40:00-03');
    // Com ninguém mais antes da 004... chamar finaliza a 003 e chama a 004; aguardando fica vazio
    await admin.getByRole('button', { name: 'Chamar próximo' }).click();
    await TV.getByTestId('tv-current').getByText('004').waitFor(RT);
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 });
    // Ninguém esperando: o botão só finaliza
    await admin.getByRole('button', { name: 'Finalizar atendimento' }).click();
    await admin.getByTestId('no-current').waitFor(RT);
    await takeTicket(B, 'Bruno Terceira'); // 005 aguardando
    // 002 e 003 atendidos em 20 min cada (a 004 em 0 min não conta); aguardando: 005. Nova senha 006 tem 1 à frente.
    const p = await newPage(mobile);
    await takeTicket(p, 'Dora'); // 006, 1 à frente (005)
    if (!(await p.getByTestId('wait-estimate').innerText()).includes('cerca de 20 min')) throw new Error('estimativa aprendida');
    await p.context().close();
  });

  await step('Outro sábado: barbeiro escolhe começar na senha 250 (continua as senhas de papel)', async () => {
    await setTime('2027-01-30 08:00:00-03');
    await admin.reload();
    await admin.getByRole('button', { name: 'Abrir fila' }).waitFor();
    await admin.getByLabel('Primeira senha de hoje').fill('250');
    await admin.getByRole('button', { name: 'Abrir fila' }).click();
    await admin.getByTestId('queue-status').getByText('Aberta').waitFor();
    await shot(admin, '25-admin-numero-inicial');
    const p = await newPage(mobile);
    await takeTicket(p, 'Papel');
    eq((await p.getByTestId('ticket-number').innerText()).trim(), '250', 'primeira senha');
    await admin.getByTestId('ticket-row-250').waitFor(RT);
    // Com a fila andando, o campo vira "Próxima senha" e acompanha a fila
    await admin.waitForFunction(() => document.querySelector('#start-number')?.value === '251', null, RT);
    await admin.getByText('Próxima senha', { exact: true }).waitFor();
    // Renumerar as de hoje: a 250 vira 300 e o cliente vê na hora, com o mesmo link
    await admin.getByLabel(/Renumerar a senha de hoje/).check();
    await admin.getByLabel('Próxima senha').fill('300');
    await admin.getByRole('button', { name: 'Salvar' }).click();
    await p.waitForFunction(() => document.querySelector('[data-testid="ticket-number"]')?.textContent?.trim() === '300', null, RT);
    await admin.getByTestId('ticket-row-300').waitFor(RT);
    await shot(admin, '27-admin-renumerar');
    // Só as próximas: menor que a última não deixa salvar
    await admin.getByLabel('Próxima senha').fill('299');
    eq(await admin.getByRole('button', { name: 'Salvar' }).isDisabled(), true, 'não salva número menor que o último');
    await admin.getByLabel('Próxima senha').fill('320');
    await admin.getByRole('button', { name: 'Salvar' }).click();
    const p2 = await newPage(mobile);
    await takeTicket(p2, 'Depois');
    eq((await p2.getByTestId('ticket-number').innerText()).trim(), '320', 'só as próximas');
    eq((await p.getByTestId('ticket-number').innerText()).trim(), '300', 'a que já saiu continua');
    await p2.context().close();
    await p.context().close();
  });

  await step('Ajustes: barbeiro limita as senhas pelo celular e põe o endereço; a página do cliente obedece', async () => {
    await menuTo(admin, 'Ajustes');
    const dlg = admin.getByRole('dialog');
    await dlg.getByLabel('Limite de senhas pelo celular por dia').waitFor();
    await dlg.getByLabel('Limite de senhas pelo celular por dia').fill('2');
    await dlg.getByRole('tab', { name: 'Página' }).click();
    await dlg.getByLabel('Endereço').fill('Rua das Flores, 10 - Centro');
    await shot(admin, '28-admin-ajustes');
    await dlg.getByRole('button', { name: 'Salvar ajustes' }).click();
    await admin.getByText('Ajustes salvos.').waitFor();
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    await p.getByText('As senhas pelo celular de hoje acabaram', { exact: false }).waitFor(RT);
    eq(await p.getByRole('button', { name: 'Pegar minha senha' }).isDisabled(), true, 'botão bloqueado no limite');
    await p.getByRole('link', { name: 'Rua das Flores, 10 - Centro' }).waitFor();
    await shot(p, '29-cliente-limite');
    // Balcão continua liberado para o barbeiro
    await admin.getByRole('button', { name: 'Adicionar cliente presencial' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Emitir senha' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Fechar' }).last().click();
    await p.context().close();
  });
  await step('Recado do dia: barbeiro publica "Volto às 13h"; aparece na página do cliente e na TV, e some ao apagar', async () => {
    await tabTo(admin, 'Recado');
    await admin.getByLabel('Recado').fill('Volto às 13h');
    await admin.getByRole('button', { name: 'Publicar recado' }).click();
    await admin.getByText('Recado publicado.').waitFor();
    await admin.getByTestId('notice-status').waitFor(RT);
    await shot(admin, '30-admin-recado');
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    eq((await p.getByTestId('notice-banner').innerText()).includes('Volto às 13h'), true, 'recado na página do cliente');
    await shot(p, '31-cliente-recado');
    await TV.getByTestId('tv-notice').getByText('Volto às 13h').waitFor({ timeout: 15000 });
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 });
    await shot(TV, '32-tv-recado');
    await admin.getByRole('button', { name: 'Apagar' }).click();
    await admin.getByText('Recado apagado.').waitFor();
    await p.getByTestId('notice-banner').waitFor({ state: 'detached', timeout: 15000 });
    await p.context().close();
  });
  await step('Música na TV: link do YouTube nos Ajustes aparece na TV; link errado mostra aviso', async () => {
    await menuTo(admin, 'Ajustes');
    const dlg = admin.getByRole('dialog');
    await dlg.getByRole('tab', { name: 'TV' }).click();
    await dlg.getByLabel('Música de fundo (link do YouTube)').waitFor();
    await dlg.getByLabel('Música de fundo (link do YouTube)').fill('https://exemplo.com/musica');
    await dlg.getByRole('button', { name: 'Salvar ajustes' }).click();
    await dlg.getByText('Cole um link do YouTube').waitFor();
    await dlg.getByLabel('Música de fundo (link do YouTube)').fill('https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG');
    await dlg.getByLabel('Música de fundo (link do YouTube)').scrollIntoViewIfNeeded();
    await shot(admin, '34-admin-musica');
    await dlg.getByRole('button', { name: 'Salvar ajustes' }).click();
    await admin.getByText('Ajustes salvos.').waitFor();
    await TV.getByTestId('tv-music').waitFor({ timeout: 15000 });
    await TV.waitForTimeout(1500);
    await shot(TV, '35-tv-musica');
  });
  await step('Controle de música: pesquisar, tocar agora, fila, pular, volume; a TV obedece, pausa na chamada e passa para a próxima', async () => {
    const stub = (await import('node:fs')).readFileSync(new URL('./fixtures/yt-stub.js', import.meta.url), 'utf8');
    await TV.context().route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: stub }));
    await admin.context().route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 204, body: '' }));
    await admin.context().route('https://www.googleapis.com/youtube/v3/**', (r) => {
      const u = new URL(r.request().url());
      const sn = (id, title) => ({ title, channelTitle: 'Canal Teste', thumbnails: { medium: { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` } } });
      if (u.pathname.endsWith('/search')) {
        return r.fulfill({ json: { items: [
          { id: { videoId: 'aaaaaaaaaa1' }, snippet: sn('aaaaaaaaaa1', 'Samba de Teste &amp; Amigos') },
          { id: { videoId: 'bbbbbbbbbb2' }, snippet: sn('bbbbbbbbbb2', 'Pagode de Teste') },
        ] } });
      }
      return r.fulfill({ json: { items: [{ id: 'ccccccccccc', snippet: sn('ccccccccccc', 'Música do Link') }] } });
    });
    // Sem chave: só colar link
    await tabTo(admin, 'Música');
    await admin.getByLabel('Pesquisar no YouTube ou colar link').fill('samba');
    await admin.getByRole('button', { name: 'Buscar' }).click();
    await admin.getByText('Para pesquisar pelo nome, coloque a chave do YouTube nos Ajustes', { exact: false }).first().waitFor();
    // Coloca a chave nos Ajustes
    await menuTo(admin, 'Ajustes');
    const dlg = admin.getByRole('dialog');
    // Espera os Ajustes carregarem (senão o valor salvo volta por cima do que foi digitado)
    await admin.waitForFunction((el) => el.value === '2', await dlg.getByLabel('Limite de senhas pelo celular por dia').elementHandle(), RT);
    await dlg.getByRole('tab', { name: 'TV' }).click();
    await dlg.getByLabel('Chave do YouTube (para pesquisar músicas)').fill('AIzaSyA-1234567890abcdefghijklmnopqrstu');
    await dlg.getByLabel('Música de fundo (link do YouTube)').fill('');
    // Som da chamada: tipo, volume e testar
    const cs = dlg.getByTestId('call-sound');
    eq(await cs.getByRole('switch', { name: 'Tocar som ao chamar' }).getAttribute('aria-checked'), 'true', 'som ligado por padrão');
    await cs.getByLabel('Som', { exact: true }).selectOption('sino');
    await cs.getByLabel('Volume', { exact: false }).fill('40');
    eq((await cs.getByTestId('call-volume').innerText()).trim(), '40%', 'volume escolhido');
    await cs.getByRole('button', { name: 'Testar som' }).click();
    await shot(admin, '69-ajustes-som-da-chamada');
    await dlg.getByRole('button', { name: 'Salvar ajustes' }).click();
    await admin.getByText('Ajustes salvos.').first().waitFor();
    // Pesquisa e toca
    await admin.getByRole('button', { name: 'Buscar' }).click();
    await admin.getByTestId('music-results').getByText('Samba de Teste & Amigos').waitFor();
    await shot(admin, '36-admin-musica-busca');
    await admin.getByTestId('music-results').getByRole('button', { name: 'Tocar agora' }).first().click();
    await admin.getByTestId('music-current').getByText('Samba de Teste & Amigos').waitFor();
    // Rádio: a TV abre o Mix do YouTube a partir da música escolhida
    await admin.getByTestId('music-radio').waitFor();
    await TV.getByTestId('tv-music-title').getByText('Samba de Teste & Amigos').waitFor({ timeout: 15000 });
    await ytWait(TV, () => window.__ytCalls?.includes('new:aaaaaaaaaa1|RDaaaaaaaaaa1') && window.__ytCalls.includes('play'), RT);
    // Recarregar a página continua do Mix onde estava (não volta para a primeira pesquisada)
    await TV.evaluate(() => { window.__ytAuto(); window.__ytAuto(); });
    await TV.waitForFunction(() => (localStorage.getItem('tv-music-pos') ?? '').includes('radio000002'), null, RT);
    // Navegador de TV que apaga o localStorage ao recarregar: a cópia no cookie segura
    await TV.evaluate(() => localStorage.clear());
    await TV.reload();
    await TV.getByTestId('tv-current').waitFor();
    // OK do controle em modo setinha (clique) só liga o som: não abre a pesquisa
    const vpTv = TV.viewportSize();
    await TV.mouse.click(vpTv.width - 420, 80);
    await TV.waitForTimeout(1500);
    eq(await TV.getByTestId('tv-search').count(), 0, 'recarregar e apertar OK não abre a pesquisa');
    await ytWait(TV, () => window.__ytCalls.includes('playlistarr:radio000002') || (window.__ytCalls.includes('cueplaylistarr:radio000002') && window.__ytCalls.includes('play')), RT);
    eq(await TV.evaluate(() => window.__ytPlayer.vid), 'radio000002', 'continuou da música que estava tocando');
    await admin.getByTestId('music-results').getByRole('button', { name: 'Depois desta' }).nth(1).click();
    await admin.getByTestId('music-radio').waitFor({ state: 'detached' });
    // Pôr outra na fila não reinicia a que está tocando
    await TV.waitForTimeout(1500);
    if (await TV.evaluate(() => window.__ytCalls.some((c) => c.startsWith('load:aaaa') || c.startsWith('playlist:RDaaaa')))) throw new Error('reiniciou a música');
    // Pular: a última da fila abre o rádio dela
    await admin.getByRole('button', { name: 'Próxima música' }).click();
    await TV.getByTestId('tv-music-title').getByText('Pagode de Teste').waitFor({ timeout: 15000 });
    await ytWait(TV, () => window.__ytCalls.includes('playlist:RDbbbbbbbbbb2'), RT);
    await admin.getByTestId('music-radio').waitFor();
    // Próxima no rádio: o YouTube passa para a sugerida
    await admin.getByRole('button', { name: 'Próxima música' }).click();
    await ytWait(TV, () => window.__ytCalls.includes('nextVideo'), RT);
    await TV.getByTestId('tv-music-title').getByText('Sugerida pelo YouTube 1').waitFor({ timeout: 15000 });
    await admin.getByRole('button', { name: 'Música anterior' }).click();
    await ytWait(TV, () => window.__ytCalls.includes('previousVideo'), RT);
    await TV.getByTestId('tv-music-title').getByText('Pagode de Teste').waitFor({ timeout: 15000 });
    // Volume
    await admin.getByRole('button', { name: 'Diminuir volume' }).click();
    await admin.getByTestId('music-volume').getByText('70%').waitFor();
    await ytWait(TV, () => window.__ytCalls.includes('vol:70'), { timeout: 15000 });
    // Na chamada a música abaixa (não para) e depois volta ao volume de antes
    await TV.evaluate(() => { window.__ytCalls.length = 0; });
    await admin.getByRole('button', { name: 'Chamar próximo' }).click();
    await TV.getByTestId('tv-call').waitFor({ timeout: 15000 });
    await ytWait(TV, () => window.__ytCalls.includes('vol:8'), RT);
    if (await TV.evaluate(() => window.__ytCalls.includes('pause'))) throw new Error('parou a música na chamada');
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 });
    await ytWait(TV, () => window.__ytCalls.lastIndexOf('vol:70') > window.__ytCalls.indexOf('vol:8'), RT);
    await TV.waitForTimeout(300);
    await shot(TV, '37-tv-musica-tocando');
    // A música acabou: TV passa para a próxima sozinha (fila volta ao início)
    await setTime('2027-01-30 08:10:00-03');
    await TV.evaluate(() => window.__ytEnd());
    await TV.waitForTimeout(800);
    if (!(await TV.getByTestId('tv-music-title').getByText('Pagode de Teste').count())) throw new Error('rádio parou antes do fim');
    // O Mix acabou: o rádio começa outro a partir da última sugerida, sem parar
    await TV.evaluate(() => window.__ytEnd(true));
    await ytWait(TV, () => window.__ytCalls.includes('playlist:RDradio000002'), RT);
    // Colar link adiciona com o título certo
    await admin.getByLabel('Pesquisar no YouTube ou colar link').fill('https://youtu.be/ccccccccccc');
    await admin.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await admin.getByText(/^Na fila\./).first().waitFor();
    await admin.getByRole('button', { name: /Fila de músicas \(3\)/ }).click();
    await admin.getByTestId('music-queue').getByText('Música do Link').waitFor();
    // Com música nova na fila, quando a atual acaba a TV vai para ela e abre o rádio dela
    await fetch(`${BASE}/__log/clear`);
    for (let i = 0; i < 60; i++) {
      const log = await (await fetch(`${BASE}/__log`)).json();
      if (log.some((l) => l.role === 'anon' && l.fn === 'get_public_queue' && l.body.includes('ccccccccccc'))) break;
      await TV.waitForTimeout(500);
    }
    await setTime('2027-01-30 08:12:00-03');
    // O YouTube passa para a próxima sugerida do Mix: aí entra a que o barbeiro pôs na fila
    await TV.evaluate(() => window.__ytAuto());
    await ytWait(TV, () => window.__ytCalls.includes('playlist:RDccccccccccc'), RT);
    await TV.getByTestId('tv-music-title').getByText('Música do Link').waitFor({ timeout: 15000 });
    // Aparelho que ignora a troca de música: a TV recria o player sozinha (como recarregar a página)
    await TV.evaluate(() => { window.__ytIgnore = true; window.__ytCalls.length = 0; });
    await admin.getByTestId('music-queue').getByRole('button', { name: 'Tocar', exact: true }).first().click();
    await ytWait(TV, () => window.__ytCalls.some((c) => c.startsWith('ignored:')), RT);
    await TV.evaluate(() => { window.__ytIgnore = false; });
    await ytWait(TV, () => window.__ytCalls.includes('new:aaaaaaaaaa1'), { timeout: 15000 });
    await TV.getByTestId('tv-music-title').getByText('Samba de Teste & Amigos').waitFor({ timeout: 15000 });
    // Volta para a última da fila (rádio), como estava
    await admin.getByTestId('music-queue').getByRole('button', { name: 'Tocar', exact: true }).last().click();
    await TV.getByTestId('tv-music-title').getByText('Música do Link').waitFor({ timeout: 15000 });
    await admin.getByTestId('music-current').scrollIntoViewIfNeeded();
    await shot(admin, '38-admin-musica-fila');
    await admin.getByRole('button', { name: 'Pausar', exact: true }).click();
    await TV.getByTestId('tv-music-title').getByText('Pausada', { exact: false }).waitFor({ timeout: 15000 });
  });
  await step('TV em várias resoluções (1080p, 4K, 720p, 4:3, 16:10, ultrawide), com e sem recado: tudo visível, sem rolagem', async () => {
    const original = TV.viewportSize();
    const sizes = [[1920, 1080], [3840, 2160], [1280, 720], [1366, 768], [1024, 768], [1440, 900], [2560, 1080]];
    const check = async (label) => {
      for (const [w, h] of sizes) {
        await TV.setViewportSize({ width: w, height: h });
        await TV.waitForTimeout(350);
        const problems = await TV.evaluate(() => {
          const vw = window.innerWidth, vh = window.innerHeight;
          const out = [];
          const de = document.documentElement;
          if (de.scrollHeight > vh + 1 || de.scrollWidth > vw + 1) out.push(`rolagem ${de.scrollWidth}x${de.scrollHeight}`);
          for (const id of ['tv-qr', 'tv-music', 'tv-current', 'tv-clock', 'tv-next', 'tv-notice']) {
            const el = document.querySelector(`[data-testid="${id}"]`);
            if (!el) { if (['tv-qr', 'tv-music', 'tv-current', 'tv-clock'].includes(id)) out.push(`${id} sumiu`); continue; }
            const b = el.getBoundingClientRect();
            if (b.left < -1 || b.top < -1 || b.right > vw + 1 || b.bottom > vh + 1) out.push(`${id} cortado (${Math.round(b.right)}x${Math.round(b.bottom)})`);
          }
          // Senha e próximas não podem ficar uma por cima da outra; QR com tamanho para mirar
          const cur = document.querySelector('[data-testid="tv-current"]')?.closest('.ticket-paper');
          const nxt = document.querySelector('[data-testid="tv-next"]');
          const qrEl = document.querySelector('[data-testid="tv-qr"]');
          if (cur && nxt && nxt.getBoundingClientRect().top < cur.getBoundingClientRect().bottom - 1) out.push('próximas por cima da senha');
          if (cur && cur.scrollHeight > cur.clientHeight + 2) out.push('senha cortada');
          if (qrEl && qrEl.scrollHeight > qrEl.clientHeight + 2) out.push('quadro do QR cortado');
          if (nxt && qrEl && qrEl.getBoundingClientRect().top < nxt.getBoundingClientRect().bottom - 1) out.push('QR por cima das próximas');
          const qrImg = qrEl?.querySelector('svg');
          if (qrImg && qrImg.getBoundingClientRect().height < vh * 0.12) out.push(`QR pequeno (${Math.round(qrImg.getBoundingClientRect().height)}px)`);
          // Nada dentro da tela pode passar da borda (nem texto encavalado para fora)
          const main = document.querySelector('main');
          for (const el of main ? main.querySelectorAll('*') : []) {
            const b = el.getBoundingClientRect();
            if (b.width && (b.bottom > vh + 1 || b.right > vw + 1)) { out.push(`passa da borda: ${el.tagName.toLowerCase()} ${String(el.className).slice(0, 60)}`); break; }
          }
          return out;
        });
        if (problems.length) throw new Error(`${label} ${w}x${h}: ${problems.join(', ')}`);
        if (label === 'sem recado' && [1920, 3840, 1024].includes(w)) await shot(TV, `60-tv-${w}x${h}`);
      }
    };
    await check('sem recado');
    // Recado longo (140 letras, o máximo): precisa caber inteiro na TV
    const longo = 'AVISO Informamos que a barbearia estará fechada do dia 1º ao dia 11. Retornaremos com atendimento normal no dia 12. Obrigado e boas festas!!';
    await tabTo(admin, 'Recado');
    await admin.getByLabel('Recado').fill(longo.slice(0, 140));
    await admin.getByRole('button', { name: 'Publicar recado' }).click();
    await TV.getByTestId('tv-notice').waitFor({ timeout: 15000 });
    await check('com recado');
    for (const [w, h] of [[1920, 1080], [1280, 720], [1024, 768]]) {
      await TV.setViewportSize({ width: w, height: h });
      await TV.waitForTimeout(150);
      const cut = await TV.getByTestId('tv-notice').evaluate((el) => { const t = el.lastElementChild; return t.scrollHeight > t.clientHeight + 2; });
      eq(cut, false, `recado longo cortado em ${w}x${h}`);
    }
    await TV.setViewportSize({ width: 1920, height: 1080 });
    await shot(TV, '61-tv-com-recado');
    await admin.getByRole('button', { name: 'Apagar' }).click();
    await TV.getByTestId('tv-notice').waitFor({ state: 'detached', timeout: 15000 });
    if (original) await TV.setViewportSize(original);
  });
  await step('Chamar de novo: a TV mostra a mesma senha outra vez em tela cheia', async () => {
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 });
    await admin.getByRole('button', { name: /Chamar de novo/ }).click();
    await admin.getByText('chamada de novo.', { exact: false }).first().waitFor();
    await TV.getByTestId('tv-call').getByText('300').waitFor({ timeout: 15000 });
    await admin.getByTestId('current-card').getByText('chamada 2ª vez').waitFor();
    {
      const vp = admin.viewportSize();
      await admin.setViewportSize({ width: 390, height: 844 });
      await tabTo(admin, 'Fila');
      await admin.evaluate(() => window.scrollTo(0, 0));
      await admin.waitForTimeout(300);
      await admin.screenshot({ path: `${OUT}/35f-painel-chamando.png` });
      await admin.setViewportSize(vp);
    }
  });

  await step('Pesquisar música pela TV com o controle: código do painel, setas e OK', async () => {
    await TV.context().route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 204, body: '' }));
    await TV.context().route('https://www.googleapis.com/youtube/v3/**', (r) => r.fulfill({ json: { items: [
      { id: { videoId: 'ddddddddddd' }, snippet: { title: 'Forró pela TV', channelTitle: 'Canal TV', thumbnails: {} } },
      { id: { videoId: 'eeeeeeeeeee' }, snippet: { title: 'Sertanejo pela TV', channelTitle: 'Canal TV', thumbnails: {} } },
    ] } }));
    // O código aparece no painel, em "Colocar na TV"
    await menuTo(admin, 'Colocar na TV');
    const code = (await admin.getByTestId('tv-code').innerText()).trim();
    if (!/^\d{6}$/.test(code)) throw new Error(`código da TV estranho: ${code}`);
    await admin.getByRole('dialog').getByRole('button', { name: 'Fechar' }).last().click();
    // Controle: foca "Pesquisar música" e aperta OK
    await TV.getByTestId('tv-search-open').focus();
    await TV.keyboard.press('Enter');
    const box = TV.getByTestId('tv-search');
    await box.getByLabel('Código da TV').waitFor();
    await TV.keyboard.type('123456' === code ? '654321' : '123456');
    await TV.keyboard.press('Enter');
    await box.getByText('Código errado', { exact: false }).waitFor({ timeout: 8000 });
    await box.getByLabel('Código da TV').fill(code);
    await TV.keyboard.press('Enter');
    await box.getByLabel('Nome do cantor ou da música').waitFor(RT);
    // Sugestões enquanto digita (igual ao YouTube): seta para baixo e OK pesquisa a sugestão
    await TV.context().route('https://suggestqueries.google.com/**', (r) => {
      const u = new URL(r.request().url());
      const cb = u.searchParams.get('callback');
      r.fulfill({ contentType: 'text/javascript', body: `${cb}(${JSON.stringify([u.searchParams.get('q'), [['forró das antigas', 0], ['forró pé de serra', 0]], {}])})` });
    });
    await TV.keyboard.type('forró');
    await box.getByTestId('tv-suggestions').getByText('forró das antigas').waitFor(RT);
    await TV.keyboard.press('ArrowDown');
    eq(await TV.evaluate(() => document.activeElement?.textContent?.trim()), 'forró das antigas', 'seta para baixo vai para a sugestão');
    await TV.keyboard.press('Enter');
    eq(await box.getByLabel('Nome do cantor ou da música').inputValue(), 'forró das antigas', 'sugestão vira a pesquisa');
    await box.getByTestId('tv-search-results').getByText('Sertanejo pela TV').waitFor(RT);
    await shot(TV, '62-tv-pesquisar');
    // Foco já está no 1º resultado: seta para a direita e OK toca o 2º
    await TV.keyboard.press('ArrowRight');
    await TV.keyboard.press('Enter');
    await box.waitFor({ state: 'detached', timeout: 8000 });
    await TV.getByTestId('tv-music-title').getByText('Sertanejo pela TV').waitFor({ timeout: 15000 });
    await ytWait(TV, () => window.__ytCalls.some((c) => c.endsWith('playlist:RDeeeeeeeeeee')), RT);
    await tabTo(admin, 'Música');
    await admin.getByTestId('music-current').getByText('Sertanejo pela TV').waitFor({ timeout: 15000 });
    // O código fica guardado: na próxima vez vai direto para a pesquisa, e Voltar fecha
    await TV.getByTestId('tv-search-open').focus();
    await TV.keyboard.press('Enter');
    await box.getByLabel('Nome do cantor ou da música').waitFor(RT);
    await TV.keyboard.press('ArrowDown');
    await TV.keyboard.press('Escape');
    await box.waitFor({ state: 'detached' });
    // Setas pulam direto de botão em botão: direita anda no topo, para baixo vai para os botões do vídeo
    await TV.getByTestId('tv-call-next').focus();
    await TV.keyboard.press('ArrowRight');
    eq(await TV.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'tv-recall', 'direita: próximo botão do topo');
    await TV.keyboard.press('ArrowDown');
    eq(await TV.evaluate(() => (document.activeElement?.getAttribute('data-testid') ?? '').startsWith('tv-music-')), true, 'para baixo: botões do vídeo');
    await TV.keyboard.press('ArrowUp');
    eq(await TV.evaluate(() => document.activeElement?.closest('header') !== null), true, 'para cima: volta ao topo');
    // Chamar a senha pelo controle: quem estava na cadeira termina e o próximo é chamado
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 });
    const antes = (await TV.getByTestId('tv-current').innerText()).trim();
    await TV.getByTestId('tv-call-next').focus();
    await TV.keyboard.press('Enter');
    await TV.getByTestId('tv-call').waitFor({ timeout: 15000 });
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 });
    const depois = (await TV.getByTestId('tv-current').innerText()).trim();
    if (depois === antes) throw new Error('controle não chamou o próximo');
    await admin.getByTestId('current-number').getByText(depois).waitFor({ timeout: 15000 }).catch(() => undefined);
    // Setas andam entre os botões do topo; "Chamar de novo" repete a chamada
    await setTime('2027-01-30 08:20:00-03');
    await TV.getByTestId('tv-recall').focus();
    await TV.keyboard.press('Enter');
    await TV.getByTestId('tv-call').getByText(depois).waitFor({ timeout: 15000 });
    await shot(TV, '63-tv-chamada-pelo-controle');
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 });
    // Botões no próprio vídeo, igual no YouTube: escondidos até o controle chegar neles
    const ctl = TV.getByTestId('tv-music-controls');
    eq(await ctl.evaluate((el) => getComputedStyle(el).opacity), '0', 'botões do vídeo escondidos');
    await TV.getByTestId('tv-music-toggle').focus();
    await TV.waitForTimeout(300);
    eq(await ctl.evaluate((el) => getComputedStyle(el).opacity), '1', 'botões do vídeo aparecem com o foco');
    await shot(TV, '64-tv-botoes-no-video');
    await TV.keyboard.press('Enter');
    await TV.getByRole('button', { name: 'Tocar', exact: true }).waitFor({ timeout: 15000 });
    await TV.keyboard.press('Enter');
    await TV.getByRole('button', { name: 'Pausar', exact: true }).waitFor({ timeout: 15000 });
    await TV.evaluate(() => { window.__ytCalls.length = 0; });
    await TV.getByTestId('tv-music-skip').focus();
    await TV.keyboard.press('Enter');
    await ytWait(TV, () => window.__ytCalls.some((c) => c === 'nextVideo' || c.startsWith('load') || c.startsWith('playlist') || c.startsWith('cue')), RT);
    eq(await TV.getByTestId('tv-vol-down').count(), 0, 'sem botão de volume no vídeo');
    // Tecla de mídia do controle (play/pause) pausa a música
    await TV.locator('body').focus().catch(() => undefined);
    await TV.keyboard.press('MediaPlayPause');
    await TV.getByTestId('tv-music-title').getByText('Pausada', { exact: false }).waitFor({ timeout: 15000 });
    // "Não veio" (tecla amarela): quem foi chamado perde a vez e a TV chama o próximo
    const antesNv = (await TV.getByTestId('tv-current').innerText()).trim();
    await setTime('2027-01-30 08:25:00-03');
    await TV.getByTestId('tv-no-show').focus();
    await TV.keyboard.press('Enter');
    await TV.waitForFunction((a) => (document.querySelector('[data-testid="tv-current"]')?.textContent ?? '').trim() !== a, antesNv, RT);
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
    // Tecla vermelha = Chamar próximo
    const antes2 = (await TV.getByTestId('tv-current').innerText()).trim();
    await setTime('2027-01-30 08:30:00-03');
    await TV.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ColorF0Red', keyCode: 403 })));
    await TV.waitForFunction((a) => (document.querySelector('[data-testid="tv-current"]')?.textContent ?? '').trim() !== a, antes2, RT);
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
    // Navegador em modo setinha: o botão mais perto fica selecionado sem mirar, e o OK aperta ele
    const magBox = await TV.getByTestId('tv-search-open').boundingBox();
    const px = magBox.x + magBox.width / 2;
    const py = magBox.y + magBox.height + 40;
    await TV.mouse.move(px - 30, py + 5);
    await TV.mouse.move(px, py, { steps: 3 });
    eq(await TV.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'tv-search-open', 'setinha perto seleciona o botão');
    await shot(TV, '65-tv-setinha-ima');
    await TV.mouse.click(px, py);
    await TV.getByTestId('tv-search').getByLabel('Nome do cantor ou da música').waitFor(RT);
    await TV.waitForTimeout(300);
    await TV.keyboard.press('Escape');
    await TV.getByTestId('tv-search').waitFor({ state: 'detached', timeout: 5000 });
    // Teclas de número: 5 volta a tocar a música, 1 chama o próximo
    await TV.locator('body').focus().catch(() => undefined);
    await TV.keyboard.press('5');
    await TV.getByRole('button', { name: 'Pausar', exact: true }).waitFor({ state: 'attached', timeout: 15000 });
    const antes3 = (await TV.getByTestId('tv-current').innerText()).trim();
    await setTime('2027-01-30 08:35:00-03');
    await TV.keyboard.press('1');
    await TV.waitForFunction((a) => (document.querySelector('[data-testid="tv-current"]')?.textContent ?? '').trim() !== a, antes3, RT);
    // Letreiro embaixo do vídeo e botões do topo que somem com o controle parado
    await TV.getByTestId('tv-call').waitFor({ state: 'detached', timeout: 12000 }).catch(() => undefined);
    await TV.getByTestId('tv-ticker').waitFor(RT);
    await TV.getByTestId('tv-weather').getByText('31°').waitFor(RT);
    await TV.getByTestId('tv-weather').getByText('Parcialmente nublado · 24° a 33°').waitFor(RT);
    await TV.getByTestId('tv-weather-icon').waitFor();
    if (!/^[a-zç-]+-feira, \d{1,2} de [a-z]{3}|^(sábado|domingo), \d{1,2} de [a-z]{3}/.test((await TV.getByTestId('tv-date').innerText()).trim())) throw new Error('data no topo da TV');
    await TV.waitForTimeout(10500);
    eq(await TV.getByTestId('tv-header-ctl').evaluate((el) => getComputedStyle(el).opacity), '0', 'botões do topo somem');
    eq(await TV.locator('header h1').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true, 'nome da barbearia inteiro no topo');
    await shot(TV, '66-tv-limpa-com-letreiro');
    await TV.keyboard.press('ArrowRight');
    await TV.waitForTimeout(450);
    eq(await TV.getByTestId('tv-header-ctl').evaluate((el) => getComputedStyle(el).opacity), '1', 'botões voltam com o controle');
  });

  await step('Painel no celular (360 px): nada vaza para o lado, atalhos arrumados e código da TV à vista', async () => {
    const original = admin.viewportSize();
    await admin.setViewportSize({ width: 360, height: 780 });
    await admin.waitForTimeout(300);
    const over = await admin.evaluate(() => {
      const w = document.documentElement.clientWidth;
      const bad = [...document.querySelectorAll('main *')].filter((el) => el.getBoundingClientRect().right > w + 1 && el.closest('[aria-hidden="true"]') === null).map((el) => `${el.tagName}.${String(el.className).slice(0, 60)}`);
      return { scroll: document.documentElement.scrollWidth, w, bad: bad.slice(0, 5) };
    });
    eq(over.bad.length, 0, `elementos vazando: ${JSON.stringify(over.bad)}`);
    eq(over.scroll <= over.w, true, 'sem rolagem para o lado');
    await admin.getByRole('button', { name: 'Menu', exact: true }).click();
    const code = (await admin.getByTestId('nav-tv-code').innerText()).replace(/\D/g, '');
    await admin.getByRole('button', { name: 'Fechar menu' }).click();
    eq(code.length, 6, 'código da TV no atalho');
    await tabTo(admin, 'Fila');
    await admin.evaluate(() => window.scrollTo(0, 0));
    await admin.screenshot({ path: `${OUT}/35-painel-celular.png`, fullPage: true });
    await admin.screenshot({ path: `${OUT}/35a-painel-topo.png` });
    await admin.getByRole('button', { name: 'Menu', exact: true }).click();
    await admin.screenshot({ path: `${OUT}/35b-painel-menu.png` });
    await admin.getByRole('button', { name: 'Fechar menu' }).click();
    for (const [t, f] of [['Recado', '35c-painel-recado'], ['Música', '35d-painel-musica'], ['Dia', '35e-painel-dia']]) {
      await tabTo(admin, t);
      await admin.waitForTimeout(200);
      await admin.screenshot({ path: `${OUT}/${f}.png`, fullPage: true });
    }
    await tabTo(admin, 'Fila');
    await admin.setViewportSize(original);
  });

  await step('Tabela de preços: barbeiro cadastra nos Ajustes, aparece na página e o cliente escolhe o serviço', async () => {
    await menuTo(admin, 'Ajustes');
    const dlg = admin.getByRole('dialog');
    // Espera os Ajustes carregarem antes de apagar o limite (senão o valor salvo volta por cima)
    const limite = dlg.getByLabel('Limite de senhas pelo celular por dia');
    await admin.waitForFunction((el) => el.value === '2', await limite.elementHandle(), RT);
    await limite.fill('');
    await dlg.getByRole('tab', { name: 'Preços' }).click();
    await dlg.getByRole('button', { name: 'Adicionar serviço' }).click();
    await dlg.getByLabel('Serviço 1', { exact: true }).fill('Corte');
    await dlg.getByLabel('Preço do serviço 1').fill('35');
    await dlg.getByRole('button', { name: 'Adicionar serviço' }).click();
    await dlg.getByLabel('Serviço 2', { exact: true }).fill('Corte + barba');
    await dlg.getByLabel('Preço do serviço 2').fill('50,00');
    await dlg.getByRole('button', { name: 'Adicionar serviço' }).click();
    await dlg.getByLabel('Serviço 3', { exact: true }).fill('Barba');
    await dlg.getByLabel('Preço do serviço 3').fill('abc');
    await dlg.getByRole('button', { name: 'Salvar ajustes' }).click();
    await dlg.getByText('Preço inválido em "Barba"').waitFor();
    await dlg.getByLabel('Preço do serviço 3').fill('20');
    await dlg.getByLabel('Serviço 3', { exact: true }).scrollIntoViewIfNeeded();
    await shot(admin, '39-admin-precos');
    await dlg.getByRole('button', { name: 'Salvar ajustes' }).click();
    await admin.getByText('Ajustes salvos.').first().waitFor();
    const p = await newPage(mobile);
    await p.goto(`${BASE}/`);
    await p.getByTestId('price-list').getByText('R$ 50').waitFor(RT);
    await p.getByTestId('price-list').scrollIntoViewIfNeeded();
    await shot(p, '40-cliente-precos');
    {
      // Prints dos Ajustes no celular, aba por aba
      const vp = admin.viewportSize();
      await admin.setViewportSize({ width: 390, height: 844 });
      await menuTo(admin, 'Ajustes');
      const d2 = admin.getByRole('dialog');
      await d2.getByLabel('Limite de senhas pelo celular por dia').waitFor();
      for (const [t, f] of [['Fila', '42a-ajustes-fila'], ['Preços', '42b-ajustes-precos'], ['Página', '42c-ajustes-pagina'], ['TV', '42d-ajustes-tv']]) {
        await d2.getByRole('tab', { name: t }).click();
        await admin.waitForTimeout(150);
        await admin.screenshot({ path: `${OUT}/${f}.png` });
      }
      await d2.getByRole('tab', { name: 'Página' }).click();
      await d2.getByTestId('hours-editor').waitFor();
      await admin.screenshot({ path: `${OUT}/42e-ajustes-horario.png`, fullPage: false });
      await d2.getByRole('switch', { name: 'Quarta aberto' }).click();
      await d2.getByLabel('Quarta abre').waitFor();
      eq(await d2.getByRole('switch', { name: 'Quarta aberto' }).getAttribute('aria-checked'), 'true', 'quarta aberta');
      await d2.getByRole('switch', { name: 'Quarta aberto' }).click(); // volta a fechar
      // Link de avaliação do Google: link errado é recusado; o certo vai para o letreiro da TV
      await d2.getByLabel('Link de avaliação do Google').fill('https://exemplo.com/avaliar');
      await d2.getByRole('button', { name: 'Salvar ajustes' }).click();
      await d2.getByText('Esse link não é do Google', { exact: false }).waitFor();
      await d2.getByLabel('Link de avaliação do Google').fill('https://g.page/r/teste123/review');
      await d2.getByRole('button', { name: 'Salvar ajustes' }).click();
      await d2.waitFor({ state: 'detached' });
      await TV.getByTestId('tv-ticker').getByText('Gostou do corte?').waitFor({ timeout: 60000 });
      await shot(TV, '67-tv-avaliacao-google');
      await admin.setViewportSize(vp);
    }
    await p.getByRole('button', { name: 'Pegar minha senha' }).click();
    await p.getByLabel('Seu nome').fill('Cliente Corte');
    await p.getByRole('radio', { name: /Corte \+ barba/ }).click();
    await shot(p, '41-cliente-escolhe-servico');
    await p.getByRole('button', { name: 'Confirmar senha' }).click();
    await p.waitForURL(/\/senha\/[0-9a-f]{64}$/);
    const firstUrl = p.url();
    eq((await p.getByTestId('ticket-service').innerText()).trim(), '· Corte + barba', 'serviço na senha');
    const n = (await p.getByTestId('ticket-number').innerText()).trim();
    await tabTo(admin, 'Fila');
    await admin.getByTestId(`ticket-service-${Number(n)}`).getByText('Corte + barba').waitFor(RT);
    // Pegar senha para outra pessoa (filho, amigo) no mesmo celular
    await p.goto(`${BASE}/`);
    await p.getByRole('button', { name: 'Pegar senha para outra pessoa' }).click();
    await p.getByTestId('other-person-hint').waitFor();
    await p.getByLabel('Nome de quem vai cortar').fill('Filho do Cliente');
    await p.getByRole('button', { name: 'Confirmar senha' }).click();
    await p.waitForURL(/\/senha\/[0-9a-f]{64}$/);
    const n2 = (await p.getByTestId('ticket-number').innerText()).trim();
    if (n2 === n) throw new Error('não gerou outra senha');
    await p.goto(`${BASE}/`);
    const mine = p.getByTestId('my-tickets');
    await mine.getByText('Suas senhas neste celular').waitFor();
    await mine.getByText('Filho do Cliente').waitFor();
    await mine.getByText('Cliente Corte').waitFor();
    eq(await mine.getByRole('link', { name: /Ver a senha/ }).count(), 2, 'as duas senhas no celular');
    await shot(p, '68-cliente-duas-senhas');
    // Depois do corte: a senha mostra "Curtiu o corte?" com o botão do Google
    await p.goto(firstUrl);
    await tabTo(admin, 'Fila');
    for (let i = 0; i < 10 && (await p.getByTestId('google-review').count()) === 0; i++) {
      const btn = admin.getByRole('button', { name: /^(Chamar próximo|Finalizar atendimento)$/ });
      if (await btn.count()) await btn.first().click();
      await p.waitForTimeout(1500);
    }
    await p.getByTestId('google-review').getByRole('link', { name: /Avaliar no Google/ }).waitFor(RT);
    await shot(p, '70-cliente-avaliar-google');
    // E na página inicial do mesmo celular também
    await p.goto(`${BASE}/`);
    await p.getByTestId('google-review').waitFor(RT);
    await p.context().close();
  });
} catch {
  /* mensagem já impressa em step() */
}

await browser.close();
const bad = failures.length;
console.log(`\n${passed} passos ok, ${bad} problema(s).`);
if (bad) { for (const f of failures) console.log(' -', f); process.exit(1); }
console.log('✅  E2E (melhorias): todos os passos passaram');
