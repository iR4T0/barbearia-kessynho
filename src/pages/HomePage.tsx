import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '../components/Button';
import { InstallHint } from '../components/InstallHint';
import { Modal } from '../components/Modal';
import { TakeTicketForm } from '../components/TakeTicketForm';
import { SiteHeader } from '../components/SiteHeader';
import { ErrorBox } from '../components/ui';
import { useLiveData } from '../hooks/useLiveData';
import { NoticeBanner } from '../components/NoticeBanner';
import { getPublicQueue, getTicketByToken } from '../lib/api';
import { DAY_NAMES, fmtDay, fmtTime, nextQueueDay, nowIn, openNow, parseHours, WEEK_ORDER } from '../lib/hours';
import { etaClock, formatPrice, formatTicketNumber, formatWait, pluralize, weekdaysText } from '../lib/format';
import { isActiveStatus, STATUS_LABEL } from '../lib/queueLogic';
import { Link, navigate } from '../lib/router';
import { closeLastDone, loadLastDone, loadTicketTokens, removeTicketToken, saveLastDone } from '../lib/storage';
import { ReviewCard } from '../components/ReviewCard';
import type { NotFound, PublicQueue, QueueState, TicketView } from '../lib/types';

const STATE_LABEL: Record<QueueState, { label: string; dot: string }> = {
  open: { label: 'Fila aberta', dot: 'bg-ok' },
  paused: { label: 'Fila pausada', dot: 'bg-warn' },
  not_started: { label: 'Fila ainda não aberta', dot: 'bg-cream/40' },
  ended: { label: 'Expediente encerrado', dot: 'bg-cream/40' },
  closed_day: { label: 'Sem senha hoje', dot: 'bg-cream/40' },
};

function stateHelp(data: PublicQueue): string {
  switch (data.state) {
    case 'open':
      return 'Pegue sua senha pelo celular e acompanhe a fila de onde estiver. Chegue quando estiver perto da sua vez.';
    case 'paused':
      return 'O barbeiro deu uma pausa rapidinha. Quem já tem senha não perde o lugar.';
    case 'not_started':
      return 'Assim que o barbeiro abrir a fila, as senhas liberam aqui.';
    case 'ended':
      return 'A fila de hoje já fechou. Valeu e até a próxima!';
    case 'closed_day':
      return `Hoje não tem senha. A fila por senha funciona ${weekdaysText(data.operating_weekdays)}.`;
  }
}

export function HomePage({ slug }: { slug: string }) {
  const [shopId, setShopId] = useState<string | null>(null);
  // "Pegar senha nova" (quem perdeu a vez) chega aqui com ?pegar=1 e já abre o formulário.
  const [showForm, setShowForm] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('pegar') === '1';
    } catch {
      return false;
    }
  });
  const [myTickets, setMyTickets] = useState<TicketView[]>([]);
  /** Este celular teve um corte terminado há pouco: mostra "Curtiu o corte?". */
  const [lastDone, setLastDone] = useState(() => loadLastDone(slug) !== null);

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
    const tokens = loadTicketTokens(slug);
    if (tokens.length === 0) {
      setMyTickets([]);
      return;
    }
    let cancelled = false;
    Promise.all(tokens.map((t) => getTicketByToken(t).then((v) => [t, v] as const).catch(() => [t, null] as const)))
      .then((pairs) => {
        if (cancelled) return;
        const active: TicketView[] = [];
        for (const [t, view] of pairs) {
          if (!view) continue; // sem internet agora: tenta de novo depois
          // Senha que não existe mais ou já terminou (atendida, cancelada, outro dia): sai da lista.
          if (view.found && view.ticket.status === 'done') saveLastDone(slug, t);
          if (!view.found || !isActiveStatus(view.ticket.status) || view.queue.state === 'ended') removeTicketToken(slug, t);
          else active.push(view);
        }
        active.sort((x, y) => x.ticket.number - y.ticket.number);
        setMyTickets(active);
        setLastDone(loadLastDone(slug) !== null);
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
  const online = data.online;
  const onlineClosed = data.state === 'open' && online?.closed_reason ? online.closed_reason : null;
  const canTake = data.state === 'open' && !onlineClosed;
  // Quem perdeu a vez (não veio) não conta como senha ativa: pode pegar outra normalmente.
  const activeTickets = myTickets.filter((t) => isActiveStatus(t.ticket.status) && t.ticket.status !== 'skipped' && t.queue.state !== 'ended');
  const activeTicket: TicketView | null = activeTickets[0] ?? null;
  const info = data.info;

  const waiting = queue?.waiting_count ?? 0;
  const note =
    onlineClosed === 'cutoff'
      ? `As senhas pelo celular de hoje foram até as ${online?.until ?? ''}. Quem já tem senha continua na fila. Quer cortar? Fale com o barbeiro aí na barbearia.`
      : onlineClosed === 'limit'
        ? 'As senhas pelo celular de hoje acabaram. Quem já tem senha continua na fila. Quer cortar? Fale com o barbeiro aí na barbearia.'
        : data.state === 'open'
          ? null
          : stateHelp(data);

  const week = parseHours(info?.hours_note);
  const now = nowIn('America/Sao_Paulo');
  const status = week ? openNow(week, now) : null;
  const todayHours = week ? (week[now.day] ?? null) : null;
  const nextDay = nextQueueDay(data.operating_weekdays, now.day);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-6">
      <SiteHeader
        shop={data.shop}
        live={live}
        sub={
          <p className="flex items-center gap-1.5">
            <span className={`size-2 rounded-full ${state.dot}`} aria-hidden="true" />
            <span className="whitespace-nowrap">{state.label}</span>
          </p>
        }
      />

      <NoticeBanner notice={data.notice} className="mt-6" />

      <section className="ticket-paper mt-8 text-center">
        <div className="px-6 pb-6 pt-6">
          <p className="text-sm font-medium text-[#5b6476]">Senha atual</p>
          {queue?.current_number != null ? (
            <p className="ticket-number mt-1 text-[5.5rem]" aria-label={`Senha atual ${formatTicketNumber(queue.current_number)}`}>
              {formatTicketNumber(queue.current_number)}
            </p>
          ) : (
            <p className="mt-3 font-display text-2xl text-[#141a26]" data-testid="no-current-home">
              {data.state === 'open' ? 'Ninguém na cadeira' : 'Sem atendimento agora'}
            </p>
          )}
        </div>
        <div className="ticket-perf px-6 py-4 text-[15px] text-[#3a4252]">
          <p>
            <strong className="text-[#141a26]">{waiting}</strong> {pluralize(waiting, 'pessoa aguardando', 'pessoas aguardando')}
          </p>
          {canTake && online?.remaining != null && online.remaining <= 10 ? (
            <p className="mt-0.5 font-semibold text-gold-600" data-testid="online-remaining">
              {online.remaining === 1 ? 'Resta 1 senha pelo celular hoje.' : `Restam ${online.remaining} senhas pelo celular hoje.`}
            </p>
          ) : null}
          {canTake && queue?.estimated_wait_minutes != null ? (
            <p className="mt-0.5" data-testid="home-wait-estimate">
              {queue.estimated_wait_minutes === 0 ? (
                'Sem espera: pegue sua senha e pode vir.'
              ) : (
                <>
                  Se pegar a senha agora, espera estimada: <strong className="text-gold-600">{formatWait(queue.estimated_wait_minutes)}</strong>
                  <span className="text-[#5b6476]"> · lá pelas {etaClock(queue.estimated_wait_minutes)}</span>
                </>
              )}
            </p>
          ) : null}
        </div>
      </section>

      {data.state === 'closed_day' && !onlineClosed ? (
        <div className="mt-5 rounded-2xl bg-graphite-700 px-5 py-4 text-center" data-testid="closed-day">
          <p className="font-semibold text-cream">Hoje não tem senha pelo celular</p>
          <p className="mt-1 text-[15px] leading-relaxed text-cream/70">
            {todayHours && todayHours !== 'closed'
              ? `A barbearia atende hoje das ${fmtTime(todayHours.open)} às ${fmtTime(todayHours.close)}, por ordem de chegada.`
              : todayHours === 'closed'
                ? 'A barbearia está fechada hoje.'
                : 'Hoje o atendimento é por ordem de chegada.'}
            {nextDay ? ` A próxima fila com senha é ${nextDay === 'amanhã' ? 'amanhã' : `no ${nextDay}`}.` : ''}
          </p>
        </div>
      ) : note ? (
        <p className="mt-5 text-center text-[15px] leading-relaxed text-cream/70">{note}</p>
      ) : null}

      {lastDone && info?.google_review ? (
        <div className="mt-5">
          <ReviewCard
            url={info.google_review}
            onClose={() => {
              closeLastDone(slug);
              setLastDone(false);
            }}
          />
        </div>
      ) : null}

      {activeTickets.length > 0 ? (
        <div className="mt-5 rounded-2xl bg-graphite-700 p-4" data-testid="my-tickets">
          <p className="text-sm text-cream/75">{activeTickets.length > 1 ? 'Suas senhas neste celular' : 'Você já tem uma senha neste celular'}</p>
          <ul className="mt-1 divide-y divide-white/10">
            {activeTickets.map((t) => (
              <li key={t.token} className="flex items-center justify-between gap-3 py-2">
                <p className="flex min-w-0 items-baseline gap-2">
                  <span className="ticket-number text-3xl">{formatTicketNumber(t.ticket.number)}</span>
                  <span className="truncate text-sm text-cream/85">{t.ticket.name}</span>
                  <span className="shrink-0 text-xs font-semibold text-gold-300">{STATUS_LABEL[t.ticket.status]}</span>
                </p>
                <Link
                  to={`/senha/${t.token}`}
                  aria-label={`Ver a senha ${formatTicketNumber(t.ticket.number)}`}
                  className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-xl bg-gold-500 px-4 font-semibold text-white hover:bg-gold-600"
                >
                  Ver
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-6 flex flex-col gap-3">
        <Button size="lg" full disabled={!canTake} onClick={() => setShowForm(true)}>
          {activeTicket ? 'Pegar senha para outra pessoa' : 'Pegar minha senha'}
        </Button>
        {data.state === 'closed_day' && !activeTicket ? null : (
        <Button
          size="lg"
          full
          variant="outline"
          onClick={() => {
            if (activeTicket) navigate(`/senha/${activeTicket.token}`);
            else (document.getElementById('fila') ?? document.querySelector('[data-testid="hours"]'))?.scrollIntoView({ block: 'start' });
          }}
        >
          Acompanhar fila
        </Button>
        )}
      </div>

      <div className="mt-6">
        <InstallHint />
      </div>

      {data.state !== 'closed_day' ? (
      <section id="fila" className="mt-10 scroll-mt-6">
        <h2 className="text-xl font-bold text-cream">Fila ao vivo</h2>
        {queue && queue.next_numbers.length > 0 ? (
          <ul className="mt-3 flex flex-wrap gap-2">
            {queue.next_numbers.map((n) => (
              <li key={n} className="rounded-lg bg-graphite-700 px-3 py-1.5 text-lg font-bold tabular-nums text-cream">
                {formatTicketNumber(n)}
              </li>
            ))}
            {queue.waiting_count > queue.next_numbers.length ? (
              <li className="self-center text-sm text-cream/60">
                e mais {queue.waiting_count - queue.next_numbers.length}
              </li>
            ) : null}
          </ul>
        ) : (
          <p className="mt-2 text-[15px] text-cream/60">{queue ? 'Ninguém aguardando agora.' : 'A fila ainda não foi aberta hoje.'}</p>
        )}
      </section>
      ) : null}

      {data.services && data.services.length > 0 ? (
        <section className="mt-10 border-t border-white/10 pt-8" data-testid="price-list">
          <h2 className="text-xl font-bold text-cream">Preços</h2>
          <ul className="mt-3 divide-y divide-white/8">
            {data.services.map((sv) => (
              <li key={sv.id} className="flex items-baseline justify-between gap-4 py-2.5 text-[15px]">
                <span className="text-cream/85">{sv.name}</span>
                <span className="font-semibold tabular-nums text-cream">{sv.price_cents != null ? formatPrice(sv.price_cents) : 'Consulte'}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mt-10 border-t border-white/10 pt-8" data-testid="hours">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="text-xl font-bold text-cream">Horário</h2>
          {status ? (
            <p className="flex items-center gap-1.5 text-sm font-semibold text-cream/80" data-testid="open-now">
              <span className={`size-2 rounded-full ${status.open ? 'bg-ok' : 'bg-cream/35'}`} aria-hidden="true" />
              {status.text}
            </p>
          ) : null}
        </div>
        {week ? (
          <ul className="mt-4 text-[15px]">
            {WEEK_ORDER.map((d) => {
              const isToday = d === now.day;
              const h = week[d] ?? null;
              const senha = data.operating_weekdays.includes(d);
              return (
                <li
                  key={d}
                  className={`-mx-3 flex items-center gap-3 rounded-xl px-3 py-2.5 ${isToday ? 'bg-white/[0.06]' : ''}`}
                  aria-current={isToday ? 'date' : undefined}
                >
                  <span className={`w-20 ${isToday ? 'font-semibold text-cream' : 'text-cream/70'}`}>{DAY_NAMES[d]}</span>
                  <span className="flex-1">
                    {senha && h !== 'closed' ? (
                      <span className="rounded-full bg-gold-500/15 px-2 py-0.5 text-xs font-semibold text-gold-300">com senha</span>
                    ) : null}
                  </span>
                  <span className={`tabular-nums ${h === 'closed' ? 'text-cream/40' : isToday ? 'font-semibold text-cream' : 'text-cream/85'}`}>{fmtDay(h)}</span>
                </li>
              );
            })}
          </ul>
        ) : info?.hours_note ? (
          <ul className="mt-3 space-y-1 text-[15px] text-cream/80">
            {info.hours_note
              .split('.')
              .map((x) => x.trim())
              .filter(Boolean)
              .map((line) => (
                <li key={line}>{line}</li>
              ))}
          </ul>
        ) : null}
        <p className="mt-3 text-sm leading-relaxed text-cream/55">
          {week ? 'Nos dias "com senha" você pega a senha pelo celular' : `Senha pelo celular ${weekdaysText(data.operating_weekdays)}`}
          {online?.until ? `, até as ${online.until}` : ''}. {week ? 'Nos outros, é por ordem de chegada.' : ''}
        </p>
        {info?.address ? (
          <a
            className="mt-6 flex items-center gap-3 rounded-2xl bg-graphite-700 p-4 hover:bg-graphite-600"
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(info.address)}`}
            target="_blank"
            rel="noreferrer"
            aria-label={`Como chegar: ${info.address}`}
            data-testid="directions"
          >
            <PinIcon />
            <span className="min-w-0 flex-1 text-[15px] leading-snug text-cream/85">{info.address}</span>
            <span className="shrink-0 rounded-full bg-gold-500 px-3 py-1.5 text-sm font-semibold text-white">Como chegar</span>
          </a>
        ) : null}

        {info?.whatsapp || info?.instagram ? (
          <div className="mt-6 grid grid-cols-2 gap-3">
            {info.whatsapp ? (
              <a
                href={`https://wa.me/55${info.whatsapp}`}
                target="_blank"
                rel="noreferrer"
                aria-label={`WhatsApp ${formatPhone(info.whatsapp)}`}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-graphite-700 px-3 font-semibold text-cream hover:bg-graphite-600"
              >
                <PhoneIcon />
                WhatsApp
              </a>
            ) : null}
            {info.instagram ? (
              <a
                href={`https://instagram.com/${info.instagram}`}
                target="_blank"
                rel="noreferrer"
                aria-label={`@${info.instagram}`}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-graphite-700 px-3 font-semibold text-cream hover:bg-graphite-600"
              >
                <CameraIcon />
                Instagram
              </a>
            ) : null}
          </div>
        ) : null}
      </section>

      <footer className="mt-auto flex justify-center pt-10">
        <Link
          to="/admin"
          className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-cream/35 underline-offset-4 hover:text-cream/70 hover:underline focus-visible:outline-2 focus-visible:outline-gold-300"
        >
          Acesso do barbeiro
        </Link>
      </footer>

      <Modal open={showForm && canTake} title={activeTicket ? 'Senha para outra pessoa' : 'Pegar minha senha'} onClose={() => setShowForm(false)}>
        <TakeTicketForm slug={slug} hasActiveTicket={activeTicket !== null} onCancel={() => setShowForm(false)} services={data.services ?? []} bare />
      </Modal>
    </main>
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

const iconProps = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

function PinIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6 shrink-0 text-gold-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg {...iconProps}>
      <path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2Z" />
    </svg>
  );
}
function CameraIcon() {
  return (
    <svg {...iconProps}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
    </svg>
  );
}
