import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createAudio, playChime } from '../lib/chime';
import { useLiveData } from '../hooks/useLiveData';
import { getPublicQueue, tvMusicAdvance } from '../lib/api';
import { shouldAnnounce, speechText } from '../lib/announce';
import { formatTicketNumber, formatWait, pluralize } from '../lib/format';
import { QrCode } from '../components/QrCode';
import { TvMusic, type TvMusicHandle } from '../components/TvMusic';
import type { NotFound, PublicQueue, QueueState } from '../lib/types';

/**
 * Tela de TV da barbearia (pública, só números: nenhum nome ou telefone).
 * Senha chamada bem grande, as próximas e o QR Code para pegar senha.
 * Ao chamar alguém: a tela inteira mostra o número por alguns segundos, toca um
 * aviso e fala "Senha N". O navegador só libera som depois de um toque ou de uma
 * tecla do controle, então qualquer tecla/toque ativa som e tela cheia.
 */

const STATE_TEXT: Record<Exclude<QueueState, 'open'>, string> = {
  paused: 'Pausa rápida. Já voltamos.',
  not_started: 'A fila de hoje ainda não abriu.',
  ended: 'Expediente encerrado. Até a próxima.',
  closed_day: 'Hoje não tem fila por senha.',
};

const CALL_MS = 7000;

interface WakeLockLike {
  release: () => Promise<void>;
}

export function TvPage({ slug, clientPath }: { slug: string; clientPath: string }) {
  const [shopId, setShopId] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [calling, setCalling] = useState<number | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [idle, setIdle] = useState(false);
  const audioRef = useRef<AudioContext | null>(null);
  const wakeRef = useRef<WakeLockLike | null>(null);
  const prevNumber = useRef<number | null | undefined>(undefined);
  const musicRef = useRef<TvMusicHandle>(null);

  const { data, live, refresh } = useLiveData<PublicQueue | NotFound>({
    fetcher: async () => {
      const result = await getPublicQueue(slug);
      if (result.found) setShopId(result.shop.id);
      return result;
    },
    channel: shopId ? `tv:${shopId}` : null,
    subs: shopId ? [{ table: 'queue_public_state', filter: `barbershop_id=eq.${shopId}` }] : [],
    pollMs: 8000,
  });

  // Relógio
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (data && data.found) document.title = `TV • ${data.shop.name}`;
  }, [data]);

  // Esconde o cursor do mouse quando parado (TV Box com mouse, notebook no HDMI).
  useEffect(() => {
    let t = window.setTimeout(() => setIdle(true), 3000);
    const onMove = () => {
      setIdle(false);
      window.clearTimeout(t);
      t = window.setTimeout(() => setIdle(true), 3000);
    };
    window.addEventListener('mousemove', onMove);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('mousemove', onMove);
    };
  }, []);

  // Qualquer tecla do controle (OK, setas) ou toque libera o som e a tela cheia.
  useEffect(() => {
    if (soundOn) return;
    const go = () => enableSound();
    window.addEventListener('keydown', go);
    window.addEventListener('pointerdown', go);
    return () => {
      window.removeEventListener('keydown', go);
      window.removeEventListener('pointerdown', go);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soundOn]);

  // Mantém a tela ligada (quando o aparelho permite) e pede de novo ao voltar para a aba.
  useEffect(() => {
    if (!soundOn) return;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLockLike> } };
    const request = () => {
      if (document.hidden || !nav.wakeLock) return;
      nav.wakeLock
        .request('screen')
        .then((w) => (wakeRef.current = w))
        .catch(() => undefined);
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      document.removeEventListener('visibilitychange', request);
      void wakeRef.current?.release().catch(() => undefined);
      wakeRef.current = null;
    };
  }, [soundOn]);

  const current = data && data.found ? (data.queue?.current_number ?? null) : undefined;
  const calledAt = data && data.found ? (data.queue?.current_called_at ?? null) : null;
  const prevCalledAt = useRef<string | null | undefined>(undefined);

  // "Chamar de novo": mesma senha, horário de chamada novo.
  useEffect(() => {
    const prev = prevCalledAt.current;
    prevCalledAt.current = calledAt;
    if (prev === undefined || prev === null || calledAt === null || prev === calledAt) return;
    if (current == null || prevNumber.current !== current) return; // número novo: o efeito de baixo cuida
    setCalling(current);
    musicRef.current?.duck();
    if (soundOn) {
      playChime(audioRef.current);
      window.setTimeout(() => speak(speechText(current)), 900);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calledAt]);

  // Chamada nova: número na tela inteira + som + voz
  useEffect(() => {
    if (current === undefined) return; // ainda carregando
    const prev = prevNumber.current;
    prevNumber.current = current;
    if (!shouldAnnounce(prev, current) || current === null) return;

    setCalling(current);
    musicRef.current?.duck();
    if (soundOn) {
      playChime(audioRef.current);
      window.setTimeout(() => speak(speechText(current)), 900);
    }
  }, [current, soundOn]);

  // A tela cheia da chamada some sozinha (timer próprio: não depende da fila mudar).
  useEffect(() => {
    if (calling === null) return;
    const t = window.setTimeout(() => {
      setCalling(null);
      musicRef.current?.resume();
    }, CALL_MS);
    return () => window.clearTimeout(t);
  }, [calling]);

  const enabledRef = useRef(false);
  function enableSound() {
    if (enabledRef.current) return;
    enabledRef.current = true;
    try {
      if (!audioRef.current) audioRef.current = createAudio();
      void audioRef.current?.resume();
      playChime(audioRef.current); // confirma que o som funciona
    } catch {
      /* sem áudio: segue só com o visual */
    }
    try {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    } catch {
      /* navegador sem tela cheia */
    }
    musicRef.current?.start();
    setSoundOn(true);
  }

  /** Música acabou: pede a próxima. Se o banco recusar (tocou menos de 15 s), tenta de novo em seguida. */
  function musicEnded(version: number) {
    tvMusicAdvance(slug, version)
      .then((m) => {
        if (m.version === version) {
          window.setTimeout(() => void tvMusicAdvance(slug, version).then(() => refresh(), () => undefined), 16000);
        } else {
          void refresh();
        }
      })
      .catch(() => undefined);
  }

  if (!data) {
    return <Screen><p className="m-auto text-[4vh] text-cream/60">Carregando…</p></Screen>;
  }
  if (!data.found) {
    return <Screen><p className="m-auto text-[4vh] text-cream/70">Barbearia não encontrada. Confira o endereço.</p></Screen>;
  }

  const q = data.queue;
  const musicState = data.tv?.music ?? null;
  const music = (musicState && musicState.queue.length > 0) || data.tv?.youtube ? true : false;
  // Menos linhas de "Próximas" quando a música e o recado ocupam espaço.
  const maxNext = music ? (data.notice?.text ? 2 : 3) : 4;
  const next = (q?.next_numbers ?? []).slice(0, maxNext);
  const more = q ? Math.max(q.waiting_count - next.length, 0) : 0;
  const clientUrl = `${window.location.origin}${clientPath}`;
  const clientShort = `${window.location.host}${clientPath === '/' ? '' : clientPath}`;
  const time = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  const showQueue = data.state === 'open' || (data.state === 'paused' && q?.current_number != null);
  const takingOnline = data.state === 'open' && !data.online?.closed_reason;

  return (
    <Screen hideCursor={idle}>
      {/* Topo */}
      <header className="flex items-center justify-between gap-[2vw]">
        <div className="flex items-center gap-[1.2vw]">
          <img src={data.shop.logo_url ?? '/logo.svg'} alt="" className="size-[6.5vh] rounded-full" />
          <h1 className="font-display text-[3.8vh] text-cream">{data.shop.name}</h1>
        </div>
        <div className="flex items-center gap-[1vw]">
          {!live ? <span className="text-[2.2vh] text-cream/50">reconectando…</span> : null}
          <span className="font-display text-[4.6vh] tabular-nums text-cream" data-testid="tv-clock">{time}</span>
        </div>
      </header>

      {music ? (
        // Com música: o vídeo grande na tela e a senha ao lado.
        <div className="mt-[3vh] grid min-h-0 flex-1 grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)] gap-[2.5vw]" data-testid="tv-video-layout">
          <div className="flex min-h-0 items-start justify-center">
            <TvMusic
              ref={musicRef}
              url={data.tv?.youtube}
              music={musicState}
              onEnded={musicEnded}
              unlocked={soundOn}
              big
              className={data.notice?.text ? 'w-[min(100%,112vh)]' : 'w-[min(100%,132vh)]'}
            />
          </div>
          <section className="flex min-h-0 flex-col gap-[2vh]">
            {showQueue ? (
              <>
                <div aria-live="assertive" className="ticket-paper flex flex-col text-center">
                  <div className="flex flex-col items-center justify-center px-[1.5vw] pt-[2vh]">
                    {q?.current_number != null ? (
                      <>
                        <p className="text-[2.8vh] font-semibold text-[#5b6476]">Senha</p>
                        <p className="ticket-number text-[min(19vh,10vw)]" data-testid="tv-current">
                          {formatTicketNumber(q.current_number)}
                        </p>
                      </>
                    ) : (
                      <p className="py-[2vh] font-display text-[4.6vh] leading-tight text-[#141a26]" data-testid="tv-current">
                        Já vamos chamar
                      </p>
                    )}
                  </div>
                  <div className="ticket-perf px-[1.5vw] py-[1.6vh] text-[2.6vh]">
                    {q?.current_number != null ? (
                      <p className="font-semibold text-gold-600">Pode vir para a cadeira</p>
                    ) : q && q.waiting_count > 0 ? (
                      <p className="text-[#3a4252]">
                        <strong className="text-[#141a26]">{q.waiting_count}</strong>{' '}
                        {pluralize(q.waiting_count, 'pessoa aguardando', 'pessoas aguardando')}
                      </p>
                    ) : (
                      <p className="text-[#3a4252]">Fila aberta</p>
                    )}
                  </div>
                </div>
                <div>
                  <h2 className="text-[2.4vh] font-semibold text-cream/60">Próximas</h2>
                  {next.length > 0 ? (
                    <ol className="mt-[0.6vh]">
                      {next.map((n, i) => (
                        <li
                          key={n}
                          className={`flex items-center justify-between border-b border-white/10 py-[0.9vh] font-display tabular-nums ${
                            i === 0 ? 'text-[6vh] text-cream' : 'text-[4.2vh] text-cream/65'
                          }`}
                        >
                          <span className="leading-none">{formatTicketNumber(n)}</span>
                          {i === 0 ? (
                            <span className="rounded-full bg-gold-500 px-[1vw] py-[0.4vh] font-sans text-[2vh] font-semibold text-white">a seguir</span>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="mt-[1vh] text-[2.8vh] text-cream/55">Ninguém aguardando.</p>
                  )}
                  {more > 0 ? <p className="mt-[1vh] text-[2.4vh] text-cream/55">e mais {more}</p> : null}
                </div>
                {takingOnline ? (
                  <div className="mt-auto">
                    <QrBlock url={clientUrl} short={clientShort} wait={q?.estimated_wait_minutes ?? null} compact />
                  </div>
                ) : null}
              </>
            ) : (
              <div className="flex flex-1 flex-col justify-center gap-[2vh]">
                <p className="font-display text-[5vh] leading-tight text-cream" data-testid="tv-state">
                  {STATE_TEXT[data.state as Exclude<QueueState, 'open'>]}
                </p>
                {data.state === 'paused' && q ? (
                  <p className="text-[3vh] text-cream/65">
                    {q.waiting_count} {pluralize(q.waiting_count, 'pessoa aguardando', 'pessoas aguardando')}
                  </p>
                ) : null}
              </div>
            )}
          </section>
        </div>
      ) : showQueue ? (
        <div className="mt-[3.5vh] grid min-h-0 flex-1 grid-cols-[1.5fr_1fr] gap-[3vw]">
          {/* Senha chamada */}
          <section aria-live="assertive" className="ticket-paper flex min-h-0 flex-col text-center">
            <div className="flex flex-1 flex-col items-center justify-center px-[3vw]">
              {q?.current_number != null ? (
                <>
                  <p className="text-[3.6vh] font-semibold text-[#5b6476]">Senha</p>
                  <p className="ticket-number text-[min(38vh,22vw)]" data-testid="tv-current">
                    {formatTicketNumber(q.current_number)}
                  </p>
                </>
              ) : (
                <p className="font-display text-[7vh] leading-tight text-[#141a26]" data-testid="tv-current">
                  Já vamos chamar
                </p>
              )}
            </div>
            <div className="ticket-perf px-[3vw] py-[3vh] text-[3.4vh]">
              {q?.current_number != null ? (
                <p className="font-semibold text-gold-600">Pode vir para a cadeira</p>
              ) : q && q.waiting_count > 0 ? (
                <p className="text-[#3a4252]">
                  <strong className="text-[#141a26]">{q.waiting_count}</strong>{' '}
                  {pluralize(q.waiting_count, 'pessoa aguardando', 'pessoas aguardando')}
                </p>
              ) : (
                <p className="text-[#3a4252]">Fila aberta</p>
              )}
            </div>
          </section>

          {/* Próximas + QR */}
          <section className="flex min-h-0 flex-col">
            <h2 className="text-[3vh] font-semibold text-cream/60">Próximas</h2>
            {next.length > 0 ? (
              <ol className="mt-[1vh]">
                {next.map((n, i) => (
                  <li
                    key={n}
                    className={`flex items-center justify-between border-b border-white/10 py-[1.4vh] font-display tabular-nums ${
                      i === 0 ? 'text-[9vh] text-cream' : 'text-[6vh] text-cream/65'
                    }`}
                  >
                    <span className="leading-none">{formatTicketNumber(n)}</span>
                    {i === 0 ? (
                      <span className="rounded-full bg-gold-500 px-[1.2vw] py-[0.6vh] font-sans text-[2.4vh] font-semibold text-white">
                        a seguir
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-[2vh] text-[3.4vh] text-cream/55">Ninguém aguardando.</p>
            )}
            {more > 0 ? <p className="mt-[1.5vh] text-[2.8vh] text-cream/55">e mais {more}</p> : null}

            <div className="mt-auto flex flex-col gap-[2vh] pt-[2vh]">
              {takingOnline ? (
                <QrBlock url={clientUrl} short={clientShort} wait={q?.estimated_wait_minutes ?? null} />
              ) : null}
            </div>
          </section>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[5vh] text-center">
          <p className="font-display max-w-[80vw] text-[8vh] leading-tight text-cream" data-testid="tv-state">
            {STATE_TEXT[data.state as Exclude<QueueState, 'open'>]}
          </p>
          {data.state === 'paused' && q ? (
            <p className="text-[3.6vh] text-cream/65">
              {q.waiting_count} {pluralize(q.waiting_count, 'pessoa aguardando', 'pessoas aguardando')}
            </p>
          ) : null}
        </div>
      )}

      {data.notice?.text ? (
        <aside
          role="status"
          data-testid="tv-notice"
          className="mt-[3vh] flex items-baseline gap-[2vw] rounded-[2.4vh] border-l-[1vh] border-gold-500 bg-graphite-700 px-[2.5vw] py-[2.2vh]"
        >
          <span className="shrink-0 text-[2.8vh] font-semibold text-gold-300">Recado</span>
          <span className="font-display text-[4.6vh] leading-tight text-cream">{data.notice.text}</span>
        </aside>
      ) : null}

      {/* Chamada: número na tela inteira por alguns segundos */}
      {calling !== null ? (
        <div
          data-testid="tv-call"
          className="tv-call fixed inset-0 z-20 flex flex-col items-center justify-center bg-gold-500 text-center text-white"
        >
          <p className="font-display text-[8vh]">Senha</p>
          <p className="ticket-number text-[min(52vh,38vw)] !text-white">{formatTicketNumber(calling)}</p>
          <p className="mt-[2vh] font-display text-[6vh]">Pode vir para a cadeira</p>
        </div>
      ) : null}

      {!soundOn ? (
        <button
          type="button"
          autoFocus
          onClick={enableSound}
          className="fixed bottom-[4vh] left-1/2 z-30 -translate-x-1/2 rounded-[2vh] bg-white px-[2.5vw] py-[2vh] text-[2.8vh] font-semibold text-ink shadow-2xl focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-gold-500"
        >
          Aperte OK no controle para ativar o som e a tela cheia
        </button>
      ) : null}
    </Screen>
  );
}

function QrBlock({ url, short, wait, compact = false }: { url: string; short: string; wait: number | null; compact?: boolean }) {
  return (
    <div className={`flex items-center rounded-[2.4vh] bg-graphite-700 ${compact ? 'gap-[1.2vw] p-[1.4vh]' : 'gap-[1.6vw] p-[2vh]'}`} data-testid="tv-qr">
      <QrCode value={url} className={`${compact ? 'size-[13vh]' : 'size-[17vh]'} shrink-0 rounded-[1.2vh]`} title="QR Code para pegar senha pelo celular" />
      <div className="min-w-0">
        <p className={`font-display leading-tight text-cream ${compact ? 'text-[2.8vh]' : 'text-[3.4vh]'}`}>Pegue sua senha pelo celular</p>
        <p className="mt-[0.8vh] truncate text-[2.4vh] text-cream/60">{short}</p>
        {wait != null && wait > 0 ? (
          <p className="mt-[0.8vh] text-[2.4vh] text-cream/60">
            Espera agora: <strong className="text-gold-300">{formatWait(wait)}</strong>
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Screen({ children, hideCursor = false }: { children: ReactNode; hideCursor?: boolean }) {
  return (
    <main className={`tv-screen flex w-full flex-col overflow-hidden px-[3.5vw] py-[3.5vh] ${hideCursor ? 'tv-hide-cursor' : ''}`}>
      {children}
    </main>
  );
}

/** Fala o texto em português, se o aparelho tiver voz. */
function speak(text: string) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'pt-BR';
    u.rate = 0.95;
    const pt = synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith('pt'));
    if (pt) u.voice = pt;
    synth.speak(u);
    // Repete uma vez, como nos painéis de senha tradicionais
    window.setTimeout(() => {
      const again = new SpeechSynthesisUtterance(text);
      again.lang = u.lang;
      if (u.voice) again.voice = u.voice;
      again.rate = u.rate;
      synth.speak(again);
    }, 2600);
  } catch {
    /* sem voz: fica só o som e o visual */
  }
}
