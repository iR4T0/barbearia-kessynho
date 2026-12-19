import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveData } from '../hooks/useLiveData';
import { getPublicQueue } from '../lib/api';
import { shouldAnnounce, speechText } from '../lib/announce';
import { formatTicketNumber, formatWait, pluralize } from '../lib/format';
import type { NotFound, PublicQueue, QueueState } from '../lib/types';

/**
 * Tela de TV / monitor da barbearia (pública, só números — nenhum nome ou telefone).
 * Mostra a senha chamada bem grande, as próximas, e toca um aviso + fala "Senha N"
 * quando o barbeiro chama alguém. O navegador só libera som depois de um toque,
 * por isso a tela começa com o botão "Ativar som e tela cheia".
 */

const STATE_TEXT: Record<Exclude<QueueState, 'open'>, string> = {
  paused: 'Pausa rápida. Já voltamos!',
  not_started: 'A fila de hoje ainda não foi aberta.',
  ended: 'Expediente encerrado. Até a próxima!',
  closed_day: 'Hoje não há atendimento por senha.',
};

interface WakeLockLike {
  release: () => Promise<void>;
}

export function TvPage({ slug, clientPath }: { slug: string; clientPath: string }) {
  const [shopId, setShopId] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [flash, setFlash] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const audioRef = useRef<AudioContext | null>(null);
  const wakeRef = useRef<WakeLockLike | null>(null);
  const prevNumber = useRef<number | null | undefined>(undefined);

  const { data, live } = useLiveData<PublicQueue | NotFound>({
    fetcher: async () => {
      const result = await getPublicQueue(slug);
      if (result.found) setShopId(result.shop.id);
      return result;
    },
    channel: shopId ? `tv:${shopId}` : null,
    subs: shopId ? [{ table: 'queue_public_state', filter: `barbershop_id=eq.${shopId}` }] : [],
    pollMs: 10000,
  });

  // Relógio
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (data && data.found) document.title = `TV • ${data.shop.name}`;
  }, [data]);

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

  // Aviso quando muda a senha chamada
  useEffect(() => {
    if (current === undefined) return; // ainda carregando
    const prev = prevNumber.current;
    prevNumber.current = current;
    if (!shouldAnnounce(prev, current) || current === null) return;

    setFlash(true);
    const t = window.setTimeout(() => setFlash(false), 6000);
    if (soundOn) {
      playChime(audioRef.current);
      window.setTimeout(() => speak(speechText(current)), 900);
    }
    return () => window.clearTimeout(t);
  }, [current, soundOn]);

  function enableSound() {
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx && !audioRef.current) audioRef.current = new Ctx();
      void audioRef.current?.resume();
      playChime(audioRef.current); // confirma que o som funciona
    } catch {
      /* sem áudio: segue só com o visual */
    }
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
    setSoundOn(true);
  }

  if (!data) {
    return <Screen><p className="m-auto text-3xl text-cream/60">Carregando…</p></Screen>;
  }
  if (!data.found) {
    return <Screen><p className="m-auto text-3xl text-cream/70">Barbearia não encontrada. Confira o endereço.</p></Screen>;
  }

  const q = data.queue;
  const next = q?.next_numbers ?? [];
  const clientUrl = `${window.location.host}${clientPath === '/' ? '' : clientPath}`;
  const time = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

  return (
    <Screen>
      {/* Topo */}
      <header className="flex items-center justify-between gap-6 px-[3vw] pt-[2.5vh]">
        <div className="flex items-center gap-4">
          <img src={data.shop.logo_url ?? '/logo.svg'} alt="" className="size-[7vh] rounded-full" />
          <h1 className="font-display text-[4vh] font-semibold uppercase tracking-[0.12em] text-cream">{data.shop.name}</h1>
        </div>
        <div className="flex items-center gap-5 text-[3vh] text-cream/70">
          <span
            className={`size-3 rounded-full ${live ? 'bg-ok' : 'bg-warn'}`}
            title={live ? 'Ao vivo' : 'Reconectando…'}
            aria-label={live ? 'Ao vivo' : 'Reconectando'}
          />
          <span className="font-display tabular-nums">{time}</span>
        </div>
      </header>

      {data.state !== 'open' && !(data.state === 'paused' && q?.current_number != null) ? (
        <div className="m-auto max-w-[80vw] text-center">
          <p className="font-display text-[7vh] font-semibold uppercase leading-tight tracking-wide text-gold-300">
            {STATE_TEXT[data.state as Exclude<QueueState, 'open'>]}
          </p>
          {data.state === 'paused' && q ? (
            <p className="mt-6 text-[3.5vh] text-cream/70">
              {q.waiting_count} {pluralize(q.waiting_count, 'pessoa aguardando', 'pessoas aguardando')}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-[3vw] px-[3vw] py-[3vh] md:grid-cols-[1.6fr_1fr]">
          {/* Senha chamada */}
          <section
            aria-live="assertive"
            className={`flex flex-col items-center justify-center rounded-[3vh] border-2 transition-colors duration-500 ${
              flash ? 'tv-flash border-gold-300 bg-gold-500/15' : 'border-gold-500/30 bg-graphite-800/80'
            }`}
          >
            <p className="font-display text-[5vh] font-semibold uppercase tracking-[0.35em] text-cream/80">
              {q?.current_number != null ? 'Senha' : 'Aguardando chamada'}
            </p>
            <p className="ticket-number text-[min(34vh,26vw)]" data-testid="tv-current">
              {formatTicketNumber(q?.current_number)}
            </p>
            {q?.current_number != null ? (
              <p className="font-display text-[3.6vh] uppercase tracking-[0.2em] text-gold-300">Dirija-se à cadeira</p>
            ) : null}
          </section>

          {/* Próximas */}
          <section className="flex min-h-0 flex-col rounded-[3vh] border border-white/10 bg-graphite-800/80 p-[3vh]">
            <h2 className="font-display text-[3.6vh] font-semibold uppercase tracking-[0.2em] text-gold-300">Próximas</h2>
            {next.length > 0 ? (
              <ol className="mt-[2vh] flex flex-1 flex-col gap-[1.5vh]">
                {next.map((n, i) => (
                  <li
                    key={n}
                    className={`flex items-center justify-between rounded-[1.6vh] px-[2vh] py-[1vh] font-display tabular-nums ${
                      i === 0 ? 'bg-gold-500/15 text-[7vh] text-cream' : 'bg-ink/60 text-[5vh] text-cream/80'
                    }`}
                  >
                    {formatTicketNumber(n)}
                    {i === 0 ? <span className="text-[2.6vh] uppercase tracking-widest text-gold-300">a seguir</span> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-[2vh] text-[3vh] text-cream/60">Ninguém aguardando.</p>
            )}
            {q ? (
              <div className="mt-[2vh] space-y-1 border-t border-white/10 pt-[2vh] text-[2.8vh] text-cream/75">
                <p>
                  <strong className="text-cream">{q.waiting_count}</strong> {pluralize(q.waiting_count, 'pessoa aguardando', 'pessoas aguardando')}
                </p>
                {data.state === 'open' && q.estimated_wait_minutes != null && q.estimated_wait_minutes > 0 ? (
                  <p>
                    Espera para nova senha: <strong className="text-gold-300">{formatWait(q.estimated_wait_minutes)}</strong>
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      )}

      {/* Rodapé */}
      <footer className="px-[3vw] pb-[2.5vh] text-center text-[3vh] text-cream/70">
        Pegue sua senha pelo celular: <strong className="font-display tracking-wide text-gold-300">{clientUrl}</strong>
      </footer>

      {!soundOn ? (
        <button
          type="button"
          onClick={enableSound}
          className="fixed bottom-[3vh] right-[3vw] z-10 rounded-2xl bg-gold-500 px-6 py-4 font-display text-[2.6vh] font-semibold uppercase tracking-wider text-ink shadow-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-200"
        >
          Ativar som e tela cheia
        </button>
      ) : null}
    </Screen>
  );
}

function Screen({ children }: { children: ReactNode }) {
  return <main className="flex h-dvh w-full flex-col overflow-hidden">{children}</main>;
}

/** "Dim-dom" curto com o Web Audio (não precisa de arquivo de som). */
function playChime(ctx: AudioContext | null) {
  if (!ctx) return;
  try {
    const t0 = ctx.currentTime;
    [880, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = t0 + i * 0.35;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.5, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.8);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.85);
    });
  } catch {
    /* ignora */
  }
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
