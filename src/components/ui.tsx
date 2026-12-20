import type { ReactNode } from 'react';
import type { TicketSource, TicketStatus } from '../lib/types';
import { STATUS_LABEL } from '../lib/queueLogic';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-white/8 bg-graphite-800/90 p-5 shadow-lg ${className}`}>{children}</section>;
}

const STATUS_STYLE: Record<TicketStatus, string> = {
  waiting: 'bg-warn/15 text-warn border-warn/40',
  called: 'bg-gold-500/20 text-gold-300 border-gold-400/60',
  in_service: 'bg-gold-500/20 text-gold-300 border-gold-400/60',
  done: 'bg-ok/15 text-ok border-ok/40',
  skipped: 'bg-white/5 text-cream/70 border-white/20',
  cancelled: 'bg-danger/10 text-danger border-danger/40',
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function SourceBadge({ source }: { source: TicketSource }) {
  return (
    <span className="inline-flex items-center rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-xs font-medium text-cream/70">
      {source === 'online' ? 'Online' : 'Presencial'}
    </span>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-semibold text-cream">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-cream/55">{hint}</p> : null}
    </div>
  );
}

export const inputClass =
  'block min-h-12 w-full rounded-xl border border-white/12 bg-ink px-4 text-base text-cream placeholder:text-cream/35 focus:border-gold-400 focus:outline-2 focus:outline-gold-400/40';

export function LiveDot({ live }: { live: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-cream/55" title={live ? 'Atualização em tempo real ativa' : 'Atualizando periodicamente'}>
      <span className={`size-2 rounded-full ${live ? 'bg-ok' : 'bg-warn'}`} />
      {live ? 'ao vivo' : 'reconectando…'}
    </span>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-red-100">
      <p>{message}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="mt-2 font-semibold underline underline-offset-2">
          Tentar de novo
        </button>
      ) : null}
    </div>
  );
}

/** Bolinha colorida + texto curto: o mesmo jeito de mostrar estado em todas as telas. */
export function StatusDot({ tone, children, testId }: { tone: 'ok' | 'warn' | 'off' | 'accent'; children: ReactNode; testId?: string }) {
  const color = { ok: 'bg-ok', warn: 'bg-warn', off: 'bg-cream/30', accent: 'bg-gold-500' }[tone];
  return (
    <span data-testid={testId} className="inline-flex items-center gap-1.5 text-sm font-semibold text-cream/80">
      <span className={`size-2 rounded-full ${color}`} aria-hidden="true" />
      {children}
    </span>
  );
}
