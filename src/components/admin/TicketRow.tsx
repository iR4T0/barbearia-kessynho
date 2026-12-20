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
      className={`rounded-xl border p-3 ${t.status === 'called' || t.status === 'in_service' ? 'border-gold-500/50 bg-gold-500/5' : 'border-white/8 bg-graphite-800'}`}
    >
      <div className="flex items-start gap-3">
        <span className="font-display text-3xl font-semibold leading-none text-gold-300">{formatTicketNumber(t.number)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate text-base font-semibold text-cream">{t.name}</span>
            <StatusBadge status={t.status} />
            {t.service ? <span className="text-sm font-semibold text-cream/80" data-testid={`ticket-service-${t.number}`}>{t.service}</span> : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-cream/60">
            <span>Emitida às {formatTime(t.issued_at)}</span>
            <SourceBadge source={t.source} />
            {t.phone ? (
              <a href={wa ?? undefined} target="_blank" rel="noopener noreferrer" className="font-medium text-gold-300 underline underline-offset-2">
                {formatStoredPhone(t.phone)}
              </a>
            ) : (
              <span>sem telefone</span>
            )}
            {t.status === 'cancelled' && t.cancel_reason ? <span className="text-danger">({t.cancel_reason})</span> : null}
          </div>
        </div>
      </div>

      {live ? (
        <div className="mt-3 flex flex-wrap gap-2">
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
            <Button size="sm" variant="danger" disabled={busy} onClick={() => onCancel(t)}>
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
