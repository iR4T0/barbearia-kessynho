import { useEffect, useState } from 'react';
import { formatMinutes, summarizeDay } from '../../lib/summary';
import type { AdminTicket } from '../../lib/types';
import { Card } from '../ui';

/** Resumo do dia para o barbeiro: só os números que importam. */
export function DaySummaryCard({ tickets, timeZone, defaultOpen }: { tickets: AdminTicket[]; timeZone: string; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  // Ao encerrar o expediente, o resumo abre sozinho.
  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);
  const s = summarizeDay(tickets, timeZone);
  return (
    <Card flat>
      <button
        type="button"
        className="flex min-h-11 w-full items-center justify-between text-left"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <h2 className="text-base font-semibold text-cream">Resumo do dia</h2>
        <span className="text-sm text-cream/60">{open ? 'Fechar' : `${s.done} ${s.done === 1 ? 'corte' : 'cortes'}`}</span>
      </button>
      {open ? (
        <div className="mt-3" data-testid="day-summary">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label="Cortes feitos" value={String(s.done)} testId="sum-done" />
            <Tile label="Tempo médio do corte" value={formatMinutes(s.avgServiceMin)} testId="sum-service" />
            <Tile label="Espera média" value={formatMinutes(s.avgWaitMin)} testId="sum-wait" />
            <Tile label="Não atendidos" value={String(s.notServed)} testId="sum-not-served" />
          </dl>
          <ul className="mt-4 space-y-1 text-[15px] text-cream/80">
            {s.peak ? (
              <li data-testid="sum-peak">
                Horário de mais movimento: <strong className="text-cream">das {s.peak.hour}h às {s.peak.hour + 1}h</strong> ({s.peak.count}{' '}
                {s.peak.count === 1 ? 'senha' : 'senhas'})
              </li>
            ) : null}
            {s.online + s.walkin > 0 ? (
              <li>
                Pelo celular: <strong className="text-cream">{s.online}</strong> · No balcão: <strong className="text-cream">{s.walkin}</strong>
              </li>
            ) : (
              <li>Nenhuma senha hoje ainda.</li>
            )}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}

function Tile({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-xl bg-white/5 px-3 py-3 text-center">
      <dd className="text-2xl font-bold text-cream" data-testid={testId}>
        {value}
      </dd>
      <dt className="mt-0.5 text-xs text-cream/60">{label}</dt>
    </div>
  );
}
