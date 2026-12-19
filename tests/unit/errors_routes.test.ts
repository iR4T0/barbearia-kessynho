import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, ERROR_MESSAGES, friendlyMessage, toApiError } from '../../src/lib/errors.ts';
import { matchRoute } from '../../src/lib/routes.ts';

test('toApiError reconhece o código do banco na mensagem', () => {
  const e = toApiError({ message: 'QUEUE_PAUSED', code: 'P0001' });
  assert.equal(e.code, 'QUEUE_PAUSED');
  assert.equal(e.message, ERROR_MESSAGES['QUEUE_PAUSED']);
});

test('toApiError reconhece código dentro de texto maior', () => {
  assert.equal(toApiError({ message: 'ERROR: ACTIVE_TICKET_IN_PROGRESS' }).code, 'ACTIVE_TICKET_IN_PROGRESS');
});

test('toApiError: 42501 e permission denied viram NOT_AUTHORIZED', () => {
  assert.equal(toApiError({ message: 'x', code: '42501' }).code, 'NOT_AUTHORIZED');
  assert.equal(toApiError({ message: 'permission denied for table tickets' }).code, 'NOT_AUTHORIZED');
  assert.equal(toApiError({ message: 'JWT expired' }).code, 'NOT_AUTHORIZED');
});

test('toApiError: falha de rede', () => {
  assert.equal(toApiError(new TypeError('Failed to fetch')).code, 'NETWORK');
});

test('toApiError: desconhecido não vaza detalhes técnicos', () => {
  const e = toApiError({ message: 'relation "tickets" does not exist at character 15' });
  assert.equal(e.code, 'UNKNOWN');
  assert.ok(!e.message.includes('relation'));
  assert.equal(friendlyMessage(null), ERROR_MESSAGES['UNKNOWN']);
});

test('toApiError preserva ApiError existente', () => {
  const original = new ApiError('QUEUE_FULL');
  assert.equal(toApiError(original), original);
});

test('todo código lançado pelo banco tem tradução', () => {
  // Códigos usados em RAISE EXCEPTION nas migrações.
  const used = [
    'INVALID_NAME', 'INVALID_PHONE', 'SHOP_NOT_FOUND', 'NOT_OPERATING_DAY', 'QUEUE_NOT_OPEN', 'QUEUE_CLOSED',
    'QUEUE_PAUSED', 'QUEUE_FULL', 'TOO_MANY_REQUESTS', 'PHONE_ALREADY_HAS_TICKET', 'NOT_AUTHORIZED',
    'ACTIVE_TICKET_IN_PROGRESS', 'NO_WAITING_TICKETS', 'INVALID_TICKET_STATUS', 'INVALID_QUEUE_STATUS',
    'TICKET_NOT_FOUND', 'INVALID_TIMEZONE',
  ];
  for (const c of used) assert.ok(ERROR_MESSAGES[c], `sem tradução: ${c}`);
});

test('matchRoute', () => {
  const token = 'ab'.repeat(32);
  assert.deepEqual(matchRoute('/'), { name: 'home' });
  assert.deepEqual(matchRoute(''), { name: 'home' });
  assert.deepEqual(matchRoute('/admin'), { name: 'admin' });
  assert.deepEqual(matchRoute('/admin/'), { name: 'admin' });
  assert.deepEqual(matchRoute('/admin/login'), { name: 'adminLogin' });
  assert.deepEqual(matchRoute(`/senha/${token}`), { name: 'ticket', token });
  assert.deepEqual(matchRoute('/b/minha-barbearia'), { name: 'shop', slug: 'minha-barbearia' });
  assert.deepEqual(matchRoute('/senha/curto'), { name: 'notFound' });
  assert.deepEqual(matchRoute('/senha/' + 'Z'.repeat(64)), { name: 'notFound' });
  assert.deepEqual(matchRoute('/b/Maiusculas'), { name: 'notFound' });
  assert.deepEqual(matchRoute('/qualquer/coisa'), { name: 'notFound' });
  assert.deepEqual(matchRoute('/tv'), { name: 'tv', slug: null });
  assert.deepEqual(matchRoute('/tv/'), { name: 'tv', slug: null });
  assert.deepEqual(matchRoute('/b/minha-barbearia/tv'), { name: 'tv', slug: 'minha-barbearia' });
  assert.deepEqual(matchRoute('/b/Maiusculas/tv'), { name: 'notFound' });
  assert.deepEqual(matchRoute('/qr'), { name: 'qr', slug: null });
  assert.deepEqual(matchRoute('/b/minha-barbearia/qr'), { name: 'qr', slug: 'minha-barbearia' });
});
