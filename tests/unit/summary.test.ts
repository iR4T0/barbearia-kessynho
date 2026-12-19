import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatMinutes, summarizeDay } from '../../src/lib/summary.ts';
import type { AdminTicket } from '../../src/lib/types.ts';

const base = { name: 'X', phone: null, cancel_reason: null, token: 't', called_at: null, started_at: null, finished_at: null };
const tk = (n: number, o: Partial<AdminTicket>): AdminTicket => ({ ...base, id: String(n), number: n, source: 'online', status: 'waiting', issued_at: '2026-12-19T12:00:00Z', ...o }) as AdminTicket;

test('summarizeDay: cortes, médias, pico e origem', () => {
  const s = summarizeDay(
    [
      // 9h em São Paulo (12h UTC)
      tk(250, { status: 'done', issued_at: '2026-12-19T12:00:00Z', called_at: '2026-12-19T12:10:00Z', started_at: '2026-12-19T12:12:00Z', finished_at: '2026-12-19T12:42:00Z' }),
      tk(251, { status: 'done', source: 'walk_in', issued_at: '2026-12-19T12:20:00Z', called_at: '2026-12-19T12:50:00Z', started_at: '2026-12-19T12:50:00Z', finished_at: '2026-12-19T13:10:00Z' }),
      tk(252, { status: 'cancelled', issued_at: '2026-12-19T12:40:00Z' }),
      // 10h
      tk(253, { status: 'waiting', issued_at: '2026-12-19T13:05:00Z' }),
    ],
    'America/Sao_Paulo',
  );
  assert.equal(s.done, 2);
  assert.equal(s.notServed, 1);
  assert.equal(s.online, 3);
  assert.equal(s.walkin, 1);
  assert.equal(s.avgServiceMin, 25); // 30 e 20
  assert.equal(s.avgWaitMin, 20); // 10 e 30
  assert.deepEqual(s.peak, { hour: 9, count: 3 });
});

test('summarizeDay: dia vazio', () => {
  const s = summarizeDay([], 'America/Sao_Paulo');
  assert.equal(s.done, 0);
  assert.equal(s.avgServiceMin, null);
  assert.equal(s.peak, null);
});

test('formatMinutes', () => {
  assert.equal(formatMinutes(null), '—');
  assert.equal(formatMinutes(25), '25 min');
  assert.equal(formatMinutes(60), '1h');
  assert.equal(formatMinutes(75), '1h15');
});
