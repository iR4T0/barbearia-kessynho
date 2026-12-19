import { useEffect, useState, type ReactNode } from 'react';
import { BarberPole } from '../components/BarberPole';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { TakeTicketForm } from '../components/TakeTicketForm';
import { ErrorBox, LiveDot } from '../components/ui';
import { useLiveData } from '../hooks/useLiveData';
import { getPublicQueue, getTicketByToken } from '../lib/api';
import { formatQueueDate, formatTicketNumber, formatWait, pluralize, weekdaysText } from '../lib/format';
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
      return 'Pegue sua senha pelo celular e acompanhe a fila de onde estiver. Venha quando estiver chegando a sua vez.';
    case 'paused':
      return 'O barbeiro fez uma pausa. Quem já tem senha continua com o lugar garantido.';
    case 'not_started':
      return 'Assim que o barbeiro abrir a fila, a retirada de senhas libera aqui.';
    case 'ended':
      return 'A fila de hoje já foi encerrada. Até a próxima!';
    case 'closed_day':
      return `Hoje não há retirada de senhas. O atendimento por senha acontece ${weekdaysText(data.operating_weekdays)}.`;
  }
}

export function HomePage({ slug }: { slug: string }) {
  const [shopId, setShopId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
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
      <Narrow>
        <p className="py-16 text-center text-cream/60">Carregando…</p>
      </Narrow>
    );
  }
  if (error && !data) {
    return (
      <Narrow>
        <ErrorBox message={error.message} onRetry={() => void refresh()} />
      </Narrow>
    );
  }
  if (!data || !data.found) {
    return (
      <Narrow>
        <h1 className="font-display text-2xl text-cream">Barbearia não encontrada</h1>
        <p className="mt-2 text-cream/75">Confira se o link está completo.</p>
      </Narrow>
    );
  }

  const state = STATE_LABEL[data.state];
  const queue = data.queue;
  const canTake = data.state === 'open';
  const activeTicket: TicketView | null =
    myTicket && isActiveStatus(myTicket.ticket.status) && myTicket.queue.state !== 'ended' ? myTicket : null;
  const info = data.info;

  return (
    <div className="flex min-h-dvh flex-col">
      {/* ---------------------------------------------------------------- topo */}
      <header className="mx-auto flex w-full max-w-5xl items-center gap-3 px-5 pt-5">
        <img src={data.shop.logo_url ?? '/logo.svg'} alt="" className="size-10 rounded-full object-cover" />
        <span className="font-display text-lg text-cream">{data.shop.name}</span>
        <span className="ml-auto">
          <LiveDot live={live} />
        </span>
      </header>

      {/* ---------------------------------------------------------------- abertura */}
      <section className="mx-auto grid w-full max-w-5xl grid-cols-[1fr_auto] gap-x-4 px-5 pb-12 pt-8 md:grid-cols-[1fr_minmax(0,340px)_auto] md:items-center md:gap-x-10 md:pt-14">
        <div className="min-w-0">
          <p className="inline-flex flex-wrap items-center gap-x-2 rounded-full bg-white/6 px-3 py-1.5 text-sm font-semibold text-cream">
            <span className={`size-2.5 rounded-full ${state.dot}`} aria-hidden="true" />
            <span className="whitespace-nowrap">{state.label}</span>
            {queue ? <span className="whitespace-nowrap font-normal text-cream/60">· {formatQueueDate(queue.date)}</span> : null}
          </p>
          <h1 className="mt-5 font-display text-[2.5rem] leading-[1.02] text-cream md:text-[3.25rem]">
            Pegue a senha e corte sem esperar na porta.
          </h1>
          <p className="mt-4 max-w-md text-[17px] leading-relaxed text-cream/75">{stateHelp(data)}</p>
        </div>

        <BarberPole className="row-span-2 h-[300px] w-auto self-start md:order-last md:row-span-1 md:h-[420px] md:self-center" />

        <div className="col-span-2 mt-8 flex flex-col gap-4 md:col-span-1 md:mt-0">
          <div className="ticket-paper">
            <div className="grid grid-cols-2 px-5 pb-5 pt-5 text-center">
              <div>
                <p className="text-sm font-semibold text-[#5b6476]">Senha atual</p>
                <p className="ticket-number mt-1 text-6xl" aria-label={`Senha atual ${formatTicketNumber(queue?.current_number)}`}>
                  {formatTicketNumber(queue?.current_number)}
                </p>
              </div>
              <div className="border-l border-[#141a26]/10">
                <p className="text-sm font-semibold text-[#5b6476]">Aguardando</p>
                <p className="ticket-number mt-1 text-6xl">{queue?.waiting_count ?? 0}</p>
              </div>
            </div>
            <div className="ticket-perf px-5 pb-5 pt-4 text-center text-[15px] text-[#3a4252]">
              {data.state === 'open' && queue?.estimated_wait_minutes != null ? (
                <p data-testid="home-wait-estimate">
                  {queue.estimated_wait_minutes === 0 ? (
                    'Sem espera: pegue sua senha e venha.'
                  ) : (
                    <>
                      Se pegar a senha agora, espera estimada: <strong className="text-gold-600">{formatWait(queue.estimated_wait_minutes)}</strong>
                    </>
                  )}
                </p>
              ) : (
                <p>{data.shop.name}</p>
              )}
            </div>
          </div>

          {activeTicket ? (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-graphite-700 p-4">
              <div>
                <p className="text-sm text-cream/80">Você já tem uma senha neste aparelho</p>
                <p className="mt-1 flex items-baseline gap-2">
                  <span className="ticket-number text-4xl">{formatTicketNumber(activeTicket.ticket.number)}</span>
                  <span className="text-xs font-semibold text-gold-300">{STATUS_LABEL[activeTicket.ticket.status]}</span>
                </p>
              </div>
              <Link
                to={`/senha/${activeTicket.token}`}
                className="inline-flex min-h-12 items-center rounded-xl bg-gold-500 px-5 font-semibold text-white hover:bg-gold-600"
              >
                Ver minha senha
              </Link>
            </div>
          ) : null}

          <Button size="lg" full disabled={!canTake} onClick={() => setShowForm(true)}>
            Pegar minha senha
          </Button>
          <Button
            size="lg"
            full
            variant="outline"
            onClick={() => {
              if (activeTicket) navigate(`/senha/${activeTicket.token}`);
              else document.getElementById('fila')?.scrollIntoView({ block: 'start' });
            }}
          >
            Acompanhar fila
          </Button>
        </div>
      </section>

      {/* ---------------------------------------------------------------- como funciona */}
      <section className="bg-paper text-[#141a26]">
        <div className="mx-auto w-full max-w-5xl px-5 py-14">
          <h2 className="font-display text-3xl md:text-4xl">Como funciona</h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-3">
            <Step icon={<TicketIcon />} title="Pegue a senha pelo celular">
              Só o seu nome. Não precisa criar conta nem instalar aplicativo.
            </Step>
            <Step icon={<ClockIcon />} title="Acompanhe de onde estiver">
              A página mostra quantas pessoas estão na sua frente e quanto tempo falta, atualizando sozinha.
            </Step>
            <Step icon={<ChairIcon />} title="Chegou a sua vez, é só sentar">
              Quando estiver perto, a página avisa. Se não puder vir, desista da senha com um toque.
            </Step>
          </ol>
        </div>
      </section>

      {/* ---------------------------------------------------------------- fila ao vivo */}
      <section id="fila" className="scroll-mt-4 bg-graphite-900">
        <div className="mx-auto w-full max-w-5xl px-5 py-14">
          <h2 className="font-display text-3xl text-cream md:text-4xl">Fila ao vivo</h2>
          {queue ? (
            <>
              <dl className="mt-6 grid grid-cols-3 gap-3 text-center md:max-w-xl">
                <Stat label="Em atendimento" value={formatTicketNumber(queue.current_number)} />
                <Stat label="Aguardando" value={String(queue.waiting_count)} />
                <Stat label="Atendidos" value={String(queue.done_count)} />
              </dl>
              <p className="mt-6 text-sm font-semibold text-cream/60">Próximas senhas</p>
              {queue.next_numbers.length > 0 ? (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {queue.next_numbers.map((n) => (
                    <li key={n} className="rounded-lg bg-paper px-3 py-1.5 font-display text-xl text-[#141a26]">
                      {formatTicketNumber(n)}
                    </li>
                  ))}
                  {queue.waiting_count > queue.next_numbers.length ? (
                    <li className="self-center text-sm text-cream/60">
                      +{queue.waiting_count - queue.next_numbers.length}{' '}
                      {pluralize(queue.waiting_count - queue.next_numbers.length, 'senha', 'senhas')}
                    </li>
                  ) : null}
                </ul>
              ) : (
                <p className="mt-2 text-cream/70">Ninguém aguardando agora.</p>
              )}
            </>
          ) : (
            <p className="mt-4 text-[17px] text-cream/75">Ainda não há fila aberta hoje. Quando o barbeiro abrir, os números aparecem aqui.</p>
          )}
        </div>
      </section>

      {/* ---------------------------------------------------------------- informações */}
      <section className="bg-gold-500 text-white">
        <div className="mx-auto grid w-full max-w-5xl gap-8 px-5 py-14 md:grid-cols-2">
          <div>
            <h2 className="font-display text-3xl md:text-4xl">Horário de funcionamento</h2>
            {info?.hours_note ? <p className="mt-3 text-[17px] text-white">{info.hours_note}</p> : null}
            <p className="mt-2 text-[17px] text-white/85">Fila por senha pelo celular {weekdaysText(data.operating_weekdays)}.</p>
            {info?.address ? (
              <a
                className="mt-3 inline-block text-[17px] underline underline-offset-4"
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(info.address)}`}
                target="_blank"
                rel="noreferrer"
              >
                {info.address}
              </a>
            ) : null}
          </div>
          {info?.whatsapp || info?.instagram ? (
            <div className="flex flex-col gap-3 md:items-start md:justify-end">
              {info.whatsapp ? (
                <a
                  href={`https://wa.me/55${info.whatsapp}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-12 items-center gap-3 rounded-xl bg-white px-5 font-semibold text-[#141a26] hover:bg-white/90"
                >
                  <PhoneIcon />
                  WhatsApp {formatPhone(info.whatsapp)}
                </a>
              ) : null}
              {info.instagram ? (
                <a
                  href={`https://instagram.com/${info.instagram}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-12 items-center gap-3 rounded-xl border border-white/60 px-5 font-semibold text-white hover:bg-white/10"
                >
                  <CameraIcon />
                  @{info.instagram}
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {/* ---------------------------------------------------------------- rodapé */}
      <footer className="mx-auto flex w-full max-w-5xl flex-col items-center gap-2 px-5 py-8 text-center text-sm text-cream/50 md:flex-row md:justify-between">
        <p>
          {data.shop.name} · fila por senha
        </p>
        <Link
          to="/admin"
          className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-cream/40 underline-offset-4 hover:text-cream/75 hover:underline focus-visible:outline-2 focus-visible:outline-gold-300"
        >
          Acesso do barbeiro
        </Link>
      </footer>

      <Modal open={showForm && canTake} title="Retirar minha senha" onClose={() => setShowForm(false)}>
        <TakeTicketForm slug={slug} hasActiveTicket={activeTicket !== null} onCancel={() => setShowForm(false)} bare />
      </Modal>
    </div>
  );
}

function formatPhone(digits: string): string {
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return digits;
}

function Narrow({ children }: { children: ReactNode }) {
  return <main className="mx-auto w-full max-w-md px-5 py-16">{children}</main>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-graphite-700 px-2 py-4">
      <dd className="font-display text-4xl text-cream">{value}</dd>
      <dt className="mt-1 text-xs font-medium text-cream/60">{label}</dt>
    </div>
  );
}

function Step({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-4 md:flex-col">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-gold-500 text-white">{icon}</span>
      <div>
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="mt-1 text-[16px] leading-relaxed text-[#3a4252]">{children}</p>
      </div>
    </li>
  );
}

const iconProps = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

function TicketIcon() {
  return (
    <svg {...iconProps}>
      <path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4Z" />
      <path d="M9 10h6M9 14h4" />
    </svg>
  );
}
function ClockIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
function ChairIcon() {
  return (
    <svg {...iconProps}>
      <path d="M7 4h10v7H7zM5 11h14v3H5zM8 14v6M16 14v6M6 20h12" />
    </svg>
  );
}
function PhoneIcon() {
  return (
    <svg {...iconProps} width={20} height={20}>
      <path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2Z" />
    </svg>
  );
}
function CameraIcon() {
  return (
    <svg {...iconProps} width={20} height={20}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
    </svg>
  );
}
