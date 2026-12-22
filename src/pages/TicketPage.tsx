import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertBanner } from "../components/AlertBanner";
import { Button } from "../components/Button";
import { Modal } from "../components/Modal";
import { ShopHeader } from "../components/ShopHeader";
import { SiteHeader } from "../components/SiteHeader";
import { NoticeBanner } from "../components/NoticeBanner";
import { useToast } from "../components/Toast";
import { Card, ErrorBox } from "../components/ui";
import { useLiveData } from "../hooks/useLiveData";
import { getPublicQueue, getTicketByToken, withdrawTicket } from "../lib/api";
import { ReviewCard } from "../components/ReviewCard";
import { createAudio, playChime } from "../lib/chime";
import { friendlyMessage } from "../lib/errors";
import { etaClock, formatTicketNumber, formatWait } from "../lib/format";
import {
  aheadText,
  getTrackerAlert,
  isActiveStatus,
  STATUS_LABEL,
} from "../lib/queueLogic";
import { Link } from "../lib/router";
import {
  loadTicketToken,
  removeTicketToken,
  saveLastDone,
  saveTicketToken,
} from "../lib/storage";
import type { NotFound, TicketView } from "../lib/types";

export function TicketPage({ token }: { token: string }) {
  const toast = useToast();
  const [shopId, setShopId] = useState<string | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);

  const { data, error, loading, live, refresh } = useLiveData<
    TicketView | NotFound
  >({
    fetcher: async () => {
      const result = await getTicketByToken(token);
      if (result.found) setShopId(result.shop.id);
      return result;
    },
    channel: shopId ? `ticket:${shopId}` : null,
    // Assina o estado PÚBLICO da fila (sem dados pessoais); a cada mudança, busca de novo a própria senha.
    subs: shopId
      ? [{ table: "queue_public_state", filter: `barbershop_id=eq.${shopId}` }]
      : [],
  });

  const view = data && data.found ? data : null;
  const alert = view ? getTrackerAlert(view) : null;

  // Guarda o link no aparelho (funciona se o cliente abrir o link de outro lugar) e ajusta o título da aba.
  // Não sobrescreve a senha que o aparelho já tem: quem abre um link compartilhado
  // por outra pessoa continua com a própria senha salva.
  useEffect(() => {
    if (!view) return;
    if (
      isActiveStatus(view.ticket.status) &&
      loadTicketToken(view.shop.slug) === null
    ) {
      saveTicketToken(view.shop.slug, token);
    }
    const n = formatTicketNumber(view.ticket.number);
    document.title =
      alert?.level === "called"
        ? `É sua vez! • ${n}`
        : `Senha ${n} • ${view.shop.name}`;
  }, [view, alert?.level, token]);

  // Aviso com som: o toque no botão libera o áudio e mantém a tela acesa (com a tela apagada o navegador para).
  const [soundOn, setSoundOn] = useState(false);
  // "Hora de sair": quantos minutos o cliente leva até a barbearia (guardado neste aparelho, por senha).
  const travelKey = `travel-min:${token}`;
  const [travel, setTravel] = useState<number | null>(() => {
    try {
      const v = Number(window.localStorage.getItem(`travel-min:${token}`));
      return v > 0 ? v : null;
    } catch {
      return null;
    }
  });
  const audioRef = useRef<AudioContext | null>(null);
  const wakeRef = useRef<WakeLockSentinel | null>(null);

  async function keepAwake() {
    try {
      if (
        document.visibilityState === "visible" &&
        "wakeLock" in navigator &&
        !wakeRef.current
      ) {
        wakeRef.current = await navigator.wakeLock.request("screen");
        wakeRef.current.addEventListener(
          "release",
          () => (wakeRef.current = null),
        );
      }
    } catch {
      /* sem suporte: segue sem manter a tela acesa */
    }
  }

  function enableSound() {
    try {
      if (!audioRef.current) audioRef.current = createAudio();
      void audioRef.current?.resume();
      playChime(audioRef.current); // confirma que o som funciona
    } catch {
      /* sem áudio */
    }
    void keepAwake();
    setSoundOn(true);
  }

  useEffect(() => {
    if (!soundOn) return;
    const onVisible = () => {
      void keepAwake();
      void audioRef.current?.resume();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void wakeRef.current?.release().catch(() => undefined);
      wakeRef.current = null;
    };
  }, [soundOn]);

  // Toca e vibra quando vira o próximo e, com mais insistência, quando a senha é chamada.
  const lastLevel = useRef<string | null>(null);
  // "called|<horário>": o "Chamar de novo" do barbeiro muda o horário e toca de novo.
  const levelKey = alert?.level === "called" ? `called|${view?.ticket.called_at ?? ""}` : (alert?.level ?? null);
  useEffect(() => {
    const level = alert?.level ?? null;
    const prev = lastLevel.current;
    lastLevel.current = levelKey;
    if (prev === null || prev === levelKey) return;
    if (level === "called") {
      try {
        navigator.vibrate?.([250, 120, 250, 120, 400]);
      } catch {
        /* sem suporte */
      }
      if (soundOn)
        [0, 1500, 3000].forEach((ms) =>
          window.setTimeout(() => playChime(audioRef.current), ms),
        );
    } else if (level === "next") {
      try {
        navigator.vibrate?.(200);
      } catch {
        /* sem suporte */
      }
      if (soundOn) playChime(audioRef.current);
    }
  }, [levelKey, soundOn]);

  // Avisa uma vez quando a espera chega no tempo de caminho.
  const waitMin = view?.ticket.status === "waiting" ? (view.estimated_wait_minutes ?? null) : null;
  const timeToGo = travel !== null && waitMin !== null && waitMin <= travel;
  const goWarned = useRef(false);
  useEffect(() => {
    if (!timeToGo || goWarned.current) return;
    goWarned.current = true;
    try {
      navigator.vibrate?.([300, 150, 300]);
    } catch {
      /* sem suporte */
    }
    if (soundOn) [0, 1200].forEach((ms) => window.setTimeout(() => playChime(audioRef.current), ms));
  }, [timeToGo, soundOn]);

  // Depois do corte: link para avaliar a barbearia no Google (se o barbeiro colocou nos Ajustes).
  const [reviewUrl, setReviewUrl] = useState<string | null>(null);
  const isDone = view?.ticket.status === "done";
  const shopSlug = view?.shop.slug;
  useEffect(() => {
    if (!isDone || !shopSlug) return;
    saveLastDone(shopSlug, token);
    let alive = true;
    getPublicQueue(shopSlug)
      .then((r) => alive && r.found && setReviewUrl(r.info?.google_review ?? null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [isDone, shopSlug]);

  function pickTravel(min: number | null) {
    setTravel(min);
    goWarned.current = false;
    try {
      if (min) window.localStorage.setItem(travelKey, String(min));
      else window.localStorage.removeItem(travelKey);
    } catch {
      /* sem armazenamento */
    }
    if (min && !soundOn) enableSound(); // o toque já libera o som do aviso
  }

  async function confirmWithdraw() {
    if (withdrawing || !view) return;
    setWithdrawing(true);
    setWithdrawError(null);
    try {
      await withdrawTicket(token);
      removeTicketToken(view.shop.slug, token);
      setWithdrawOpen(false);
      toast.show(
        "Pronto, sua senha foi cancelada. Valeu por avisar!",
        "success",
      );
    } catch (err) {
      setWithdrawError(friendlyMessage(err));
    } finally {
      setWithdrawing(false);
      await refresh();
    }
  }

  async function share() {
    const url = window.location.href;
    const text = `Acompanhe minha senha ${view ? formatTicketNumber(view.ticket.number) : ""} na fila da barbearia`;
    try {
      if (navigator.share) {
        await navigator.share({ title: view?.shop.name, text, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.show("Link copiado!", "success");
    } catch {
      toast.show(
        "Não foi possível copiar. Copie o endereço da barra do navegador.",
        "error",
      );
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
          <h2 className="font-display text-2xl font-semibold text-gold-300">
            Senha não encontrada
          </h2>
          <p className="mt-2 text-sm text-cream/75">
            O link pode estar incompleto ou a senha não existe mais. Peça outro
            ao barbeiro ou retire uma nova senha.
          </p>
          <Link
            to="/"
            className="mt-4 inline-block font-semibold text-gold-300 underline underline-offset-4"
          >
            Ir para o início
          </Link>
        </Card>
      </Shell>
    );
  }

  const { ticket, queue } = view;
  const finished = ticket.status === "done" || ticket.status === "cancelled";
  const waiting = ticket.status === "waiting" && queue.state !== "ended";

  return (
    <Shell>
      <SiteHeader shop={view.shop} live={live} />

      {!finished ? <NoticeBanner notice={view.notice} /> : null}

      <section className="ticket-paper mt-2 text-center">
        <div className="px-6 pb-5 pt-6">
          <p className="text-sm font-medium text-[#5b6476]">Sua senha</p>
          <p
            className={`ticket-number mt-1 text-[clamp(6rem,32vw,9rem)] ${finished ? "opacity-40" : ""}`}
            aria-label={`Sua senha é ${formatTicketNumber(ticket.number)}`}
            data-testid="ticket-number"
          >
            {formatTicketNumber(ticket.number)}
          </p>
          <p className="mt-1 text-[15px] text-[#3a4252]">
            {ticket.name}
            {ticket.service ? <span data-testid="ticket-service"> · {ticket.service}</span> : null}
          </p>
          <p className="mt-3" data-testid="status-line">
            <span className="inline-flex rounded-full bg-[#141a26] px-3 py-1 text-sm font-semibold text-white">
              {STATUS_LABEL[ticket.status]}
            </span>
          </p>
        </div>
        {finished ? null : (
          <div className="ticket-perf px-6 py-4 text-[15px] text-[#3a4252]">
            {waiting && view.people_ahead !== null ? (
              <p
                className="text-lg font-bold text-[#141a26]"
                data-testid="ahead-text"
              >
                {aheadText(view.people_ahead)}
              </p>
            ) : null}
            {waiting && view.people_ahead !== null && view.people_ahead > 0 && view.people_ahead <= 8 ? (
              // A fila desenhada: a cadeira, quem está na frente e você.
              <div className="mt-3 flex items-center justify-center gap-1.5" data-testid="queue-dots" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="size-5 text-[#141a26]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <circle cx="6" cy="18" r="3" /><circle cx="18" cy="18" r="3" /><path d="M8 16L18 3M16 16L6 3" />
                </svg>
                {Array.from({ length: view.people_ahead }, (_, i) => (
                  <span key={i} className="size-2.5 rounded-full bg-[#b9bfcb]" />
                ))}
                <span className="rounded-full bg-gold-500 px-2 py-0.5 text-xs font-bold text-white">Você</span>
              </div>
            ) : null}
            {waiting &&
            view.estimated_wait_minutes != null &&
            view.estimated_wait_minutes > 0 ? (
              <div className="mt-3 grid grid-cols-2 divide-x divide-[#ddd6c8] rounded-xl bg-[#f0ebe1]" data-testid="wait-estimate">
                <div className="px-2 py-2.5">
                  <p className="text-xs font-medium text-[#5b6476]">Espera estimada</p>
                  <p className="text-lg font-bold text-gold-600">{formatWait(view.estimated_wait_minutes)}</p>
                </div>
                <div className="px-2 py-2.5">
                  <p className="text-xs font-medium text-[#5b6476]">Sua vez lá pelas</p>
                  <p className="text-lg font-bold text-[#141a26]" data-testid="wait-clock">{etaClock(view.estimated_wait_minutes)}</p>
                </div>
              </div>
            ) : null}
            {queue.current_number == null && waiting ? (
              <p className="mt-2 text-sm text-[#5b6476]">Ninguém na cadeira agora.</p>
            ) : queue.current_number !== ticket.number ? (
              <p className={waiting ? "mt-2 text-sm text-[#5b6476]" : ""}>
                Agora atendendo:{" "}
                <strong className="text-[#141a26]">
                  {formatTicketNumber(queue.current_number)}
                </strong>
              </p>
            ) : ticket.status === "called" ? (
              <p>Pode vir, a cadeira é sua.</p>
            ) : (
              <p>Você está na cadeira agora.</p>
            )}
          </div>
        )}
      </section>

      {/* Com o tempo de caminho escolhido, o "Falta pouco" genérico dá lugar ao "Hora de sair". */}
      {alert.level === "soon" && travel !== null ? null : <AlertBanner alert={alert} />}

      {waiting && waitMin !== null ? (
        timeToGo ? (
          <div className="rounded-2xl bg-gold-500 px-5 py-4 text-center text-white" data-testid="time-to-go" role="alert">
            <p className="font-display text-2xl">Hora de sair!</p>
            <p className="mt-1 text-[15px] text-white/90">
              {waitMin === 0 ? "Você é o próximo." : `Sua vez deve chegar em ${formatWait(waitMin)}.`} Você disse que leva {travel} min até aqui.
            </p>
            <button type="button" className="mt-2 text-sm font-semibold underline underline-offset-4" onClick={() => pickTravel(null)}>
              Mudar o tempo
            </button>
          </div>
        ) : (
          <section className="rounded-2xl bg-graphite-700 px-5 py-4" data-testid="travel">
            <p className="font-semibold text-cream">Quanto tempo você leva até a barbearia?</p>
            <p className="mt-0.5 text-sm text-cream/60">
              {travel
                ? `A gente avisa quando for hora de sair (faltando uns ${travel} min). Deixe esta página aberta.`
                : "Escolha e a gente avisa a hora de sair de casa."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {[5, 10, 15, 20, 30].map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={travel === m}
                  onClick={() => pickTravel(travel === m ? null : m)}
                  className={`min-h-11 rounded-full px-4 text-[15px] font-semibold ${travel === m ? "bg-gold-500 text-white" : "bg-white/[0.07] text-cream/85 hover:bg-white/10"}`}
                >
                  {m} min
                </button>
              ))}
            </div>
          </section>
        )
      ) : null}

      {ticket.status === "done" && reviewUrl ? <ReviewCard url={reviewUrl} /> : null}

      {queue.state === "paused" && !finished ? (
        <p className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-center text-sm text-amber-100">
          O barbeiro deu uma pausa. Seu lugar na fila está garantido.
        </p>
      ) : null}

      <div className="flex flex-col gap-3">
        {waiting ? (
          soundOn && travel !== null ? null : soundOn ? (
            <p
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-ok/10 px-4 text-center text-[15px] text-green-100"
              data-testid="sound-on"
            >
              Aviso ligado. Deixe esta página aberta que o celular toca quando
              chegar a sua vez.
            </p>
          ) : (
            <Button size="lg" full onClick={enableSound}>
              Me avisar com som
            </Button>
          )
        ) : null}
        {!finished ? (
          <Button variant="outline" size="md" full onClick={() => void share()}>
            Compartilhar link da senha
          </Button>
        ) : null}
        <Link
          to={`/b/${view.shop.slug}`}
          className="inline-flex min-h-11 items-center justify-center text-center text-[15px] font-semibold text-cream/80 underline underline-offset-4"
        >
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

      <Modal
        open={withdrawOpen}
        title="Desistir da senha?"
        onClose={() => !withdrawing && setWithdrawOpen(false)}
      >
        <div className="space-y-4">
          <p className="text-cream/85">
            A senha{" "}
            <strong className="text-cream">
              {formatTicketNumber(ticket.number)}
            </strong>{" "}
            será cancelada e a vez passa para o próximo. Se mudar de ideia, será
            preciso pegar uma nova senha no fim da fila.
          </p>
          {withdrawError ? <ErrorBox message={withdrawError} /> : null}
          <div className="flex flex-col gap-2">
            <Button
              variant="danger"
              size="lg"
              full
              loading={withdrawing}
              onClick={() => void confirmWithdraw()}
            >
              Sim, desistir
            </Button>
            <Button
              variant="ghost"
              size="lg"
              full
              disabled={withdrawing}
              onClick={() => setWithdrawOpen(false)}
            >
              Continuar na fila
            </Button>
          </div>
        </div>
      </Modal>

      <p className="mt-auto pt-4 text-center text-xs text-cream/40">
        Esta página atualiza sozinha. Guarde o link para voltar à sua senha.
      </p>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-5 pb-8">
      {children}
    </main>
  );
}
