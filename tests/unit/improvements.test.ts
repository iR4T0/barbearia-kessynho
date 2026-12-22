import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHours, fmtDay, openNow, nextQueueDay } from '../../src/lib/hours.ts';
import { shouldAnnounce, speechText } from '../../src/lib/announce.ts';
import { formatWait } from '../../src/lib/format.ts';
import { describeHistory } from '../../src/lib/queueLogic.ts';

test('formatWait: texto curto e arredondado para cima em blocos de 5 min', () => {
  assert.equal(formatWait(0), 'agora');
  assert.equal(formatWait(1), 'cerca de 5 min');
  assert.equal(formatWait(7), 'cerca de 10 min');
  assert.equal(formatWait(30), 'cerca de 30 min');
  assert.equal(formatWait(59), 'cerca de 1h');
  assert.equal(formatWait(70), 'cerca de 1h10');
  assert.equal(formatWait(125), 'cerca de 2h05');
  assert.equal(formatWait(null), '');
  assert.equal(formatWait(undefined), '');
  assert.equal(formatWait(-3), '');
});

test('TV: só anuncia quando uma senha NOVA é chamada', () => {
  assert.equal(shouldAnnounce(undefined, 5), false, 'primeira carga não toca');
  assert.equal(shouldAnnounce(undefined, null), false);
  assert.equal(shouldAnnounce(null, 1), true, 'primeira chamada do dia');
  assert.equal(shouldAnnounce(1, 2), true, 'próxima senha');
  assert.equal(shouldAnnounce(2, 2), false, 'mesma senha (atualização da tela)');
  assert.equal(shouldAnnounce(2, null), false, 'atendimento terminou, ninguém chamado');
  assert.equal(shouldAnnounce(1, 3), true, 'senha 2 foi pulada');
  assert.equal(speechText(7), 'Senha 7. Sua vez.');
  assert.equal(speechText(584, 'Simão'), 'Senha 584, Simão. Sua vez.');
});

test('histórico mostra a desistência do cliente', () => {
  assert.equal(
    describeHistory({ id: 1, action: 'ticket_withdrawn', actor_type: 'customer', number: 4, details: {}, created_at: '' }),
    'Cliente desistiu 004',
  );
});

import { parseYoutube } from '../../src/lib/youtube.ts';
test('parseYoutube: vídeo, playlist, youtu.be e links inválidos', () => {
  assert.deepEqual(parseYoutube('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), { videoId: 'dQw4w9WgXcQ', listId: null });
  assert.deepEqual(parseYoutube('youtu.be/dQw4w9WgXcQ?si=abc'), { videoId: 'dQw4w9WgXcQ', listId: null });
  assert.deepEqual(parseYoutube('https://music.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG'), { videoId: null, listId: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG' });
  assert.deepEqual(parseYoutube('https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ'), { videoId: 'dQw4w9WgXcQ', listId: 'RDdQw4w9WgXcQ' });
  assert.equal(parseYoutube('https://exemplo.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(parseYoutube(''), null);
});

import { formatPrice, parsePrice } from '../../src/lib/format.ts';
test('preço: formata e lê como o barbeiro digita', () => {
  assert.equal(formatPrice(3500), 'R$ 35');
  assert.equal(formatPrice(3550), 'R$ 35,50');
  assert.equal(formatPrice(null), '');
  assert.equal(parsePrice('35'), 3500);
  assert.equal(parsePrice('35,5'), 3550);
  assert.equal(parsePrice('R$ 40,00'), 4000);
  assert.equal(parsePrice(''), null);
  assert.ok(Number.isNaN(parsePrice('abc') as number));
});

test('sugestões do histórico: começo do texto ou de uma palavra, sem acento', async () => {
  const { historyMatches } = await import('../../src/lib/suggest.ts');
  const list = ['Zé Neto e Cristiano', 'pagode anos 90', 'Forró das antigas', 'Thiaguinho'];
  assert.deepEqual(historyMatches('forro', list), ['Forró das antigas']);
  assert.deepEqual(historyMatches('cris', list), ['Zé Neto e Cristiano']);
  assert.deepEqual(historyMatches('x', list), []);
});


test('parseHours entende o horário escrito nos Ajustes', () => {
  const w = parseHours('Seg, ter e qui a sáb, das 8h às 19h. Dom, das 8h às 12h. Fechado às quartas.');
  assert.ok(w);
  assert.equal(fmtDay(w[1]), '8h às 19h');
  assert.equal(fmtDay(w[2]), '8h às 19h');
  assert.equal(fmtDay(w[3]), 'Fechado');
  assert.equal(fmtDay(w[4]), '8h às 19h');
  assert.equal(fmtDay(w[6]), '8h às 19h');
  assert.equal(fmtDay(w[0]), '8h às 12h');
  assert.equal(parseHours('Atendo quando der'), null);
  assert.equal(fmtDay(parseHours('Segunda a sexta 9:30 - 18h')![5]), '9h30 às 18h');
  assert.equal(openNow(w, { day: 1, min: 600 }).text, 'Barbearia aberta, até as 19h');
  assert.equal(openNow(w, { day: 2, min: 1200 }).text, 'Barbearia fechada, abre quinta às 8h');
  assert.equal(nextQueueDay([6], 1), 'sábado');
  assert.equal(nextQueueDay([6], 5), 'amanhã');
});

test('etaClock mostra o horário previsto arredondado', async () => {
  const { etaClock } = await import('../../src/lib/format.ts');
  const base = new Date('2027-01-30T15:02:00-03:00');
  assert.equal(etaClock(36, base), '15h40');
  assert.equal(etaClock(58, base), '16h');
});

test('hoursToText volta para o mesmo horário', async () => {
  const { hoursToText, parseHours: ph, fmtDay: fd } = await import('../../src/lib/hours.ts');
  const w = ph('Seg, ter e qui a sáb, das 8h às 19h. Dom, das 8h às 12h. Fechado às quartas.')!;
  const t = hoursToText(w);
  assert.equal(t, 'Seg, ter, qui, sex e sáb, das 8h às 19h. Dom, das 8h às 12h. Fechado às quartas.');
  const back = ph(t)!;
  for (let d = 0; d < 7; d++) assert.equal(fd(back[d]), fd(w[d]));
  w[2] = { open: 510, close: 1110 };
  assert.equal(fd(ph(hoursToText(w))![2]), '8h30 às 18h30');
});

test('describeSymbol traduz o tempo', async () => {
  const { describeSymbol } = await import('../../src/lib/weather.ts');
  assert.equal(describeSymbol('partlycloudy_day'), 'Parcialmente nublado');
  assert.equal(describeSymbol('rainshowers_night'), 'Pancadas de chuva');
  assert.equal(describeSymbol('lightrain'), 'Garoa');
  assert.equal(describeSymbol('clearsky_day'), 'Céu limpo');
});

test('chamada: identificação única e toca uma vez só', async () => {
  const { callKey, shouldAnnounceCall } = await import('../../src/lib/announce.ts');
  const k1 = callKey(5, '2027-01-01T10:00:00Z');
  const k2 = callKey(5, '2027-01-01T10:05:00Z');
  assert.equal(callKey(null, 'x'), null);
  assert.equal(shouldAnnounceCall(undefined, k1, null), false, 'primeira carga/recarregar não toca');
  assert.equal(shouldAnnounceCall(callKey(4, 'a'), k1, null), true, 'senha nova toca');
  assert.equal(shouldAnnounceCall(k1, k1, null), false, 'atualização repetida não toca');
  assert.equal(shouldAnnounceCall(k1, k2, null), true, 'chamar de novo toca');
  assert.equal(shouldAnnounceCall(callKey(4, 'a'), k1, k1), false, 'chamada que já tocou não toca de novo');
  assert.equal(shouldAnnounceCall(k1, null, null), false, 'ninguém na cadeira');
});
