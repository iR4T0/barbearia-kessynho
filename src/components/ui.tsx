import type { ReactNode } from 'react';
import type { TicketSource, TicketStatus } from '../lib/types';
import { STATUS_LABEL } from '../lib/queueLogic';

export function Card({ children, className = '', flat = false }: { children: ReactNode; className?: string; flat?: boolean }) {
  // flat: sem caixa (seções dentro das abas do painel)
  if (flat) return <section className={className}>{children}</section>;
  return <section className={`rounded-[20px] border border-white/[0.06] bg-graphite-800/70 p-5 sm:p-6 ${className}`}>{children}</section>;
}

// Estado da senha: bolinha + texto, sem selo colorido.
const STATUS_STYLE: Record<TicketStatus, { dot: string; text: string }> = {
  waiting: { dot: 'bg-cream/35', text: 'text-cream/70' },
  called: { dot: 'bg-gold-500', text: 'text-gold-300' },
  in_service: { dot: 'bg-gold-500', text: 'text-gold-300' },
  done: { dot: 'bg-ok', text: 'text-ok' },
  skipped: { dot: 'bg-cream/20', text: 'text-cream/50' },
  cancelled: { dot: 'bg-danger', text: 'text-danger' },
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  const st = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${st.text}`}>
      <span className={`size-1.5 rounded-full ${st.dot}`} aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function SourceBadge({ source }: { source: TicketSource }) {
  return <span className="text-cream/55">{source === 'online' ? 'Online' : 'Presencial'}</span>;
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
  'block min-h-12 w-full rounded-xl border border-white/10 bg-ink/70 px-4 text-base text-cream placeholder:text-cream/35 focus:border-gold-400 focus:outline-2 focus:outline-gold-400/40';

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
export function StatusDot({ tone, children, testId, small = false }: { tone: 'ok' | 'warn' | 'off' | 'accent'; children: ReactNode; testId?: string; small?: boolean }) {
  const color = { ok: 'bg-ok', warn: 'bg-warn', off: 'bg-cream/30', accent: 'bg-gold-500' }[tone];
  return (
    <span data-testid={testId} className={`inline-flex items-center gap-1.5 font-semibold text-cream/80 ${small ? 'text-xs' : 'text-sm'}`}>
      <span className={`size-2 rounded-full ${color}`} aria-hidden="true" />
      {children}
    </span>
  );
}
