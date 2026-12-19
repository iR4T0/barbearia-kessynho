import { useState, type FormEvent } from 'react';
import { issueTicketOnline } from '../lib/api';
import { friendlyMessage } from '../lib/errors';
import { isValidPhone, maskPhone } from '../lib/format';
import { navigate } from '../lib/router';
import { clearRequestId, getRequestId, saveTicketToken } from '../lib/storage';
import { Button } from './Button';
import { ErrorBox, Field, inputClass } from './ui';

interface Props {
  slug: string;
  hasActiveTicket: boolean;
  onCancel: () => void;
}

export function TakeTicketForm({ slug, hasActiveTicket, onCancel }: Props) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;

    const cleanName = name.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) return setError('Informe seu nome (mínimo de 2 letras).');
    if (!isValidPhone(phone)) return setError('Telefone inválido. Use DDD + número, por exemplo (71) 99999-0000.');

    setBusy(true);
    setError(null);
    try {
      // O requestId é estável entre tentativas: duplo clique / retry nunca gera 2 senhas.
      const view = await issueTicketOnline(slug, cleanName, phone, getRequestId(slug));
      saveTicketToken(slug, view.token);
      clearRequestId(slug);
      navigate(`/senha/${view.token}`);
    } catch (err) {
      setError(friendlyMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-gold-500/30 bg-graphite-800 p-5" aria-label="Retirar senha">
      <h2 className="font-display text-xl font-semibold uppercase tracking-wide text-gold-300">Retirar minha senha</h2>

      {hasActiveTicket ? (
        <p className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm text-cream/90">
          Este aparelho já tem uma senha ativa. Só continue se for retirar outra senha, para outra pessoa.
        </p>
      ) : null}

      <Field label="Seu nome" htmlFor="ticket-name">
        <input
          id="ticket-name"
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="given-name"
          autoCapitalize="words"
          maxLength={60}
          placeholder="Como devemos te chamar?"
          required
        />
      </Field>

      <Field label="Telefone (opcional)" htmlFor="ticket-phone" hint="Fica visível apenas para o barbeiro. Não é necessário para acompanhar a fila.">
        <input
          id="ticket-phone"
          className={inputClass}
          value={phone}
          onChange={(e) => setPhone(maskPhone(e.target.value))}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="(71) 99999-0000"
        />
      </Field>

      {error ? <ErrorBox message={error} /> : null}

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="submit" size="lg" full loading={busy}>
          Confirmar senha
        </Button>
        <Button type="button" variant="ghost" size="lg" onClick={onCancel} disabled={busy}>
          Voltar
        </Button>
      </div>
    </form>
  );
}
