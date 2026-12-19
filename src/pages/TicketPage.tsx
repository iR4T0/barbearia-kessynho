import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertBanner } from '../components/AlertBanner';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { ShopHeader } from '../components/ShopHeader';
import { useToast } from '../components/Toast';
import { Card, ErrorBox, LiveDot, StatusBadge } from '../components/ui';
import { useLiveData } from '../hooks/useLiveData';
import { getTicketByToken, withdrawTicket } from '../lib/api';
import { friendlyMessage } from '../lib/errors';
import { formatTicketNumber, formatWait } from '../lib/format';
import { aheadText, getTrackerAlert, isActiveStatus, STATUS_LABEL } from '../lib/queueLogic';
import { Link } from '../lib/router';
import { clearTicketToken, loadTicketToken, saveTicketToken } from '../lib/storage';
import type { NotFound, TicketView } from '../lib/types';

export function TicketPage({ token }: { token: string }) {
  const toast = useToast();
  const [shopId, setShopId] = useState<string | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);

  const { data, error, loading, live, refresh } = useLiveData<TicketView | NotFound>({
    fetcher: async () => {
      const result = await getTicketByToken(token);
      if (result.found) setShopId(result.shop.id);
      return result;
    },
    channel: shopId ? `ticket:${shopId}` : null,
    // Assina o estado PÚBLICO da fila (sem dados pessoais); a cada mudança, busca de novo a própria senha.
    subs: shopId ? [{ table: 'queue_public_state', filter: `barbershop_id=eq.${shopId}` }] : [],
  });

  const view = data && data.found ? data : null;
  const alert = view ? getTrackerAlert(view) : null;

  // Guarda o link no aparelho (funciona se o cliente abrir o link de outro lugar) e ajusta o título da aba.
  // Não sobrescreve a senha que o aparelho já tem: quem abre um link compartilhado
  // por outra pessoa continua com a própria senha salva.
  useEffect(() => {
    if (!view) return;
    if (isActiveStatus(view.ticket.status) && loadTicketToken(view.shop.slug) === null) {
      saveTicketToken(view.shop.slug, token);
    }
    const n = formatTicketNumber(view.ticket.number);
    document.title = alert?.level === 'called' ? `É sua vez! • ${n}` : `Senha ${n} • ${view.shop.name}`;
  }, [view, alert?.level, token]);

  // Vibra uma vez quando a senha é chamada (quando o aparelho permite)
  const lastLevel = useRef<string | null>(null);
  useEffect(() => {
    const level = alert?.level ?? null;
    if (level === 'called' && lastLevel.current !== null && lastLevel.current !== 'called') {
      try {
        navigator.vibrate?.([250, 120, 250, 120, 400]);
      } catch {
        /* sem suporte */
      }
    }
    lastLevel.current = level;
  }, [alert?.level]);

  async function confirmWithdraw() {
    if (withdrawing || !view) return;
    setWithdrawing(true);
    setWithdrawError(null);
    try {
      await withdrawTicket(token);
      if (loadTicketToken(view.shop.slug) === token) clearTicketToken(view.shop.slug);
      setWithdrawOpen(false);
      toast.show('Pronto, sua senha foi cancelada. Obrigado por avisar!', 'success');
    } catch (err) {
      setWithdrawError(friendlyMessage(err));
    } finally {
      setWithdrawing(false);
      await refresh();
    }
  }

  async function share() {
    const url = window.location.href;
    const text = `Acompanhe minha senha ${view ? formatTicketNumber(view.ticket.number) : ''} na fila da barbearia`;
    try {
      if (navigator.share) {
        await navigator.share({ title: view?.shop.name, text, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.show('Link copiado!', 'success');
    } catch {
      toast.show('Não foi possível copiar. Copie o endereço da barra do navegador.', 'error');
    }
  }

  if (loading) {
    return (
      <Shell>
        <p className="py-24 text-center text-cream/60">Carregando sua senha…</p>
      </Shell>
    );
  }
  if (error && !data) {
    return (
      <Shell>
        <ErrorBox message={error.message} onRetry={() => void refresh()} />
      </Shell>
    );
  }
  if (!view || !alert) {
    return (
      <Shell>
        <ShopHeader shop={null} />
        <Card className="text-center">
          <h2 className="font-display text-2xl font-semibold uppercase tracking-wide text-gold-300">Senha não encontrada</h2>
          <p className="mt-2 text-sm text-cream/75">
            O link pode estar incompleto ou a senha não existe mais. Peça outro ao barbeiro ou retire uma nova senha.
          </p>
          <Link to="/" className="mt-4 inline-block font-semibold text-gold-300 underline underline-offset-4">
            Ir para o início
          </Link>
        </Card>
      </Shell>
    );
  }

  const { ticket, queue } = view;
  const finished = ticket.status === 'done' || ticket.status === 'cancelled';
  const called = ticket.status === 'called';

  return (
    <Shell>
      <ShopHeader shop={view.shop} />

      <Card className="text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cream/60">Sua senha</p>
        <p
          className={`ticket-number mt-2 text-[clamp(7rem,38vw,11rem)] ${finished ? 'opacity-50' : ''}`}
          aria-label={`Sua senha é ${formatTicketNumber(ticket.number)}`}
          data-testid="ticket-number"
        >
          {formatTicketNumber(ticket.number)}
        </p>
        <p className="mt-1 text-base text-cream/85">{ticket.name}</p>

        {ticket.status === 'waiting' && view.people_ahead !== null && queue.state !== 'ended' ? (
          <p className="mt-4 text-lg font-semibold text-cream" data-testid="ahead-text">
            {aheadText(view.people_ahead)}
          </p>
        ) : null}

        {ticket.status === 'waiting' && queue.state !== 'ended' && view.estimated_wait_minutes != null && view.estimated_wait_minutes > 0 ? (
          <p className="mt-1 text-sm text-cream/70" data-testid="wait-estimate">
            Espera estimada: <strong className="text-gold-300">{formatWait(view.estimated_wait_minutes)}</strong>
          </p>
        ) : null}

        <p className="mt-4 inline-flex items-center gap-2 text-sm tracking-wider text-cream/70" data-testid="status-line">
          STATUS: <StatusBadge status={ticket.status} />
          <span className="sr-only">{STATUS_LABEL[ticket.status]}</span>
        </p>
      </Card>

      <AlertBanner alert={alert} />

      {queue.state === 'paused' && !finished ? (
        <p className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-center text-sm text-amber-100">
          A fila está pausada. Sua posição continua garantida.
        </p>
      ) : null}

      {!finished ? (
        <Card>
          <dl className="grid grid-cols-2 gap-4 text-center">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-cream/55">Em atendimento</dt>
              <dd className="mt-1 font-display text-4xl font-semibold text-cream">{formatTicketNumber(queue.current_number)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-cream/55">Sua posição</dt>
              <dd className="mt-1 font-display text-4xl font-semibold text-cream">
                {view.position !== null && !called && ticket.status === 'waiting' ? `${view.position}º` : '—'}
              </dd>
            </div>
          </dl>
        </Card>
      ) : null}

      <div className="flex flex-col gap-3">
        {!finished ? (
          <Button variant="dark" size="md" full onClick={() => void share()}>
            Compartilhar / copiar link
          </Button>
        ) : null}
        <Link to={`/b/${view.shop.slug}`} className="text-center text-sm font-semibold text-gold-300 underline underline-offset-4">
          Ver a fila completa
        </Link>
        {view.can_withdraw ? (
          <Button
            variant="ghost"
            size="sm"
            className="mx-auto text-danger"
            onClick={() => {
              setWithdrawError(null);
              setWithdrawOpen(true);
            }}
          >
            Desistir da senha
          </Button>
        ) : null}
      </div>

      <Modal open={withdrawOpen} title="Desistir da senha?" onClose={() => !withdrawing && setWithdrawOpen(false)}>
        <div className="space-y-4">
          <p className="text-cream/85">
            A senha <strong className="text-gold-300">{formatTicketNumber(ticket.number)}</strong> será cancelada e a vez passa para
            o próximo. Isso não pode ser desfeito: se mudar de ideia, será preciso pegar uma nova senha no fim da fila.
          </p>
          {withdrawError ? <ErrorBox message={withdrawError} /> : null}
          <div className="flex flex-col gap-2">
            <Button variant="danger" size="lg" full loading={withdrawing} onClick={() => void confirmWithdraw()}>
              Sim, desistir
            </Button>
            <Button variant="ghost" size="lg" full disabled={withdrawing} onClick={() => setWithdrawOpen(false)}>
              Continuar na fila
            </Button>
          </div>
        </div>
      </Modal>

      <div className="mt-auto flex justify-center pt-2">
        <LiveDot live={live} />
      </div>
      <p className="text-center text-xs text-cream/40">
        Esta página atualiza sozinha. Guarde este link: ele abre a sua senha mesmo se você fechar o navegador.
      </p>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-4 pb-10">{children}</main>;
}
