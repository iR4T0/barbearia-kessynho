import { formatTicketNumber, pluralize } from '../lib/format';
import type { PublicQueue } from '../lib/types';
import { Card } from './ui';

/** Painel público da fila: só números, nenhum dado pessoal. */
export function QueueBoard({ queue }: { queue: NonNullable<PublicQueue['queue']> }) {
  const next = queue.next_numbers;
  return (
    <Card>
      <h2 className="font-display text-lg font-semibold uppercase tracking-wide text-gold-300">Fila ao vivo</h2>
      <dl className="mt-3 grid grid-cols-3 gap-3 text-center">
        <Stat label="Em atendimento" value={formatTicketNumber(queue.current_number)} />
        <Stat label="Aguardando" value={String(queue.waiting_count)} />
        <Stat label="Atendidos" value={String(queue.done_count)} />
      </dl>
      <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-cream/55">Próximas senhas</p>
      {next.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {next.map((n) => (
            <li key={n} className="rounded-lg border border-gold-500/30 bg-ink px-3 py-1.5 font-display text-lg tracking-wider text-gold-300">
              {formatTicketNumber(n)}
            </li>
          ))}
          {queue.waiting_count > next.length ? (
            <li className="self-center text-sm text-cream/55">
              +{queue.waiting_count - next.length} {pluralize(queue.waiting_count - next.length, 'senha', 'senhas')}
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-cream/70">Ninguém aguardando agora.</p>
      )}
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-ink/70 px-2 py-3">
      <dd className="font-display text-3xl font-semibold text-cream">{value}</dd>
      <dt className="mt-0.5 text-[11px] font-medium uppercase tracking-wider text-cream/55">{label}</dt>
    </div>
  );
}
