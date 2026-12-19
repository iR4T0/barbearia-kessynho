import type { AdminTicket } from './types';

export interface DaySummary {
  done: number;
  notServed: number;
  online: number;
  walkin: number;
  /** Minutos médios de corte (início → fim), null sem dados. */
  avgServiceMin: number | null;
  /** Minutos médios de espera (pegou a senha → foi chamado), null sem dados. */
  avgWaitMin: number | null;
  /** Hora local (0–23) com mais senhas emitidas e quantas foram. */
  peak: { hour: number; count: number } | null;
}

const minutes = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 60000;
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);

function localHour(iso: string, timeZone: string): number {
  const h = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(iso));
  return Number.parseInt(h, 10);
}

/** Resumo do dia (puro, testável) a partir das senhas do painel. */
export function summarizeDay(tickets: AdminTicket[], timeZone: string): DaySummary {
  const done = tickets.filter((t) => t.status === 'done');
  const service = done
    .filter((t) => t.started_at && t.finished_at)
    .map((t) => minutes(t.started_at as string, t.finished_at as string))
    .filter((m) => m > 0 && m < 240);
  const wait = tickets
    .filter((t) => t.called_at)
    .map((t) => minutes(t.issued_at, t.called_at as string))
    .filter((m) => m >= 0 && m < 720);

  const byHour = new Map<number, number>();
  for (const t of tickets) {
    const h = localHour(t.issued_at, timeZone);
    byHour.set(h, (byHour.get(h) ?? 0) + 1);
  }
  let peak: DaySummary['peak'] = null;
  for (const [hour, count] of [...byHour.entries()].sort((a, b) => a[0] - b[0])) {
    if (!peak || count > peak.count) peak = { hour, count };
  }

  return {
    done: done.length,
    notServed: tickets.filter((t) => t.status === 'cancelled').length,
    online: tickets.filter((t) => t.source === 'online').length,
    walkin: tickets.filter((t) => t.source !== 'online').length,
    avgServiceMin: avg(service),
    avgWaitMin: avg(wait),
    peak,
  };
}

export function formatMinutes(m: number | null): string {
  if (m === null) return '—';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`;
}
