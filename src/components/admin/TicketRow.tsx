import { formatStoredPhone, formatTicketNumber, formatTime, whatsappLink } from '../../lib/format';
import type { AdminTicket } from '../../lib/types';
import { Button } from '../Button';
import { SourceBadge, StatusBadge } from '../ui';

interface Props {
  ticket: AdminTicket;
  busy: boolean;
  shopName: string;
  onSkip: (t: AdminTicket) => void;
  onCancel: (t: AdminTicket) => void;
  onRestore: (t: AdminTicket) => void;
  onCopyLink: (t: AdminTicket) => void;
}

export function TicketRow({ ticket: t, busy, shopName, onSkip, onCancel, onRestore, onCopyLink }: Props) {
  const live = t.status === 'waiting' || t.status === 'called' || t.status === 'in_service' || t.status === 'skipped';
  const link = `${window.location.origin}/senha/${t.token}`;
  const wa = t.phone ? whatsappLink(t.phone, `Olá ${t.name}! Acompanhe sua senha ${formatTicketNumber(t.number)} na ${shopName}: ${link}`) : null;

  return (
    <li
      data-testid={`ticket-row-${t.number}`}
      className={`flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center ${
        t.status === 'called' || t.status === 'in_service' ? '-mx-3 rounded-xl bg-gold-500/[0.08] px-3' : ''
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3.5">
        <span
          className={`w-[3.2ch] shrink-0 font-display text-[1.75rem] leading-none tabular-nums ${
            t.status === 'called' || t.status === 'in_service' ? 'text-gold-400' : live ? 'text-cream' : 'text-cream/40'
          }`}
        >
          {formatTicketNumber(t.number)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate text-base font-semibold text-cream">{t.name}</span>
            <StatusBadge status={t.status} />
            {t.service ? <span className="text-sm font-semibold text-cream/80" data-testid={`ticket-service-${t.number}`}>{t.service}</span> : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-cream/55">
            <span>{formatTime(t.issued_at)}</span>
            <span aria-hidden="true">·</span>
            <SourceBadge source={t.source} />
            {t.phone ? (
              <>
                <span aria-hidden="true">·</span>
                <a href={wa ?? undefined} target="_blank" rel="noopener noreferrer" className="font-medium text-gold-300 underline underline-offset-2">
                  {formatStoredPhone(t.phone)}
                </a>
              </>
            ) : null}
            {t.status === 'cancelled' && t.cancel_reason ? <span className="text-danger">({t.cancel_reason})</span> : null}
          </div>
        </div>
      </div>

      {live ? (
        <div className="flex flex-wrap gap-1.5 pl-[calc(3.2ch+0.875rem)] sm:shrink-0 sm:pl-0">
          {t.status === 'waiting' ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onSkip(t)}>
              Pular
            </Button>
          ) : null}
          {t.status === 'skipped' ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onRestore(t)} title="Quem não apareceu perdeu a vez: volta para o fim da fila">
              Voltar para o fim
            </Button>
          ) : null}
          {t.status !== 'in_service' && t.status !== 'called' ? (
            <Button size="sm" variant="ghost" className="!text-danger" disabled={busy} onClick={() => onCancel(t)}>
              Cancelar
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => onCopyLink(t)}>
            Copiar link
          </Button>
        </div>
      ) : null}
    </li>
  );
}
