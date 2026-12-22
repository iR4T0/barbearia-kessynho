import { useState, type FormEvent } from 'react';
import { issueTicketOnline } from '../lib/api';
import { friendlyMessage } from '../lib/errors';
import { isValidPhone, maskPhone } from '../lib/format';
import { navigate } from '../lib/router';
import { clearRequestId, getRequestId, saveTicketToken } from '../lib/storage';
import { Button } from './Button';
import { ServicePicker } from './ServicePicker';
import type { Service } from '../lib/types';
import { ErrorBox, Field, inputClass } from './ui';

interface Props {
  slug: string;
  hasActiveTicket: boolean;
  onCancel: () => void;
  /** Dentro de um diálogo: sem moldura nem título próprios. */
  bare?: boolean;
  services?: Service[];
}

export function TakeTicketForm({ slug, hasActiveTicket, onCancel, bare = false, services = [] }: Props) {
  const [service, setService] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;

    const cleanName = name.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) return setError('Digite seu nome (pelo menos 2 letras).');
    if (!isValidPhone(phone)) return setError('Telefone inválido. Use DDD + número, por exemplo (28) 99999-0000.');

    setBusy(true);
    setError(null);
    try {
      // O requestId é estável entre tentativas: duplo clique / retry nunca gera 2 senhas.
      const view = await issueTicketOnline(slug, cleanName, phone, getRequestId(slug), service);
      saveTicketToken(slug, view.token);
      clearRequestId(slug);
      navigate(`/senha/${view.token}`);
    } catch (err) {
      setError(friendlyMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={bare ? 'space-y-4' : 'space-y-4 rounded-2xl border border-white/10 bg-graphite-800 p-5'} aria-label="Retirar senha">
      {bare ? null : <h2 className="font-display text-xl text-cream">Pegar minha senha</h2>}

      {hasActiveTicket ? (
        <p className="text-sm text-cream/75" data-testid="other-person-hint">
          Para o filho, um amigo... Cada pessoa tem a sua senha e a sua vez. Você acompanha todas por este celular.
        </p>
      ) : null}

      <Field label={hasActiveTicket ? 'Nome de quem vai cortar' : 'Seu nome'} htmlFor="ticket-name">
        <input
          id="ticket-name"
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="given-name"
          autoCapitalize="words"
          maxLength={60}
          placeholder={hasActiveTicket ? 'Ex.: Pedro (meu filho)' : 'Como o barbeiro te chama?'}
          required
        />
      </Field>

      <Field label="Telefone (opcional)" htmlFor="ticket-phone" hint="Só o barbeiro vê. Não precisa para acompanhar a fila.">
        <input
          id="ticket-phone"
          className={inputClass}
          value={phone}
          onChange={(e) => setPhone(maskPhone(e.target.value))}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="(28) 99999-0000"
        />
      </Field>

      <ServicePicker services={services} value={service} onChange={setService} />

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
