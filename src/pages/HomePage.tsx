import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '../components/Button';
import { QueueBoard } from '../components/QueueBoard';
import { ShopHeader } from '../components/ShopHeader';
import { TakeTicketForm } from '../components/TakeTicketForm';
import { Card, ErrorBox, LiveDot } from '../components/ui';
import { useLiveData } from '../hooks/useLiveData';
import { getPublicQueue, getTicketByToken } from '../lib/api';
import { formatQueueDate, formatTicketNumber, formatWait, weekdaysText } from '../lib/format';
import { isActiveStatus, STATUS_LABEL } from '../lib/queueLogic';
import { Link, navigate } from '../lib/router';
import { clearTicketToken, loadTicketToken } from '../lib/storage';
import type { NotFound, PublicQueue, QueueState, TicketView } from '../lib/types';

const STATE_LABEL: Record<QueueState, { label: string; dot: string }> = {
  open: { label: 'Fila aberta', dot: 'bg-ok' },
  paused: { label: 'Fila pausada', dot: 'bg-warn' },
  not_started: { label: 'Fila ainda não aberta', dot: 'bg-cream/40' },
  ended: { label: 'Expediente encerrado', dot: 'bg-cream/40' },
  closed_day: { label: 'Fechado hoje', dot: 'bg-cream/40' },
};

function stateHelp(data: PublicQueue): string {
  switch (data.state) {
    case 'open':
      return 'Retire sua senha e acompanhe de onde estiver, sem precisar ficar na barbearia.';
    case 'paused':
      return 'O barbeiro fez uma pausa. Voltamos já! Quem já tem senha continua com a posição garantida.';
    case 'not_started':
      return 'Assim que o barbeiro abrir a fila, você poderá retirar sua senha aqui.';
    case 'ended':
      return 'A fila de hoje já foi encerrada. Até a próxima!';
    case 'closed_day':
      return `Hoje não há retirada de senhas. O atendimento por senha acontece ${weekdaysText(data.operating_weekdays)}.`;
  }
}

export function HomePage({ slug }: { slug: string }) {
  const [shopId, setShopId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showBoard, setShowBoard] = useState(false);
  const [myTicket, setMyTicket] = useState<TicketView | null>(null);

  const { data, error, loading, live, refresh } = useLiveData<PublicQueue | NotFound>({
    fetcher: async () => {
      const result = await getPublicQueue(slug);
      if (result.found) setShopId(result.shop.id);
      return result;
    },
    channel: shopId ? `home:${shopId}` : null,
    subs: shopId ? [{ table: 'queue_public_state', filter: `barbershop_id=eq.${shopId}` }] : [],
  });

  // Senha guardada neste aparelho (para reabrir o acompanhamento com um toque)
  const queueVersion = data && data.found ? `${data.queue?.current_number}-${data.queue?.waiting_count}-${data.state}` : '';
  useEffect(() => {
    const token = loadTicketToken(slug);
    if (!token) {
      setMyTicket(null);
      return;
    }
    let cancelled = false;
    getTicketByToken(token)
      .then((view) => {
        if (cancelled) return;
        // Senha que não existe mais ou já terminou (atendida, cancelada, outro dia):
        // libera o aparelho para guardar a próxima.
        if (!view.found || !isActiveStatus(view.ticket.status) || view.queue.state === 'ended') {
          clearTicketToken(slug);
          setMyTicket(null);
        } else {
          setMyTicket(view);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [slug, queueVersion]);

  useEffect(() => {
    if (data && data.found) document.title = data.shop.name;
  }, [data]);

  if (loading) {
    return (
      <Shell>
        <p className="py-16 text-center text-cream/60">Carregando…</p>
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
  if (!data || !data.found) {
    return (
      <Shell>
        <Card className="text-center">
          <h2 className="font-display text-xl font-semibold uppercase text-gold-300">Barbearia não encontrada</h2>
          <p className="mt-2 text-sm text-cream/75">Confira se o link está completo.</p>
        </Card>
      </Shell>
    );
  }

  const state = STATE_LABEL[data.state];
  const queue = data.queue;
  const canTake = data.state === 'open';
  const activeTicket: TicketView | null =
    myTicket && isActiveStatus(myTicket.ticket.status) && myTicket.queue.state !== 'ended' ? myTicket : null;

  return (
    <Shell>
      <ShopHeader shop={data.shop} subtitle={queue ? formatQueueDate(queue.date) : undefined} />

      <Card>
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-cream">
            <span className={`size-2.5 rounded-full ${state.dot}`} aria-hidden="true" />
            {state.label}
          </span>
          <LiveDot live={live} />
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 text-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-cream/55">Senha atual</p>
            <p className="ticket-number mt-1 text-6xl" aria-label={`Senha atual ${formatTicketNumber(queue?.current_number)}`}>
              {formatTicketNumber(queue?.current_number)}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-cream/55">Aguardando</p>
            <p className="mt-1 font-display text-6xl font-semibold leading-[0.95] text-cream">{queue?.waiting_count ?? 0}</p>
          </div>
        </div>

        {data.state === 'open' && queue?.estimated_wait_minutes != null ? (
          <p className="mt-5 rounded-xl bg-ink/60 px-3 py-2 text-center text-sm text-cream/85" data-testid="home-wait-estimate">
            {queue.estimated_wait_minutes === 0
              ? 'Sem espera: pegue sua senha e venha.'
              : <>Se pegar a senha agora, espera estimada: <strong className="text-gold-300">{formatWait(queue.estimated_wait_minutes)}</strong></>}
          </p>
        ) : null}

        <p className="mt-5 text-center text-sm text-cream/75">{stateHelp(data)}</p>
      </Card>

      {activeTicket ? (
        <Card className="border-gold-500/40">
          <p className="text-sm text-cream/80">Você já tem uma senha neste aparelho:</p>
          <div className="mt-2 flex items-center justify-between gap-3">
            <div>
              <p className="ticket-number text-5xl">{formatTicketNumber(activeTicket.ticket.number)}</p>
              <p className="mt-1 text-xs font-semibold tracking-wider text-gold-300">{STATUS_LABEL[activeTicket.ticket.status]}</p>
            </div>
            <Link
              to={`/senha/${activeTicket.token}`}
              className="inline-flex min-h-12 items-center rounded-xl bg-gold-500 px-5 font-display font-semibold uppercase tracking-wider text-ink"
            >
              Ver minha senha
            </Link>
          </div>
        </Card>
      ) : null}

      {showForm && canTake ? (
        <TakeTicketForm slug={slug} hasActiveTicket={activeTicket !== null} onCancel={() => setShowForm(false)} />
      ) : (
        <div className="flex flex-col gap-3">
          <Button size="lg" full disabled={!canTake} onClick={() => setShowForm(true)}>
            Pegar minha senha
          </Button>
          <Button
            size="lg"
            full
            variant="outline"
            onClick={() => {
              if (activeTicket) navigate(`/senha/${activeTicket.token}`);
              else setShowBoard((v) => !v);
            }}
            aria-expanded={activeTicket ? undefined : showBoard}
          >
            Acompanhar fila
          </Button>
        </div>
      )}

      {showBoard && !activeTicket && !showForm ? (
        queue ? (
          <QueueBoard queue={queue} />
        ) : (
          <Card className="text-center text-sm text-cream/75">Ainda não há fila aberta para acompanhar.</Card>
        )
      ) : null}

      <footer className="mt-auto flex flex-col items-center gap-2 pt-4 text-center text-xs text-cream/40">
        <p>Não precisa criar conta nem instalar aplicativo.</p>
        <Link
          to="/admin"
          className="inline-flex min-h-10 items-center rounded-lg px-3 text-xs text-cream/35 underline-offset-4 hover:text-cream/70 hover:underline focus-visible:outline-2 focus-visible:outline-gold-300"
        >
          Acesso do barbeiro
        </Link>
      </footer>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-4 pb-10">{children}</main>;
}
