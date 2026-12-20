import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aheadText, describeHistory, getTrackerAlert, isActiveStatus } from '../../src/lib/queueLogic.ts';
import type { HistoryEntry, TicketStatus, TicketView } from '../../src/lib/types.ts';

function view(over: Partial<TicketView['ticket']> & { ahead?: number | null; qstate?: TicketView['queue']['state']; threshold?: number }): TicketView {
  return {
    found: true,
    token: 'a'.repeat(64),
    shop: { id: 's', name: 'Barbearia', slug: 'barbearia', logo_url: null },
    queue: { id: 'q', date: '2026-12-19', state: over.qstate ?? 'open', current_number: 3 },
    ticket: {
      number: 9,
      name: 'Joao',
      status: 'waiting',
      source: 'online',
      issued_at: '2026-12-19T12:00:00Z',
      called_at: null,
      finished_at: null,
      cancel_reason: null,
      ...over,
    },
    people_ahead: over.ahead === undefined ? 5 : over.ahead,
    position: null,
    alert_threshold: over.threshold ?? 2,
  };
}

test('aheadText concorda com o número de pessoas', () => {
  assert.equal(aheadText(0), 'Ninguém à sua frente.');
  assert.equal(aheadText(1), 'Você tem 1 pessoa à sua frente.');
  assert.equal(aheadText(4), 'Você tem 4 pessoas à sua frente.');
  assert.equal(aheadText(null), '');
});

test('longe da vez: sem alerta', () => {
  assert.equal(getTrackerAlert(view({ ahead: 5 })).level, 'none');
  assert.equal(getTrackerAlert(view({ ahead: 3 })).level, 'none');
});

test('faltando duas senhas: "Falta pouco para a sua vez! Já pode vir para a barbearia."', () => {
  const a = getTrackerAlert(view({ ahead: 2 }));
  assert.equal(a.level, 'soon');
  assert.equal(`${a.title} ${a.message}`, 'Falta pouco para a sua vez! Já pode vir para a barbearia.');
  assert.equal(getTrackerAlert(view({ ahead: 1 })).level, 'soon');
});

test('o limite do alerta vem da configuração da barbearia', () => {
  assert.equal(getTrackerAlert(view({ ahead: 3, threshold: 3 })).level, 'soon');
  assert.equal(getTrackerAlert(view({ ahead: 3, threshold: 2 })).level, 'none');
});

test('ninguém à frente: é o próximo', () => {
  assert.equal(getTrackerAlert(view({ ahead: 0 })).level, 'next');
});

test('chamado: "É sua vez! Pode vir para a cadeira."', () => {
  const a = getTrackerAlert(view({ status: 'called', ahead: 0 }));
  assert.equal(a.level, 'called');
  assert.equal(`${a.title} ${a.message}`, 'É sua vez! Pode vir para a cadeira.');
});

test('finalizado: "Atendimento concluído. Valeu pela preferência! Volte sempre."', () => {
  const a = getTrackerAlert(view({ status: 'done', ahead: null }));
  assert.equal(a.level, 'done');
  assert.equal(`${a.title} ${a.message}`, 'Atendimento concluído. Valeu pela preferência! Volte sempre.');
});

test('cancelado mostra o motivo; pulada orienta falar com o barbeiro', () => {
  assert.match(getTrackerAlert(view({ status: 'cancelled', cancel_reason: 'Expediente encerrado', ahead: null })).message, /Expediente encerrado/);
  assert.equal(getTrackerAlert(view({ status: 'skipped', ahead: null })).level, 'skipped');
});

test('fila encerrada com senha ainda aguardando', () => {
  assert.equal(getTrackerAlert(view({ qstate: 'ended', ahead: 1 })).level, 'ended');
});

test('isActiveStatus', () => {
  const active: TicketStatus[] = ['waiting', 'called', 'in_service', 'skipped'];
  const inactive: TicketStatus[] = ['done', 'cancelled'];
  for (const s of active) assert.equal(isActiveStatus(s), true, s);
  for (const s of inactive) assert.equal(isActiveStatus(s), false, s);
});

test('describeHistory', () => {
  const base: HistoryEntry = { id: 1, action: 'ticket_called', actor_type: 'barber', number: 15, details: {}, created_at: '' };
  assert.equal(describeHistory(base), 'Senha chamada 015');
  assert.equal(describeHistory({ ...base, action: 'ticket_issued', details: { source: 'walk_in' } }), 'Senha emitida 015 (presencial)');
  assert.equal(describeHistory({ ...base, action: 'ticket_cancelled', details: { reason: 'desistiu' } }), 'Senha cancelada 015 (desistiu)');
  assert.equal(describeHistory({ ...base, action: 'queue_closed', number: null, details: { cancelled: 3 } }), 'Expediente encerrado (3 senhas canceladas)');
  assert.equal(describeHistory({ ...base, action: 'algo_novo', number: null }), 'algo_novo');
});
