import { tvGet, tvSet } from '../lib/tvStore';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createAudio, playCallSound, type CallSoundType } from '../lib/chime';
import { useLiveData } from '../hooks/useLiveData';
import { getPublicQueue, tvMusicAdvance, tvRemote } from '../lib/api';
import { friendlyMessage } from '../lib/errors';
import { callKey, shouldAnnounceCall, speechText } from '../lib/announce';
import { formatPrice, formatStoredPhone, formatTicketNumber, formatWait, pluralize } from '../lib/format';
import { nowIn, openNow, parseHours } from '../lib/hours';
import { useWeather, WEATHER_PLACE, type WeatherKind } from '../lib/weather';
import { QrCode } from '../components/QrCode';
import { TvMusic, type TvMusicHandle } from '../components/TvMusic';
import { readCode, saveCode, TvSearch } from '../components/TvSearch';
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
  ended: 'Por hoje é só. Valeu e até a próxima!',
  closed_day: 'Hoje não tem fila por senha.',
};

/** A chamada fica na tela por exatamente 3 segundos. */
const CALL_MS = 3000;
const LAST_CALL_KEY = 'tv-last-call';
const CALL_SOUND_KEY = 'tv-call-sound';

function readCallSound() {
  // O botão de desligar o som saiu da TV: a chamada sempre fala.
  try {
    window.localStorage.removeItem(CALL_SOUND_KEY);
  } catch {
    /* sem armazenamento */
  }
  return true;
}

interface WakeLockLike {
  release: () => Promise<void>;
}

export function TvPage({ slug, clientPath }: { slug: string; clientPath: string }) {
  const [shopId, setShopId] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [calling, setCalling] = useState<{ n: number; key: string } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [idle, setIdle] = useState(true);
  const weather = useWeather();
  // Botões do topo só aparecem quando o barbeiro mexe no controle; somem sozinhos depois de 10 s.
  const [ctlShow, setCtlShow] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [remoteMsg, setRemoteMsg] = useState<string | null>(null);
  // Som da chamada: liga/desliga na própria TV (fica guardado neste aparelho).
  const [callSound] = useState(() => readCallSound());
  const callSoundRef = useRef(callSound);
  callSoundRef.current = callSound;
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

  // Modo TV: sem barras de rolagem na página inteira.
  useEffect(() => {
    document.documentElement.classList.add('tv-mode');
    return () => document.documentElement.classList.remove('tv-mode');
  }, []);

  // Relógio
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (data && data.found) document.title = `TV • ${data.shop.name}`;
  }, [data]);

  // Esconde a setinha do mouse: começa escondida, some com qualquer tecla do controle
  // e 3 s depois de parar. Tremidinha do controle de apontar (< 12 px) não conta.
  useEffect(() => {
    const root = document.documentElement;
    let t = 0;
    let acc = 0;
    let lastX = -1;
    let lastY = -1;
    const hide = () => {
      window.clearTimeout(t);
      acc = 0;
      setIdle(true);
    };
    const onMove = (e: MouseEvent) => {
      if (lastX >= 0) acc += Math.abs(e.clientX - lastX) + Math.abs(e.clientY - lastY);
      lastX = e.clientX;
      lastY = e.clientY;
      if (acc < 12) return;
      acc = 0;
      setIdle(false);
      window.clearTimeout(t);
      t = window.setTimeout(hide, 3000);
    };
    hide();
    window.addEventListener('mousemove', onMove);
    window.addEventListener('keydown', hide);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('keydown', hide);
      root.classList.remove('tv-hide-cursor');
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('tv-hide-cursor', idle);
  }, [idle]);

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

  // Depois do OK que liga o som, o foco vai para "Pesquisar música" (com uma folga,
  // para o mesmo OK não abrir a pesquisa sem querer).
  useEffect(() => {
    if (!soundOn) return;
    const t = window.setTimeout(() => {
      if (document.activeElement === document.body || !document.activeElement) {
        document.querySelector<HTMLElement>('[data-testid="tv-call-next"]')?.focus();
      }
    }, 600);
    return () => window.clearTimeout(t);
  }, [soundOn]);

  useEffect(() => {
    if (!soundOn) return;
    let t = 0;
    const show = () => {
      setCtlShow(true);
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        setCtlShow(false);
        // Tira o foco do botão para os controles do vídeo não ficarem por cima da música.
        const a = document.activeElement as HTMLElement | null;
        if (a?.matches?.('[data-tv-btn]')) a.blur();
      }, 10000);
    };
    show();
    let lastX = -1;
    let lastY = -1;
    const onMove = (e: MouseEvent) => {
      if (lastX >= 0 && Math.abs(e.clientX - lastX) + Math.abs(e.clientY - lastY) >= 12) show();
      lastX = e.clientX;
      lastY = e.clientY;
    };
    window.addEventListener('keydown', show, true);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('pointerdown', show, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', show, true);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('pointerdown', show, true);
    };
  }, [soundOn]);

  // Atalhos do controle: teclas coloridas e de mídia (a função fica em keysRef, atualizada a cada tela).
  const keysRef = useRef<((e: KeyboardEvent) => void) | null>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => keysRef.current?.(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // Setas do controle pulam direto para o botão mais perto naquela direção (como nos apps de TV):
  // topo <-> botões do vídeo. Começa em "Chamar próximo".
  useEffect(() => {
    if (!soundOn || searchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const dir = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd' }[e.key];
      if (!dir) return;
      // Botões do topo escondidos não ocupam lugar: mostra antes de medir, para a seta achar o vizinho certo.
      document.querySelector('.tv-header-ctl.is-hidden')?.classList.remove('is-hidden');
      const btns = Array.from(document.querySelectorAll<HTMLElement>('[data-tv-btn]')).filter((b) => b.offsetParent !== null);
      if (!btns.length) return;
      e.preventDefault();
      const cur = document.activeElement as HTMLElement;
      if (!btns.includes(cur)) {
        (btns.find((b) => b.dataset.testid === 'tv-call-next') ?? btns[0])?.focus();
        return;
      }
      const target = nearest(cur, btns, dir as 'l' | 'r' | 'u' | 'd');
      // Nas pontas da fila de cima, dá a volta (direita no último vai para o primeiro).
      if (target) target.focus();
      else if (dir === 'r' || dir === 'l') {
        const row = btns.filter((b) => Math.abs(center(b).y - center(cur).y) < 20);
        (dir === 'r' ? row[0] : row[row.length - 1])?.focus();
      }
    };
    // Setinha do controle (navegador da TV em modo mouse): o botão mais perto da setinha
    // fica selecionado, sem precisar mirar em cima. O OK em qualquer lugar aperta esse botão.
    const visibleBtns = () => Array.from(document.querySelectorAll<HTMLElement>('[data-tv-btn]')).filter((b) => b.offsetParent !== null);
    const onMove = (e: MouseEvent) => {
      const b = magnetTarget(e.clientX, e.clientY, visibleBtns(), window.innerHeight * 0.3);
      if (b && document.activeElement !== b) b.focus();
    };
    const onClick = (e: MouseEvent) => {
      // O mesmo OK que ligou o som (ao recarregar) não aperta botão nenhum (ex.: não abre a pesquisa).
      if (Date.now() - unlockedAt.current < 1200) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('button, a, input, textarea, select, [data-tv-btn], [data-nav]')) return;
      const b = magnetTarget(e.clientX, e.clientY, visibleBtns(), window.innerHeight * 0.3)
        ?? (document.activeElement?.matches?.('[data-tv-btn]') ? (document.activeElement as HTMLElement) : null);
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      b.focus();
      b.click();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('click', onClick, true);
    };
  }, [soundOn, searchOpen]);

  // Qualquer tecla ou toque depois também acorda o áudio (algumas TVs suspendem o som parado).
  useEffect(() => {
    if (!soundOn) return;
    const wake = () => void audioRef.current?.resume().catch(() => undefined);
    window.addEventListener('keydown', wake);
    window.addEventListener('pointerdown', wake);
    return () => {
      window.removeEventListener('keydown', wake);
      window.removeEventListener('pointerdown', wake);
    };
  }, [soundOn]);

  // Mantém a tela ligada (quando o aparelho permite) e pede de novo ao voltar para a aba.
  useEffect(() => {
    if (!soundOn) return;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLockLike> } };
    const request = () => {
      if (!document.hidden) void audioRef.current?.resume().catch(() => undefined);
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
  const nameRef = useRef<string | null>(null);
  nameRef.current = data && data.found ? (data.queue?.current_name ?? null) : null;

  // Som da chamada, como o barbeiro deixou nos Ajustes.
  const sound = data && data.found ? data.info?.call_sound : null;
  const soundCfg = useRef({ on: true, type: 'recepcao' as CallSoundType, volume: 70 });
  soundCfg.current = { on: sound?.on ?? true, type: (sound?.type as CallSoundType) ?? 'recepcao', volume: sound?.volume ?? 70 };

  // Cada chamada tem uma identificação (número + horário da chamada): toca uma vez só,
  // mesmo com atualização repetida do Supabase, e não toca de novo ao recarregar a página.
  const key = callKey(current, calledAt);
  const prevKey = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (current === undefined) return; // ainda carregando
    const prev = prevKey.current;
    prevKey.current = key;
    const last = tvGet(LAST_CALL_KEY);
    if (!shouldAnnounceCall(prev, key, last) || current === null) return;
    tvSet(LAST_CALL_KEY, key as string);
    prevNumber.current = current;
    setCalling({ n: current, key: key as string });
    musicRef.current?.duck();
    const cfg = soundCfg.current;
    if (soundOn && cfg.on) {
      // Se o som falhar, a chamada na tela continua normalmente.
      try {
        playCallSound(audioRef.current, cfg.type, cfg.volume);
      } catch {
        /* sem som */
      }
      window.setTimeout(() => speak(speechText(current, nameRef.current)), 1100);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, current, soundOn]);

  // A tela cheia da chamada some sozinha (timer próprio: não depende da fila mudar).
  useEffect(() => {
    if (calling === null) return;
    const t = window.setTimeout(() => {
      setCalling(null);
      musicRef.current?.resume();
    }, CALL_MS);
    return () => window.clearTimeout(t);
  }, [calling?.key]);

  const enabledRef = useRef(false);
  const unlockedAt = useRef(0);
  function enableSound() {
    if (enabledRef.current) return;
    enabledRef.current = true;
    unlockedAt.current = Date.now();
    try {
      if (!audioRef.current) audioRef.current = createAudio();
      void audioRef.current?.resume();
      playCallSound(audioRef.current, soundCfg.current.type, soundCfg.current.volume); // confirma que o som funciona
    } catch {
      /* sem áudio: segue só com o visual */
    }
    if (callSoundRef.current) unlockSpeech('Som ligado');
    try {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    } catch {
      /* navegador sem tela cheia */
    }
    musicRef.current?.start();
    setSoundOn(true);
  }

  /** Chamar pelo controle: usa o código da TV (o mesmo da pesquisa de música). */
  async function remoteCall(action: 'call_next' | 'recall' | 'no_show' | 'skip' | 'back' | 'next' | 'prev' | 'pause' | 'resume' | 'volume', payload?: Record<string, unknown>) {
    if (remoteBusy) return;
    const code = readCode();
    if (!code) {
      setSearchOpen(true); // pede o código uma vez
      return;
    }
    setRemoteBusy(true);
    setRemoteMsg(null);
    try {
      await tvRemote(slug, code, action, payload);
      void refresh();
    } catch (err) {
      const msg = friendlyMessage(err);
      if (msg.startsWith('Código errado')) {
        saveCode('');
        setSearchOpen(true);
      } else {
        setRemoteMsg(msg);
        window.setTimeout(() => setRemoteMsg(null), 5000);
      }
    } finally {
      setRemoteBusy(false);
    }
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
    return <Screen><p className="m-auto text-[length:calc(var(--u)*4)] text-cream/60">Carregando…</p></Screen>;
  }
  if (!data.found) {
    return <Screen><p className="m-auto text-[length:calc(var(--u)*4)] text-cream/70">Barbearia não encontrada. Confira o endereço.</p></Screen>;
  }

  const q = data.queue;
  const musicState = data.tv?.music ?? null;
  const musicRadio = !!musicState && musicState.queue.length > 0 && musicState.idx >= musicState.queue.length - 1 && !!musicState.queue[musicState.idx]?.radio;
  keysRef.current = (e: KeyboardEvent) => {
    if (!soundOn || searchOpen) return;
    const k = e.key;
    const c = e.keyCode;
    const hasSongs = !!musicState && musicState.queue.length > 0;
    let act: (() => void) | null = null;
    // Teclas de número do controle (chegam à página mesmo com a setinha ligada).
    const digit = /^[0-9]$/.test(k) ? Number(k) : c >= 48 && c <= 57 ? c - 48 : c >= 96 && c <= 105 ? c - 96 : -1;
    const vol = musicState?.volume ?? 70;
    if (digit === 1) act = () => void remoteCall('call_next');
    else if (digit === 2) act = (q?.current_number != null) ? () => void remoteCall('recall') : null;
    else if (digit === 3) act = (q?.current_number != null) ? () => void remoteCall('no_show') : null;
    else if (digit === 0) act = () => setSearchOpen(true);
    else if (hasSongs && digit === 5) act = () => void remoteCall(musicState!.playing ? 'pause' : 'resume');
    else if (hasSongs && digit === 4) act = () => void remoteCall(musicRadio ? 'back' : 'prev');
    else if (hasSongs && digit === 6) act = () => void remoteCall(musicRadio ? 'skip' : 'next');
    else if (hasSongs && digit === 7) act = () => void remoteCall('volume', { value: Math.max(0, vol - 10) });
    else if (hasSongs && digit === 9) act = () => void remoteCall('volume', { value: Math.min(100, vol + 10) });
    else if (k === 'ColorF0Red' || c === 403) act = () => void remoteCall('call_next');
    else if (k === 'ColorF1Green' || c === 404) act = (q?.current_number != null) ? () => void remoteCall('recall') : null;
    else if (k === 'ColorF2Yellow' || c === 405) act = (q?.current_number != null) ? () => void remoteCall('no_show') : null;
    else if (k === 'ColorF3Blue' || c === 406) act = () => setSearchOpen(true);
    else if (hasSongs && (k === 'MediaPlayPause' || k === 'MediaPlay' || k === 'MediaPause' || c === 179 || c === 415 || c === 19))
      act = () => void remoteCall(k === 'MediaPlay' || c === 415 ? 'resume' : k === 'MediaPause' || c === 19 ? 'pause' : musicState!.playing ? 'pause' : 'resume');
    else if (hasSongs && (k === 'MediaTrackNext' || k === 'MediaFastForward' || c === 176 || c === 417)) act = () => void remoteCall(musicRadio ? 'skip' : 'next');
    else if (hasSongs && (k === 'MediaTrackPrevious' || k === 'MediaRewind' || c === 177 || c === 412)) act = () => void remoteCall(musicRadio ? 'back' : 'prev');
    if (!act) return;
    e.preventDefault();
    act();
  };
  const hasMusic = (musicState && musicState.queue.length > 0) || data.tv?.youtube ? true : false;
  // A tela do vídeo aparece sempre: sem música escolhida, mostra como colocar uma.
  const music = true;
  // As duas próximas: a primeira com "A seguir".
  const maxNext = data.notice?.text ? 2 : 3;
  const hasCurrent = q?.current_number != null;
  const next = (q?.next_numbers ?? []).slice(0, maxNext);
  const more = q ? Math.max(q.waiting_count - next.length, 0) : 0;
  const clientUrl = `${window.location.origin}${clientPath}`;
  const clientShort = `${window.location.host}${clientPath === '/' ? '' : clientPath}`;
  const time = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  // "terça, 22 de dez." (fica mais limpo sem o ano)
  const dateText = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'America/Sao_Paulo' }).replace(/\.$/, '');
  const showQueue = data.state === 'open' || (data.state === 'paused' && q?.current_number != null);
  const takingOnline = data.state === 'open' && !data.online?.closed_reason;
  const callName = calling !== null && q?.current_number === calling.n ? (q?.current_name ?? null) : null;
  // Recado: quanto mais longo, menor a letra, para caber inteiro (até 140 letras).
  const noticeText = data.notice?.text ?? '';
  const noticeSize = noticeText.length <= 40 ? 4.2 : noticeText.length <= 80 ? 3.2 : 2.6;
  const notice = noticeText ? (
    <aside
      role="status"
      data-testid="tv-notice"
      className={`shrink-0 overflow-hidden rounded-[calc(var(--u)*2.4)] border-l-[length:calc(var(--u)*1)] border-gold-500 bg-graphite-700 px-[2.5vw] py-[calc(var(--u)*1.8)] ${music ? '' : 'mt-[calc(var(--u)*3)]'}`}
    >
      <span className="block text-[length:calc(var(--u)*2.2)] font-semibold uppercase tracking-wide text-gold-300">Recado</span>
      <span
        className="mt-[calc(var(--u)*0.6)] block font-display leading-snug text-cream"
        style={{ fontSize: `calc(var(--u) * ${noticeSize})`, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
      >
        {noticeText}
      </span>
    </aside>
  ) : null;

  return (
    <Screen hideCursor={idle}>
      {/* Topo */}
      <header className="flex shrink-0 items-center justify-between gap-[2vw]">
        <div className="flex min-w-0 items-center gap-[1.2vw]">
          <img src={data.shop.logo_url ?? '/logo.svg'} alt="" className="size-[calc(var(--u)*6.5)] shrink-0 rounded-full" />
          <h1 className="truncate font-display text-[length:calc(var(--u)*3.4)] text-cream">{data.shop.name}</h1>
        </div>
        <div className="relative flex shrink-0 items-center gap-[1vw]">
          {remoteMsg ? <span role="alert" className="max-w-[30vw] truncate text-[length:calc(var(--u)*2.2)] font-semibold text-gold-300">{remoteMsg}</span> : null}
          {!live ? <span className="text-[length:calc(var(--u)*2.2)] text-cream/50">reconectando…</span> : null}
          <div className={`tv-header-ctl flex items-center gap-[1vw] ${ctlShow ? "" : "is-hidden"}`} data-testid="tv-header-ctl">
          {soundOn && showQueue ? (
            <>
              <button
                type="button"
                data-tv-btn
                data-testid="tv-call-next"
                aria-disabled={remoteBusy}
                onClick={() => void remoteCall('call_next')}
                className="bg-white text-ink rounded-full px-[1.1vw] py-[calc(var(--u)*0.8)] text-[length:calc(var(--u)*2)] font-semibold outline-none focus:ring-[length:calc(var(--u)*0.5)] focus:ring-white focus:ring-offset-[length:calc(var(--u)*0.3)] focus:ring-offset-ink disabled:opacity-60"
              >
                <KeyDot color="#d62839" n={1} />
                Chamar próximo
              </button>
              {hasCurrent ? (
                <button
                  type="button"
                  data-tv-btn
                  data-testid="tv-recall"
                  aria-disabled={remoteBusy}
                  onClick={() => void remoteCall('recall')}
                  className="bg-white/[0.1] text-cream rounded-full px-[1.1vw] py-[calc(var(--u)*0.8)] text-[length:calc(var(--u)*2)] font-semibold outline-none focus:ring-[length:calc(var(--u)*0.5)] focus:ring-white focus:ring-offset-[length:calc(var(--u)*0.3)] focus:ring-offset-ink disabled:opacity-60"
                >
                  <KeyDot color="#2fa84f" n={2} />
                  Chamar de novo
                </button>
              ) : null}
              {hasCurrent ? (
                <button
                  type="button"
                  data-tv-btn
                  data-testid="tv-no-show"
                  aria-disabled={remoteBusy}
                  onClick={() => void remoteCall('no_show')}
                  className="bg-white/[0.1] text-cream rounded-full px-[1.1vw] py-[calc(var(--u)*0.8)] text-[length:calc(var(--u)*2)] font-semibold outline-none focus:ring-[length:calc(var(--u)*0.5)] focus:ring-white focus:ring-offset-[length:calc(var(--u)*0.3)] focus:ring-offset-ink disabled:opacity-60"
                >
                  <KeyDot color="#e6c229" n={3} dark />
                  Não veio
                </button>
              ) : null}
            </>
          ) : null}
          {soundOn ? (
            <button
              type="button"
              data-tv-btn
              data-testid="tv-search-open"
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-[0.6vw] rounded-full bg-gold-500 px-[1.1vw] py-[calc(var(--u)*0.8)] text-[length:calc(var(--u)*2)] font-semibold text-white outline-none focus:ring-[length:calc(var(--u)*0.5)] focus:ring-white focus:ring-offset-[length:calc(var(--u)*0.3)] focus:ring-offset-ink"
            >
              <KeyDot color="#2f6fd6" n={0} ring />
              Pesquisar música
            </button>
          ) : null}
          </div>
          {soundOn && !ctlShow ? <span className="text-[length:calc(var(--u)*1.9)] text-cream/35" data-testid="tv-ctl-hint">OK mostra os botões</span> : null}
          {/* Tempo e relógio juntos, num bloco só */}
          <div className="flex items-center gap-[1.4vw] rounded-[calc(var(--u)*2)] bg-white/[0.06] px-[1.4vw] py-[calc(var(--u)*1)]">
            {weather ? (
              <>
                <span className="flex items-center gap-[0.7vw]" data-testid="tv-weather">
                  <WeatherIcon kind={weather.kind ?? 'sun'} />
                  <span className="flex flex-col leading-none">
                    <span className="font-display text-[length:calc(var(--u)*4.4)] tabular-nums text-cream">{weather.temp}°</span>
                    <span className="mt-[calc(var(--u)*0.5)] whitespace-nowrap text-[length:calc(var(--u)*1.7)] text-cream/60">
                      {weather.text || WEATHER_PLACE.name}
                      {weather.max != null && weather.min != null && weather.max !== weather.min ? ` · ${weather.min}° a ${weather.max}°` : ''}
                    </span>
                  </span>
                </span>
                <span aria-hidden="true" className="h-[calc(var(--u)*5.5)] w-px bg-white/15" />
              </>
            ) : null}
            <span className="flex flex-col items-end leading-none">
              <span className="font-display text-[length:calc(var(--u)*4.4)] tabular-nums text-cream" data-testid="tv-clock">{time}</span>
              <span className="mt-[calc(var(--u)*0.5)] whitespace-nowrap text-[length:calc(var(--u)*1.7)] text-cream/60" data-testid="tv-date">{dateText}</span>
            </span>
          </div>
        </div>
      </header>

      {music ? (
        // Com música: o vídeo grande na tela e a senha ao lado.
        <div className="mt-[calc(var(--u)*3)] grid min-h-0 flex-1 grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)] gap-[2.5vw]" data-testid="tv-video-layout">
          <div className="flex min-h-0 flex-col gap-[calc(var(--u)*2.4)]">
            <TvMusic
              ref={musicRef}
              url={data.tv?.youtube}
              music={musicState}
              onEnded={musicEnded}
              unlocked={soundOn}
              big
              controls={
                soundOn && musicState && musicState.queue.length > 0 ? (
              <div className="tv-video-controls absolute inset-0 z-10 flex items-center justify-center gap-[5vw] bg-black/40" data-testid="tv-music-controls">
                <button type="button" data-tv-btn data-testid="tv-music-back" aria-label="Voltar música" aria-disabled={remoteBusy} onClick={() => void remoteCall(musicRadio ? 'back' : 'prev')} className={`${musicBtn} size-[calc(var(--u)*11)]`}>
                  <svg viewBox="0 0 24 24" className="size-1/2" fill="currentColor" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
                </button>
                <button type="button" data-tv-btn data-testid="tv-music-toggle" aria-label={musicState.playing ? 'Pausar' : 'Tocar'} aria-disabled={remoteBusy} onClick={() => void remoteCall(musicState.playing ? 'pause' : 'resume')} className={`${musicBtn} size-[calc(var(--u)*15)]`}>
                  {musicState.playing ? (
                    <svg viewBox="0 0 24 24" className="size-1/2" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z" /></svg>
                  ) : (
                    <svg viewBox="0 0 24 24" className="size-1/2" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z" /></svg>
                  )}
                </button>
                <button type="button" data-tv-btn data-testid="tv-music-skip" aria-label="Pular música" aria-disabled={remoteBusy} onClick={() => void remoteCall(musicRadio ? 'skip' : 'next')} className={`${musicBtn} size-[calc(var(--u)*11)]`}>
                  <svg viewBox="0 0 24 24" className="size-1/2" fill="currentColor" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
                </button>
                <span className="absolute bottom-[calc(var(--u)*3.6)] left-[2vw] text-[length:calc(var(--u)*2)] font-semibold text-white/80" data-testid="tv-keys-hint">
                  Números do controle: 4 volta · 5 pausa · 6 pula
                </span>
              </div>
            ) : null
              }
              className={`w-full ${!noticeText ? 'max-w-[calc(var(--u)*116)]' : noticeText.length > 80 ? 'max-w-[calc(var(--u)*104)]' : 'max-w-[calc(var(--u)*112)]'}`}
            />
            {!hasMusic ? (
              <div
                data-testid="tv-music-empty"
                className={`grid aspect-video w-full place-items-center rounded-[calc(var(--u)*2.4)] bg-black/40 px-[3vw] text-center ${!noticeText ? 'max-w-[calc(var(--u)*116)]' : noticeText.length > 80 ? 'max-w-[calc(var(--u)*104)]' : 'max-w-[calc(var(--u)*112)]'}`}
              >
                <div>
                  <p className="font-display text-[length:calc(var(--u)*4.4)] text-cream">Música na TV</p>
                  <p className="mt-[calc(var(--u)*1.2)] text-[length:calc(var(--u)*2.8)] text-cream/60">
                    No painel do barbeiro, escolha uma música em "Música na TV". O vídeo aparece aqui.
                  </p>
                </div>
              </div>
            ) : null}
            {notice ?? <TvTicker data={data} />}
          </div>
          <section className="flex min-h-0 flex-col gap-[calc(var(--u)*2.2)]">
            {showQueue ? (
              <>
                <div className="shrink-0"><TicketPaper q={q} compact /></div>
                <div className="shrink-0"><NextList next={next} names={q?.next_names} more={more} emptyText={hasCurrent ? 'Ninguém esperando' : null} compact /></div>
              </>
            ) : (
              <div className="shrink-0"><StateText state={data.state} q={q} compact /></div>
            )}
            <QrPanel url={clientUrl} short={clientShort} wait={takingOnline ? (q?.estimated_wait_minutes ?? null) : null} taking={takingOnline} />
          </section>
        </div>
      ) : showQueue ? (
        <div className="mt-[calc(var(--u)*3.5)] grid min-h-0 flex-1 grid-cols-[1.5fr_1fr] gap-[3vw]">
          <TicketPaper q={q} />
          <section className="flex min-h-0 flex-col">
            <NextList next={next} names={q?.next_names} more={more} emptyText={hasCurrent ? 'Ninguém esperando' : null} />
            <div className="mt-auto pt-[calc(var(--u)*2)]">
              <QrBlock url={clientUrl} short={clientShort} wait={takingOnline ? (q?.estimated_wait_minutes ?? null) : null} taking={takingOnline} />
            </div>
          </section>
        </div>
      ) : (
        <div className="mt-[calc(var(--u)*3.5)] grid min-h-0 flex-1 grid-cols-[1.5fr_1fr] items-center gap-[3vw]">
          <StateText state={data.state} q={q} />
          <QrBlock url={clientUrl} short={clientShort} wait={null} taking={false} />
        </div>
      )}

      {!music ? notice : null}

      {searchOpen ? (
        <TvSearch
          slug={slug}
          radio={musicRadio}
          onClose={() => {
            setSearchOpen(false);
            window.setTimeout(() => document.querySelector<HTMLElement>('[data-testid="tv-search-open"]')?.focus(), 30);
          }}
          onChanged={() => void refresh()}
        />
      ) : null}

      {/* Chamada: número na tela inteira por alguns segundos */}
      {calling !== null ? (
        <div
          data-testid="tv-call"
          className="tv-call fixed inset-0 z-20 flex items-center justify-center px-[12vw]"
        >
          {/* Poste de barbearia girando dos dois lados */}
          <span aria-hidden="true" className="barber-pole left-[3vw]" />
          <span aria-hidden="true" className="barber-pole right-[3vw]" />
          <div className="ticket-paper tv-call-ticket w-[min(78vw,calc(var(--u)*128))] text-center">
            <div className="px-[3vw] pb-[calc(var(--u)*2.5)] pt-[calc(var(--u)*4)]">
              <p className="font-semibold uppercase tracking-wide text-[#5b6476] text-[length:calc(var(--u)*4.4)]">Senha</p>
              <p className={`ticket-number tv-call-number leading-none ${callName ? 'text-[length:calc(var(--u)*36)]' : 'text-[length:calc(var(--u)*44)]'}`}>
                {formatTicketNumber(calling.n)}
              </p>
              {callName ? (
                <p className="mt-[calc(var(--u)*1.5)] truncate font-display text-[length:calc(var(--u)*9)] leading-tight text-[#141a26]" data-testid="tv-call-name">
                  {callName}
                </p>
              ) : null}
            </div>
            <div className="ticket-perf px-[3vw] py-[calc(var(--u)*3)]">
              <p className="font-display uppercase text-gold-600 text-[length:calc(var(--u)*7)] leading-none" data-testid="tv-call-msg">Sua vez chegou!</p>
            </div>
          </div>
          {q?.next_numbers?.[0] != null ? (
            <p className="absolute bottom-[calc(var(--u)*3.5)] left-1/2 -translate-x-1/2 whitespace-nowrap text-[length:calc(var(--u)*3.4)] font-semibold text-cream/80" data-testid="tv-call-next-up">
              Se prepare: <span className="font-display text-cream">{formatTicketNumber(q.next_numbers[0])}</span>
              {q.next_names?.[String(q.next_numbers[0])] ? <span className="text-cream"> {q.next_names[String(q.next_numbers[0])]}</span> : null}
            </p>
          ) : null}
        </div>
      ) : null}

      {!soundOn ? (
        <button
          type="button"
          autoFocus
          onClick={enableSound}
          className="fixed bottom-[calc(var(--u)*4)] left-1/2 z-30 -translate-x-1/2 rounded-[calc(var(--u)*2)] bg-white px-[2.5vw] py-[calc(var(--u)*2)] text-[length:calc(var(--u)*2.8)] font-semibold text-ink shadow-2xl focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-gold-500"
        >
          Aperte OK no controle para ativar o som e a tela cheia
        </button>
      ) : null}
    </Screen>
  );
}

/** Letreiro embaixo do vídeo: preços, horário de hoje, Instagram e WhatsApp, trocando sozinho. */
function TvTicker({ data }: { data: PublicQueue }) {
  const items: { label: string; body: ReactNode; key: string }[] = [];
  const priced = (data.services ?? []).filter((s) => s.price_cents != null).slice(0, 4);
  if (priced.length) {
    items.push({
      key: 'precos',
      label: 'Preços',
      body: (
        <span className="flex flex-wrap gap-x-[2.2vw] gap-y-[calc(var(--u)*0.5)]">
          {priced.map((s) => (
            <span key={s.id} className="whitespace-nowrap">
              {s.name} <strong className="font-display text-gold-300">{formatPrice(s.price_cents)}</strong>
            </span>
          ))}
        </span>
      ),
    });
  }
  const week = parseHours(data.info?.hours_note);
  if (week) {
    const now = nowIn('America/Sao_Paulo');
    const st = openNow(week, now);
    items.push({ key: 'hoje', label: 'Horário', body: <span>{st.text}</span> });
  }
  if (data.info?.instagram) items.push({ key: 'ig', label: 'Instagram', body: <span>Siga <strong className="font-display text-cream">@{data.info.instagram}</strong></span> });
  if (data.info?.google_review)
    items.push({
      key: 'review',
      label: 'Gostou do corte?',
      body: (
        <span className="flex items-center gap-[1.5vw]">
          <span className="shrink-0 rounded-[calc(var(--u)*0.8)] bg-white p-[calc(var(--u)*0.5)]">
            <QrCode value={data.info.google_review} title="QR Code para avaliar no Google" className="block size-[calc(var(--u)*7)]" />
          </span>
          <span>Avalie a gente no Google</span>
        </span>
      ),
    });
  if (data.info?.whatsapp) items.push({ key: 'wa', label: 'WhatsApp', body: <span className="tabular-nums">{formatStoredPhone(data.info.whatsapp)}</span> });

  const [i, setI] = useState(0);
  useEffect(() => {
    if (items.length < 2) return;
    const id = window.setInterval(() => setI((x) => x + 1), 9000);
    return () => window.clearInterval(id);
  }, [items.length]);
  if (!items.length) return null;
  const it = items[i % items.length]!;
  return (
    <aside
      data-testid="tv-ticker"
      className="mt-auto flex shrink-0 items-center gap-[2vw] overflow-hidden rounded-[calc(var(--u)*2.4)] bg-graphite-700/70 px-[2.2vw] py-[calc(var(--u)*2)]"
    >
      <span aria-hidden="true" className="barber-pole-mini" />
      <div key={it.key} className="tv-ticker-in min-w-0">
        <p className="text-[length:calc(var(--u)*2)] font-semibold text-cream/50">{it.label}</p>
        <div className="mt-[calc(var(--u)*0.3)] text-[length:calc(var(--u)*3.2)] leading-snug text-cream/90">{it.body}</div>
      </div>
      {items.length > 1 ? (
        <span className="ml-auto flex shrink-0 gap-[0.5vw]" aria-hidden="true">
          {items.map((x, n) => (
            <span key={x.key} className={`size-[calc(var(--u)*1)] rounded-full ${n === i % items.length ? 'bg-gold-500' : 'bg-cream/20'}`} />
          ))}
        </span>
      ) : null}
    </aside>
  );
}

/** Papel da senha: a chamada agora, ou "Fila aberta" quando ninguém foi chamado. */
function TicketPaper({ q, compact = false }: { q: PublicQueue['queue']; compact?: boolean }) {
  const hasCurrent = q?.current_number != null;
  const waiting = q?.waiting_count ?? 0;
  return (
    <section aria-live="assertive" className={`ticket-paper flex min-h-0 flex-col text-center ${compact ? '' : 'h-full'}`}>
      <div className={`flex flex-1 flex-col items-center justify-center ${compact ? 'px-[1.5vw] pt-[calc(var(--u)*2)] pb-[calc(var(--u)*1)]' : 'px-[3vw]'}`}>
        {hasCurrent ? (
          <>
            <p className={`font-semibold text-[#5b6476] ${compact ? 'text-[length:calc(var(--u)*2.8)]' : 'text-[length:calc(var(--u)*3.6)]'}`}>Senha</p>
            <p className={`ticket-number ${compact ? 'text-[length:calc(var(--u)*19)]' : 'text-[length:calc(var(--u)*38)]'}`} data-testid="tv-current">
              {formatTicketNumber(q!.current_number as number)}
            </p>
            {q?.current_name ? (
              <p
                className={`mt-[calc(var(--u)*0.6)] max-w-full truncate font-display leading-tight text-[#141a26] ${compact ? 'text-[length:calc(var(--u)*4)]' : 'text-[length:calc(var(--u)*6)]'}`}
                data-testid="tv-current-name"
              >
                {q.current_name}
              </p>
            ) : null}
          </>
        ) : waiting === 0 ? (
          <>
            <p className={`font-display uppercase leading-tight text-[#141a26] ${compact ? 'text-[length:calc(var(--u)*5.4)]' : 'text-[length:calc(var(--u)*9)]'}`} data-testid="tv-current">
              Fila aberta
            </p>
            <p className={`mt-[calc(var(--u)*1)] text-[#3a4252] ${compact ? 'text-[length:calc(var(--u)*2.6)]' : 'text-[length:calc(var(--u)*3.6)]'}`} data-testid="tv-empty">
              Aguardando próximo cliente
            </p>
          </>
        ) : (
          <p className={`font-display leading-tight text-[#141a26] ${compact ? 'py-[calc(var(--u)*1)] text-[length:calc(var(--u)*4.6)]' : 'text-[length:calc(var(--u)*7)]'}`} data-testid="tv-current">
            Já vamos chamar
          </p>
        )}
      </div>
      <div className={`ticket-perf ${compact ? 'px-[1.5vw] py-[calc(var(--u)*1.6)] text-[length:calc(var(--u)*2.6)]' : 'px-[3vw] py-[calc(var(--u)*3)] text-[length:calc(var(--u)*3.4)]'}`}>
        {hasCurrent ? (
          <p className="font-semibold uppercase text-gold-600">Sua vez</p>
        ) : waiting > 0 ? (
          <p className="text-[#3a4252]">
            <strong className="text-[#141a26]">{waiting}</strong> {pluralize(waiting, 'pessoa aguardando', 'pessoas aguardando')}
          </p>
        ) : (
          <p className="text-[#3a4252]">Pegue sua senha pelo QR Code</p>
        )}
      </div>
    </section>
  );
}

/** As próximas senhas: a primeira com "A seguir". */
function NextList({ next, names = {}, more, emptyText, compact = false }: { next: number[]; names?: Record<string, string>; more: number; emptyText: string | null; compact?: boolean }) {
  if (next.length === 0 && !emptyText) return null;
  return (
    <div data-testid="tv-next">
      <h2 className={`font-semibold text-cream/60 ${compact ? 'text-[length:calc(var(--u)*2.4)]' : 'text-[length:calc(var(--u)*3)]'}`}>Próximas</h2>
      {next.length > 0 ? (
        <ol className={compact ? 'mt-[calc(var(--u)*0.6)]' : 'mt-[calc(var(--u)*1)]'}>
          {next.map((n, i) => (
            <li
              key={n}
              className={`flex items-center justify-between border-b border-white/10 font-display tabular-nums ${compact ? 'py-[calc(var(--u)*0.9)]' : 'py-[calc(var(--u)*1.4)]'} ${
                i === 0 ? `${compact ? 'text-[length:calc(var(--u)*6.5)]' : 'text-[length:calc(var(--u)*10)]'} text-cream` : `${compact ? 'text-[length:calc(var(--u)*4.4)]' : 'text-[length:calc(var(--u)*6.5)]'} text-cream/65`
              }`}
            >
              <span className="flex min-w-0 items-baseline gap-[1vw] leading-none">
                {formatTicketNumber(n)}
                {names[String(n)] ? (
                  <span className={`truncate font-sans font-semibold ${i === 0 ? (compact ? 'text-[length:calc(var(--u)*3.4)]' : 'text-[length:calc(var(--u)*5)]') : compact ? 'text-[length:calc(var(--u)*2.8)]' : 'text-[length:calc(var(--u)*4)]'}`} data-testid="tv-next-name">
                    {names[String(n)]}
                  </span>
                ) : null}
              </span>
              {i === 0 ? (
                <span className={`rounded-full bg-gold-500 font-sans font-bold uppercase text-white ${compact ? 'px-[1vw] py-[calc(var(--u)*0.5)] text-[length:calc(var(--u)*2)]' : 'px-[1.2vw] py-[calc(var(--u)*0.6)] text-[length:calc(var(--u)*2.4)]'}`}>
                  A seguir
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className={`text-cream/55 ${compact ? 'mt-[calc(var(--u)*1)] text-[length:calc(var(--u)*2.8)]' : 'mt-[calc(var(--u)*2)] text-[length:calc(var(--u)*3.4)]'}`}>{emptyText}</p>
      )}
      {more > 0 ? <p className={`text-cream/55 ${compact ? 'mt-[calc(var(--u)*1)] text-[length:calc(var(--u)*2.4)]' : 'mt-[calc(var(--u)*1.5)] text-[length:calc(var(--u)*2.8)]'}`}>e mais {more}</p> : null}
    </div>
  );
}

/** Fila pausada, encerrada ou ainda não aberta. */
function StateText({ state, q, compact = false }: { state: QueueState; q: PublicQueue['queue']; compact?: boolean }) {
  return (
    <div className={`flex flex-col justify-center gap-[calc(var(--u)*2)] ${compact ? 'flex-1' : 'text-center'}`}>
      <p className={`font-display leading-tight text-cream ${compact ? 'text-[length:calc(var(--u)*5)]' : 'text-[length:calc(var(--u)*8)]'}`} data-testid="tv-state">
        {STATE_TEXT[state as Exclude<QueueState, 'open'>]}
      </p>
      {state === 'paused' && q ? (
        <p className={`text-cream/65 ${compact ? 'text-[length:calc(var(--u)*3)]' : 'text-[length:calc(var(--u)*3.6)]'}`}>
          {q.waiting_count} {pluralize(q.waiting_count, 'pessoa aguardando', 'pessoas aguardando')}
        </p>
      ) : null}
    </div>
  );
}

/** QR embaixo da fila, ocupando o espaço que sobra.
 *  Com espaço: em pé, QR grande no meio. Com a fila cheia: deitado (QR ao lado do texto), sem empurrar a senha. */
function QrPanel({ url, short, wait, taking }: { url: string; short: string; wait: number | null; taking: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const u = Math.min(window.innerHeight, window.innerWidth * 0.5625) / 100;
      setTall(el.clientHeight >= u * 34);
    };
    measure();
    const RO = (window as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    if (RO) {
      const ro = new RO(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  const title = taking ? 'Pegue sua senha pelo celular' : 'Acompanhe a fila pelo celular';
  const waitLine =
    wait != null && wait > 0 ? (
      <>
        Espera agora: <strong className="whitespace-nowrap text-gold-300">{formatWait(wait)}</strong>
      </>
    ) : null;
  return (
    <div ref={ref} className="flex min-h-[calc(var(--u)*18)] flex-1 overflow-hidden rounded-[calc(var(--u)*2.4)] bg-graphite-700" data-testid="tv-qr" data-layout={tall ? 'tall' : 'wide'}>
      {tall ? (
        <div className="flex w-full flex-col items-center justify-center p-[calc(var(--u)*2)] text-center">
          <p className="font-display text-[length:calc(var(--u)*3.2)] leading-tight text-cream">{title}</p>
          <QrCode value={url} className="mt-[calc(var(--u)*1.6)] size-[calc(var(--u)*24)] shrink-0 rounded-[calc(var(--u)*1.2)]" title="QR Code para pegar senha pelo celular" />
          <p className="mt-[calc(var(--u)*1.2)] max-w-full truncate text-[length:calc(var(--u)*2)] text-cream/60">{short}</p>
          {waitLine ? <p className="mt-[calc(var(--u)*0.4)] text-[length:calc(var(--u)*2.2)] text-cream/60">{waitLine}</p> : null}
        </div>
      ) : (
        <div className="flex w-full items-center gap-[1.2vw] p-[calc(var(--u)*1.6)]">
          <QrCode value={url} className="size-[calc(var(--u)*15)] shrink-0 rounded-[calc(var(--u)*1)]" title="QR Code para pegar senha pelo celular" />
          <div className="min-w-0">
            <p className="font-display text-[length:calc(var(--u)*2.7)] leading-tight text-cream">{title}</p>
            <p className="mt-[calc(var(--u)*0.6)] truncate text-[length:calc(var(--u)*1.8)] text-cream/60">{short}</p>
            {waitLine ? <p className="mt-[calc(var(--u)*0.4)] text-[length:calc(var(--u)*1.9)] text-cream/60">{waitLine}</p> : null}
          </div>
        </div>
      )}
    </div>
  );
}

function QrBlock({ url, short, wait, taking, compact = false }: { url: string; short: string; wait: number | null; taking: boolean; compact?: boolean }) {
  return (
    <div className={`flex items-center rounded-[calc(var(--u)*2.4)] bg-graphite-700 ${compact ? 'gap-[1.2vw] p-[calc(var(--u)*1.6)]' : 'gap-[1.6vw] p-[calc(var(--u)*2)]'}`} data-testid="tv-qr">
      <QrCode value={url} className={`${compact ? 'size-[calc(var(--u)*20)]' : 'size-[calc(var(--u)*22)]'} shrink-0 rounded-[calc(var(--u)*1.2)]`} title="QR Code para pegar senha pelo celular" />
      <div className="min-w-0">
        <p className={`font-display leading-tight text-cream ${compact ? 'text-[length:calc(var(--u)*2.8)]' : 'text-[length:calc(var(--u)*3.4)]'}`}>
          {taking ? 'Pegue sua senha pelo celular' : 'Acompanhe a fila pelo celular'}
        </p>
        <p className={`mt-[calc(var(--u)*0.8)] truncate whitespace-nowrap text-cream/60 ${compact ? 'text-[length:calc(var(--u)*1.8)]' : 'text-[length:calc(var(--u)*2.2)]'}`}>{short}</p>
        {wait != null && wait > 0 ? (
          <p className={`mt-[calc(var(--u)*0.8)] text-cream/60 ${compact ? 'text-[length:calc(var(--u)*2)]' : 'text-[length:calc(var(--u)*2.4)]'}`}>
            Espera agora: <strong className="whitespace-nowrap text-gold-300">{formatWait(wait)}</strong>
          </p>
        ) : null}
      </div>
    </div>
  );
}

function center(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Botão mais perto na direção da seta (distância na direção + 3x o desvio para o lado). */
function nearest(from: HTMLElement, all: HTMLElement[], dir: 'l' | 'r' | 'u' | 'd'): HTMLElement | null {
  const a = center(from);
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of all) {
    if (el === from) continue;
    const b = center(el);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const main = dir === 'l' ? -dx : dir === 'r' ? dx : dir === 'u' ? -dy : dy;
    const side = dir === 'l' || dir === 'r' ? Math.abs(dy) : Math.abs(dx);
    if (main <= 4) continue;
    const score = main + side * 3;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

/** Bolinha da cor da tecla do controle que faz a mesma coisa (vermelho, verde, amarelo, azul). */
/** Bolinha com a cor da tecla do controle e o número que também aperta o botão. */
function KeyDot({ color, n, dark = false, ring = false }: { color: string; n: number; dark?: boolean; ring?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`mr-[0.5vw] inline-grid size-[calc(var(--u)*2.4)] place-items-center rounded-full align-middle text-[length:calc(var(--u)*1.5)] font-bold leading-none ${dark ? 'text-ink' : 'text-white'}`}
      style={{ background: color, boxShadow: ring ? '0 0 0 2px #fff' : undefined }}
    >
      {n}
    </span>
  );
}

/** Botão mais perto da setinha (distância até a borda), dentro do raio; em cima dele vale 0. */
function magnetTarget(x: number, y: number, btns: HTMLElement[], radius: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestD = radius;
  for (const b of btns) {
    const r = b.getBoundingClientRect();
    const dx = Math.max(r.left - x, 0, x - r.right);
    const dy = Math.max(r.top - y, 0, y - r.bottom);
    const d = Math.hypot(dx, dy);
    if (d <= bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

const musicBtn =
  'grid place-items-center rounded-full bg-black/45 text-white outline-none transition-transform focus:scale-110 focus:bg-white focus:text-ink disabled:opacity-60';

function Screen({ children, hideCursor = false }: { children: ReactNode; hideCursor?: boolean }) {
  return (
    <main className={`tv-screen flex w-full flex-col overflow-hidden px-[3.5vw] py-[calc(var(--u)*3.5)] ${hideCursor ? 'tv-hide-cursor' : ''}`}>
      {children}
    </main>
  );
}

/** Voz em português do aparelho (as vozes às vezes chegam um pouco depois de abrir a página). */
function ptVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | undefined {
  const voices = synth.getVoices();
  return voices.find((v) => v.lang?.toLowerCase().replace('_', '-') === 'pt-br') ?? voices.find((v) => v.lang?.toLowerCase().startsWith('pt'));
}

function utter(synth: SpeechSynthesis, text: string) {
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'pt-BR';
  u.rate = 0.95;
  u.volume = 1;
  const v = ptVoice(synth);
  if (v) u.voice = v;
  return u;
}

/**
 * Libera a voz: o Chrome (e a maioria dos navegadores de TV) só deixa falar depois
 * que a página falou uma vez durante um toque ou tecla. Chamar no "Aperte OK".
 */
/** No app da barbearia para Android TV, a voz vem do próprio aparelho (o WebView não tem voz). */
function appVoice(): { speak: (t: string) => void } | null {
  const v = (window as unknown as { AndroidTTS?: { speak: (t: string) => void } }).AndroidTTS;
  return v && typeof v.speak === 'function' ? v : null;
}

function unlockSpeech(text: string) {
  if (appVoice()) return; // o app não precisa liberar a voz
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.getVoices(); // começa a carregar as vozes
    synth.cancel();
    synth.resume();
    synth.speak(utter(synth, text));
  } catch {
    /* sem voz */
  }
}

/** Fala o texto em português, se o aparelho tiver voz. Repete uma vez, como nos painéis de senha. */
function speak(text: string) {
  const app = appVoice();
  if (app) {
    try {
      app.speak(text);
      return;
    } catch {
      /* cai na voz do navegador */
    }
  }
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const go = () => {
      synth.cancel();
      synth.resume(); // o Chrome às vezes "trava" a voz depois de muito tempo parado
      synth.speak(utter(synth, text));
      synth.speak(utter(synth, text));
    };
    if (synth.getVoices().length > 0) return go();
    // Vozes ainda carregando: espera um pouco, mas não deixa de falar.
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      go();
    };
    synth.addEventListener?.('voiceschanged', once, { once: true } as AddEventListenerOptions);
    window.setTimeout(once, 800);
  } catch {
    /* sem voz: fica só o som e o visual */
  }
}

/** Ícone simples do tempo (sol, lua, nuvem, chuva, trovoada, neblina). */
function WeatherIcon({ kind }: { kind: WeatherKind }) {
  const sun = (
    <g>
      <circle cx="12" cy="12" r="4.2" fill="#f5b83d" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <line key={a} x1="12" y1="3" x2="12" y2="5.2" stroke="#f5b83d" strokeWidth="1.6" strokeLinecap="round" transform={`rotate(${a} 12 12)`} />
      ))}
    </g>
  );
  const cloud = (fill: string, dx = 0, dy = 0) => (
    <path transform={`translate(${dx} ${dy})`} d="M7 19h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.4A3.3 3.3 0 0 0 7 19z" fill={fill} />
  );
  let body;
  if (kind === 'sun') body = sun;
  else if (kind === 'moon') body = <path d="M15.5 3.5a8.5 8.5 0 1 0 5 15 7 7 0 0 1-5-15z" fill="#e8e3d6" />;
  else if (kind === 'partly') body = (<g><g transform="translate(-3 -3) scale(0.85)">{sun}</g>{cloud('#e8edf5', 1, 1)}</g>);
  else if (kind === 'cloud') body = cloud('#cfd6e3');
  else if (kind === 'fog') body = (<g stroke="#cfd6e3" strokeWidth="1.8" strokeLinecap="round"><line x1="4" y1="9" x2="20" y2="9" /><line x1="6" y1="13" x2="18" y2="13" /><line x1="4" y1="17" x2="20" y2="17" /></g>);
  else if (kind === 'storm') body = (<g>{cloud('#aab4c6', 0, -3)}<path d="M12 15l-2.5 4h2.5l-1.5 4 4.5-5.5h-2.5l1.5-2.5z" fill="#f5b83d" /></g>);
  else body = (<g>{cloud('#cfd6e3', 0, -3)}<g stroke="#6fb3ff" strokeWidth="1.6" strokeLinecap="round"><line x1="9" y1="18.5" x2="8" y2="21" /><line x1="13" y1="18.5" x2="12" y2="21" /><line x1="17" y1="18.5" x2="16" y2="21" /></g></g>);
  return (
    <svg viewBox="0 0 24 24" className="size-[calc(var(--u)*5.6)] shrink-0" aria-hidden="true" data-testid="tv-weather-icon">
      {body}
    </svg>
  );
}
