import { useEffect, useState, type FormEvent } from 'react';
import { friendlyMessage } from '../../lib/errors';
import { formatTicketNumber, isValidPhone, maskPhone, whatsappLink } from '../../lib/format';
import type { AdminTicket, Service } from '../../lib/types';
import { ServicePicker } from '../ServicePicker';
import { Button } from '../Button';
import { Modal } from '../Modal';
import { ErrorBox, Field, inputClass } from '../ui';

// --- Cliente presencial ---------------------------------------------------

interface WalkinProps {
  open: boolean;
  shopName: string;
  onClose: () => void;
  onSubmit: (name: string, phone: string, serviceId: string | null) => Promise<AdminTicket>;
  services?: Service[];
}

export function WalkinDialog({ open, shopName, onClose, onSubmit, services = [] }: WalkinProps) {
  const [service, setService] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<AdminTicket | null>(null);
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);

  useEffect(() => {
    if (open) {
      setCopied(null);
      setName('');
      setPhone('');
      setService(null);
      setError(null);
      setCreated(null);
      setBusy(false);
    }
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!isValidPhone(phone)) return setError('Telefone inválido. Use DDD + número.');
    setBusy(true);
    setError(null);
    try {
      setCreated(await onSubmit(name, phone, service));
    } catch (err) {
      setError(friendlyMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const link = created ? `${window.location.origin}/senha/${created.token}` : '';

  return (
    <Modal open={open} title={created ? 'Senha emitida' : 'Cliente presencial'} onClose={onClose}>
      {created ? (
        <div className="space-y-4 text-center">
          <p className="ticket-number text-8xl" data-testid="walkin-number">
            {formatTicketNumber(created.number)}
          </p>
          <p className="text-cream/80">
            {created.name}
            {created.service ? ` · ${created.service}` : ''}
          </p>
          <div className="flex flex-col gap-2">
            {created.phone ? (
              <a
                href={whatsappLink(created.phone, `${created.name === 'Cliente presencial' ? 'Olá!' : `Olá, ${created.name}!`} Acompanhe sua senha ${formatTicketNumber(created.number)} na ${shopName}: ${link}`)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 items-center justify-center rounded-xl bg-ok/90 px-5 font-display font-semibold text-white"
              >
                Enviar link no WhatsApp
              </a>
            ) : null}
            <Button
              variant="dark"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(link)
                  .then(() => setCopied('ok'))
                  .catch(() => setCopied('fail'));
              }}
            >
              {copied === 'ok' ? 'Link copiado!' : copied === 'fail' ? 'Não deu para copiar' : 'Copiar link de acompanhamento'}
            </Button>
            <Button onClick={onClose}>Fechar</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Nome (opcional)" htmlFor="walkin-name" hint='Se ficar em branco, aparece como "Cliente presencial".'>
            <input id="walkin-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoCapitalize="words" />
          </Field>
          <Field label="Telefone (opcional)" htmlFor="walkin-phone" hint="Permite enviar o link de acompanhamento pelo WhatsApp.">
            <input id="walkin-phone" className={inputClass} value={phone} onChange={(e) => setPhone(maskPhone(e.target.value))} type="tel" inputMode="tel" placeholder="(28) 99999-0000" />
          </Field>
          <ServicePicker services={services} value={service} onChange={setService} />
          {error ? <ErrorBox message={error} /> : null}
          <Button type="submit" size="lg" full loading={busy}>
            Emitir senha
          </Button>
        </form>
      )}
    </Modal>
  );
}

// --- Cancelar senha ---------------------------------------------------------

interface CancelProps {
  ticket: AdminTicket | null;
  onClose: () => void;
  onConfirm: (t: AdminTicket, reason: string) => Promise<void>;
}

export function CancelDialog({ ticket, onClose, onConfirm }: CancelProps) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setReason('');
    setBusy(false);
  }, [ticket?.id]);

  return (
    <Modal open={ticket !== null} title="Cancelar senha" onClose={onClose}>
      {ticket ? (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await onConfirm(ticket, reason);
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="text-cream/85">
            Cancelar a senha <strong className="text-gold-300">{formatTicketNumber(ticket.number)}</strong> ({ticket.name})? O cliente verá o cancelamento na tela dele.
          </p>
          <Field label="Motivo (opcional)" htmlFor="cancel-reason">
            <input id="cancel-reason" className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Ex.: cliente desistiu" />
          </Field>
          <div className="flex gap-3">
            <Button type="submit" variant="danger" size="lg" full loading={busy}>
              Cancelar senha
            </Button>
            <Button type="button" variant="ghost" size="lg" onClick={onClose} disabled={busy}>
              Voltar
            </Button>
          </div>
        </form>
      ) : null}
    </Modal>
  );
}

// --- Encerrar expediente ----------------------------------------------------

interface CloseProps {
  open: boolean;
  waiting: number;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function CloseQueueDialog({ open, waiting, onClose, onConfirm }: CloseProps) {
  const [busy, setBusy] = useState(false);
  useEffect(() => setBusy(false), [open]);

  return (
    <Modal open={open} title="Encerrar expediente" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-cream/85">
          Isso impede novas senhas
          {waiting > 0 ? (
            <>
              {' '}
              e <strong className="text-danger">cancela as {waiting} senha(s) que ainda aguardam</strong>
            </>
          ) : null}
          . Você poderá reabrir a fila hoje, se precisar.
        </p>
        <div className="flex gap-3">
          <Button
            variant="danger"
            size="lg"
            full
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
              }
            }}
          >
            Encerrar agora
          </Button>
          <Button variant="ghost" size="lg" onClick={onClose} disabled={busy}>
            Voltar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// --- Pausa (almoço etc.) ------------------------------------------------------

const REASONS = [
  { key: 'almoço', label: 'Almoço' },
  { key: 'café', label: 'Café' },
  { key: '', label: 'Outro motivo' },
];

export function PauseDialog({
  open,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: string, back: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('almoço');
  const [back, setBack] = useState('');
  useEffect(() => {
    if (!open) return;
    setReason('almoço');
    // Sugere a volta em 1 hora, arredondada para a meia hora seguinte.
    const d = new Date(Date.now() + 60 * 60000);
    d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
    setBack(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  }, [open]);
  return (
    <Modal open={open} title="Pausar a fila" onClose={() => !busy && onClose()}>
      <div className="space-y-4">
        <p className="text-sm text-cream/70">Ninguém pega senha nova enquanto estiver pausado. Quem já tem senha continua na fila.</p>
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-cream">Motivo</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup">
            {REASONS.map((r) => (
              <button
                key={r.label}
                type="button"
                role="radio"
                aria-checked={reason === r.key}
                onClick={() => setReason(r.key)}
                className={`min-h-11 rounded-xl border px-4 text-[15px] font-semibold ${
                  reason === r.key ? 'border-gold-500 bg-gold-500 text-white' : 'border-white/15 bg-white/5 text-cream hover:bg-white/10'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label="Volto às" htmlFor="pause-back" hint="Aparece para os clientes na página, na senha e na TV.">
          <input id="pause-back" type="time" className={`${inputClass} !w-40`} value={back} onChange={(e) => setBack(e.target.value)} />
        </Field>
        <div className="flex flex-col gap-2">
          <Button size="lg" full loading={busy} onClick={() => void onConfirm(reason, back)}>
            Pausar fila
          </Button>
          <Button variant="ghost" full disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </div>
    </Modal>
  );
}
