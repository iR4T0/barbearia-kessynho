import type { AlertLevel, TrackerAlert } from '../lib/queueLogic';

const STYLE: Record<Exclude<AlertLevel, 'none'>, string> = {
  soon: 'border-gold-400/70 bg-gold-500/15 text-gold-200',
  next: 'border-gold-300 bg-gold-500/25 text-gold-100',
  called: 'pulse-ring border-gold-300 bg-linear-to-b from-gold-300 to-gold-500 text-ink',
  in_service: 'border-ok/50 bg-ok/15 text-green-100',
  done: 'border-ok/50 bg-ok/15 text-green-100',
  skipped: 'border-warn/50 bg-warn/10 text-amber-100',
  cancelled: 'border-danger/50 bg-danger/10 text-red-100',
  ended: 'border-white/20 bg-white/5 text-cream/85',
};

export function AlertBanner({ alert }: { alert: TrackerAlert }) {
  if (alert.level === 'none') return null;
  const strong = alert.level === 'called';
  return (
    <div
      role="status"
      aria-live={strong ? 'assertive' : 'polite'}
      data-alert={alert.level}
      className={`rounded-2xl border px-5 py-4 text-center ${STYLE[alert.level]}`}
    >
      <p className={`font-display font-semibold uppercase tracking-wide ${strong ? 'text-3xl' : 'text-xl'}`}>{alert.title}</p>
      {alert.message ? <p className={`mt-1 ${strong ? 'text-lg font-semibold' : 'text-sm opacity-90'}`}>{alert.message}</p> : null}
    </div>
  );
}
