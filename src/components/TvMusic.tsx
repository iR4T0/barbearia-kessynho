import { tvGet, tvSet } from '../lib/tvStore';
import { type ReactNode, forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { loadYoutubeApi, parseYoutube, radioList, type YtPlayer } from '../lib/youtube';
import type { MusicState } from '../lib/types';

export interface TvMusicHandle {
  /** Pausa para chamar a senha. */
  duck(): void;
  /** Volta a tocar depois da chamada (se devia estar tocando). */
  resume(): void;
  /** Começa a tocar (precisa vir depois de um toque/tecla, por causa do navegador). */
  start(): void;
}

const ENDED = 0;
const PLAYING = 1;

/** Onde a música parou, para continuar dali quando a página recarrega. */
const POS_KEY = 'tv-music-pos';
const POS_MAX_AGE = 6 * 60 * 60 * 1000;
interface SavedPos {
  /** O que o barbeiro pôs para tocar (muda quando ele escolhe outra). */
  seed: string;
  /** Vídeo que estava tocando de verdade (no rádio, o YouTube escolhe). */
  vid: string;
  index: number;
  t: number;
  at: number;
  /** Lista exata que o YouTube estava tocando (no rádio, o Mix muda a cada vez que abre). */
  list?: string[];
}
function readPos(seed: string): SavedPos | null {
  try {
    const v = JSON.parse(tvGet(POS_KEY) ?? 'null') as SavedPos | null;
    if (!v || v.seed !== seed || !v.vid || Date.now() - v.at > POS_MAX_AGE) return null;
    return v;
  } catch {
    return null;
  }
}
function writePos(v: SavedPos) {
  // Guarda da música atual em diante (até 50), para caber também no cookie.
  const list = v.list && v.list[v.index] === v.vid ? v.list.slice(v.index, v.index + 50) : undefined;
  tvSet(POS_KEY, JSON.stringify({ ...v, list, index: list ? 0 : v.index }));
}

interface Props {
  /** Link fixo dos Ajustes (playlist ou vídeo), usado quando a fila do painel está vazia. */
  url?: string | null;
  /** Fila controlada pelo painel do barbeiro. */
  music?: MusicState | null;
  /** A música atual acabou (ou não pôde tocar): a TV pede a próxima. */
  onEnded?: (version: number) => void;
  /** Botões por cima do vídeo (Voltar, Pausar, Pular), usados com o controle da TV. */
  controls?: ReactNode;
  /** O navegador já liberou o som (alguém apertou OK/tocou na tela). */
  unlocked?: boolean;
  /** Vídeo grande na tela (em vez do cantinho). */
  big?: boolean;
  className?: string;
}

/** Player do YouTube no cantinho da TV. */
export const TvMusic = forwardRef<TvMusicHandle, Props>(function TvMusic({ url, music, onEnded, controls, unlocked: unlockedProp = false, big = false, className = '' }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<YtPlayer | null>(null);
  const ready = useRef(false);
  const loadedId = useRef<string | null>(null);
  const unlocked = useRef(unlockedProp);
  if (unlockedProp) unlocked.current = true;
  const ducked = useRef(false);
  const [failed, setFailed] = useState(false);
  /** Título do que está tocando de verdade (no rádio, o YouTube escolhe). */
  const [nowTitle, setNowTitle] = useState<string | null>(null);
  /** O rádio desta música não abriu: toca só ela. */
  const radioOff = useRef<string | null>(null);
  const seenSkip = useRef<number | null>(null);
  const seenBack = useRef<number | null>(null);
  /** Trocar este número recria o player (igual recarregar a página), quando a troca de música não pegou. */
  const [gen, setGen] = useState(0);
  const watch = useRef(0);
  /** Rádio que deixou de ser rádio (barbeiro pôs outra na fila): posição no Mix quando isso aconteceu. */
  const radioStopIdx = useRef<number | null>(null);

  const controlled = !!music && music.queue.length > 0;
  const current = controlled ? (music.queue[music.idx] ?? music.queue[0]) : null;
  const legacy = controlled ? null : parseYoutube(url);
  // Rádio só na última da fila: as que o barbeiro pôs na fila tocam antes.
  const radio = !!current?.radio && !!music && music.idx >= music.queue.length - 1;
  /** Chave do que está carregado: vídeo + se é rádio. */
  const keyOf = (id: string, r: boolean) => `${id}|${r && radioOff.current !== id ? 'radio' : 'one'}`;
  const mode = controlled ? 'fila' : legacy ? `link|${legacy.videoId ?? ''}|${legacy.listId ?? ''}` : '';

  // Valores atuais para os callbacks do player (que são criados uma vez só).
  const seed = controlled ? (current ? `fila|${current.id}|${current.key}` : '') : mode;
  const live = useRef({ music, onEnded, controlled, current, radio, seed });
  live.current = { music, onEnded, controlled, current, radio, seed };

  /** Sem legenda na TV: o YouTube às vezes liga sozinho (preferência do aparelho ou do vídeo). */
  const hideCaptions = () => {
    const p = player.current as unknown as { unloadModule?: (m: string) => void; setOption?: (m: string, k: string, v: unknown) => void } | null;
    try {
      p?.setOption?.('captions', 'track', {});
      p?.unloadModule?.('captions');
      p?.unloadModule?.('cc');
    } catch {
      /* player sem esse recurso */
    }
  };

  const readTitle = () => {
    if (!live.current.radio) return setNowTitle(null);
    try {
      setNowTitle(player.current?.getVideoData?.()?.title || null);
    } catch {
      /* sem título */
    }
  };

  /** Toca a música atual: no rádio, a lista "Mix" do YouTube a partir dela. */
  const loadCurrent = (p: YtPlayer, id: string, r: boolean, play: boolean) => {
    loadedId.current = keyOf(id, r);
    radioStopIdx.current = null;
    setNowTitle(null);
    // Confere se a música trocou mesmo. Em alguns aparelhos o YouTube ignora a troca;
    // aí o player é recriado, como se a página tivesse sido recarregada.
    window.clearTimeout(watch.current);
    if (play) {
      watch.current = window.setTimeout(() => {
        const q = player.current;
        if (!q || !shouldPlay() || live.current.current?.id !== id) return;
        const vid = safeGet(() => q.getVideoData?.()?.video_id);
        const st = safeGet(() => q.getPlayerState());
        // No rádio o YouTube pode já ter passado para a próxima do Mix: isso é a troca dando certo.
        const inMix = !!vid && vid !== id && (safeGet(() => q.getPlaylist()) ?? []).includes(id);
        if (inMix && (st === PLAYING || st === 3)) return;
        if (vid !== id || (st !== PLAYING && st !== 3)) setGen((g) => g + 1);
      }, 6000);
    }
    if (r && radioOff.current !== id) {
      const opts = { list: radioList(id), listType: 'playlist' as const, index: 0 };
      safe(() => (play ? p.loadPlaylist(opts) : p.cuePlaylist(opts)));
    } else {
      safe(() => (play ? p.loadVideoById(id) : p.cueVideoById(id)));
    }
  };

  /** No rádio, a música acabou ou deu erro: segue o Mix; se não houver mais, avisa o painel. */
  const radioNext = (error: boolean) => {
    const p = player.current;
    const cur = live.current.current;
    if (!p || !cur) return false;
    let list: string[] | null = null;
    let index = -1;
    try {
      list = p.getPlaylist();
      index = p.getPlaylistIndex();
    } catch {
      list = null;
    }
    if (list && list.length > 1 && index >= 0 && index < list.length - 1) {
      if (error) safe(() => p.nextVideo());
      return true; // o próprio YouTube segue para a próxima
    }
    if (!error && list && list.length > 1) {
      // O Mix acabou: começa outro a partir da última que tocou, para o rádio nunca parar.
      const last = safeGet(() => p.getVideoData?.()?.video_id) || list[list.length - 1];
      if (last && last !== cur.id) {
        safe(() => p.loadPlaylist({ list: radioList(last), listType: 'playlist', index: 0 }));
        return true;
      }
    }
    if (error && radioOff.current !== cur.id && (!list || list.length <= 1)) {
      // O Mix não abriu: toca só a música escolhida.
      radioOff.current = cur.id;
      loadCurrent(p, cur.id, true, shouldPlay());
      return true;
    }
    return false;
  };

  const shouldPlay = () => unlocked.current && (live.current.controlled ? !!live.current.music?.playing : true);
  /** Volume certo agora: na chamada a música fica baixinha, para a voz e o toque aparecerem. */
  const volNow = () => {
    const v = live.current.controlled ? (live.current.music?.volume ?? 80) : 80;
    return ducked.current ? Math.max(3, Math.round(v * 0.12)) : v;
  };

  /** Página recarregou: continua da música (e do ponto) em que estava, em vez de voltar à primeira. */
  /** Depois de recarregar: confere, quando começar a tocar, se voltou no segundo certo. */
  const restoring = useRef<{ vid: string; t: number } | null>(null);
  const restore = () => {
    const p = player.current;
    const pos = readPos(live.current.seed);
    if (!p || !pos) return false;
    const play = shouldPlay();
    const t = Math.max(0, Math.floor(pos.t));
    const cur = live.current.current;
    if (live.current.controlled && cur) {
      if (pos.vid === cur.id) {
        restoring.current = { vid: pos.vid, t };
        if (t > 3) safe(() => p.seekTo?.(t, true));
      } else if (live.current.radio && radioOff.current !== cur.id) {
        // Rádio: volta para a mesma lista do Mix, na mesma música e no mesmo segundo.
        restoring.current = { vid: pos.vid, t };
        const list = pos.list && pos.list[pos.index] === pos.vid ? pos.list : null;
        if (list) safe(() => (play ? p.loadPlaylist(list, pos.index, t) : p.cuePlaylist(list, pos.index, t)));
        else {
          const opts = { list: radioList(pos.vid), listType: 'playlist' as const, index: 0, startSeconds: t };
          safe(() => (play ? p.loadPlaylist(opts) : p.cuePlaylist(opts)));
        }
        return true;
      } else {
        return false;
      }
    } else if (legacy?.listId) {
      const opts = { list: legacy.listId, listType: 'playlist' as const, index: Math.max(0, pos.index), startSeconds: t };
      safe(() => (play ? p.loadPlaylist(opts) : p.cuePlaylist(opts)));
      return true;
    } else if (legacy?.videoId && pos.vid === legacy.videoId && t > 3) {
      safe(() => p.seekTo?.(t, true));
    }
    if (play) safe(() => p.playVideo());
    return true;
  };

  // Guarda a posição a cada poucos segundos enquanto toca, e na hora de recarregar/fechar a página.
  useEffect(() => {
    const save = (force: boolean) => {
      const p = player.current;
      if (!p || !ready.current || !live.current.seed) return;
      const st = safeGet(() => p.getPlayerState());
      // Ao sair, guarda também se estiver pausada; vídeo ainda carregando (sem posição) não apaga o que já estava guardado.
      if (st !== PLAYING && !(force && st === 2)) return;
      const vid = safeGet(() => p.getVideoData?.()?.video_id);
      if (!vid) return;
      writePos({
        seed: live.current.seed,
        vid,
        index: safeGet(() => p.getPlaylistIndex()) ?? 0,
        t: safeGet(() => p.getCurrentTime?.()) ?? 0,
        at: Date.now(),
        list: (safeGet(() => p.getPlaylist()) ?? undefined)?.slice(0, 200),
      });
    };
    const id = window.setInterval(() => save(false), 3000);
    const onLeave = () => save(true);
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, []);

  useImperativeHandle(ref, () => ({
    // Chamada: abaixa a música (não para), e depois volta ao volume de antes.
    duck() {
      ducked.current = true;
      safe(() => player.current?.setVolume(volNow()));
    },
    resume() {
      ducked.current = false;
      safe(() => player.current?.setVolume(volNow()));
    },
    start() {
      unlocked.current = true;
      if (shouldPlay()) safe(() => player.current?.playVideo());
    },
  }));

  // Cria o player quando muda o modo (fila do painel x link fixo).
  useEffect(() => {
    if (!mode || !box.current) return;
    let cancelled = false;
    setFailed(false);
    ready.current = false;
    loadedId.current = null;
    const host = document.createElement('div');
    const holder = box.current;
    holder.appendChild(host);
    loadYoutubeApi()
      .then((YT) => {
        if (cancelled) return;
        const playerVars: Record<string, unknown> = { autoplay: 0, controls: 0, rel: 0, playsinline: 1, modestbranding: 1, disablekb: 1, cc_load_policy: 0, iv_load_policy: 3, hl: 'pt-BR' };
        let videoId: string | undefined;
        if (live.current.controlled) {
          const m = live.current.music as MusicState;
          const first = m.queue[m.idx] ?? m.queue[0];
          videoId = first?.id;
          if (first) {
            loadedId.current = keyOf(first.id, !!first.radio && m.idx >= m.queue.length - 1);
            if (first.radio && m.idx >= m.queue.length - 1 && radioOff.current !== first.id) {
              playerVars.listType = 'playlist';
              playerVars.list = radioList(first.id);
            }
          }
        } else if (legacy) {
          playerVars.loop = 1;
          if (legacy.listId) {
            playerVars.listType = 'playlist';
            playerVars.list = legacy.listId;
          } else if (legacy.videoId) {
            playerVars.playlist = legacy.videoId; // necessário para repetir um vídeo só
          }
          videoId = legacy.videoId ?? undefined;
        }
        player.current = new YT.Player(host, {
          width: '100%',
          height: '100%',
          videoId,
          playerVars,
          events: {
            onReady: () => {
              ready.current = true;
              const m = live.current.music;
              if (live.current.controlled && m) safe(() => player.current?.setVolume(volNow()));
              if (restore()) return;
              if (shouldPlay()) safe(() => player.current?.playVideo());
            },
            onStateChange: (e: { data: number }) => {
              if (e.data === PLAYING) {
                readTitle();
                hideCaptions();
                const r = restoring.current;
                if (r) {
                  restoring.current = null;
                  const q = player.current;
                  const vid = safeGet(() => q?.getVideoData?.()?.video_id);
                  const now = safeGet(() => q?.getCurrentTime?.()) ?? 0;
                  // Alguns aparelhos ignoram o "começar no segundo X": pula para lá.
                  if (q && vid === r.vid && r.t > 5 && Math.abs(now - r.t) > 8) safe(() => q.seekTo?.(r.t, true));
                }
              }
              const stop = radioStopIdx.current;
              if (stop !== null && !live.current.radio && live.current.controlled && live.current.music) {
                const idx = safeGet(() => player.current?.getPlaylistIndex()) ?? stop;
                if (idx > stop || e.data === ENDED) {
                  radioStopIdx.current = null;
                  loadedId.current = null;
                  safe(() => player.current?.pauseVideo());
                  live.current.onEnded?.(live.current.music.version);
                  return;
                }
              }
              if (e.data === ENDED && live.current.controlled && live.current.music) {
                if (live.current.radio && radioNext(false)) return;
                loadedId.current = null; // a próxima da fila carrega de novo, mesmo se for a mesma
                live.current.onEnded?.(live.current.music.version);
              }
            },
            onError: () => {
              if (live.current.controlled && live.current.music) {
                if (live.current.radio && radioNext(true)) return;
                // Vídeo que não deixa tocar fora do YouTube: pula para o próximo.
                live.current.onEnded?.(live.current.music.version);
              } else {
                setFailed(true);
              }
            },
          },
        });
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      safe(() => player.current?.destroy());
      player.current = null;
      ready.current = false;
      host.remove();
      // O YouTube troca o host pelo iframe: limpa o que sobrou para não ficar dois players.
      holder.replaceChildren();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, gen]);

  useEffect(() => () => window.clearTimeout(watch.current), []);

  // Barbeiro pôs outra música na fila durante o rádio: a sugerida que está tocando vai até o fim e depois vem a da fila.
  useEffect(() => {
    if (radio || !loadedId.current?.endsWith('|radio')) {
      radioStopIdx.current = null;
      return;
    }
    radioStopIdx.current = safeGet(() => player.current?.getPlaylistIndex()) ?? 0;
  }, [radio]);

  // Obedece o painel: troca de música, pausa/toca, volume.
  useEffect(() => {
    if (!controlled || !current || !ready.current || !player.current) return;
    const p = player.current;
    // Só recarrega se a música mudou (pôr outra na fila não reinicia a que está tocando).
    if (loadedId.current?.split('|')[0] !== current.id) {
      loadCurrent(p, current.id, radio, shouldPlay());
    } else if (shouldPlay()) {
      safe(() => p.playVideo()); // inclui recomeçar a mesma música quando a fila tem uma só
    } else if (!music?.playing) {
      safe(() => p.pauseVideo());
    }
    safe(() => p.setVolume(volNow()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlled, current?.id, current?.key, radio, music?.playing, music?.volume, music?.version]);

  // Rádio: "Próxima" e "Anterior" do painel andam dentro do Mix do YouTube.
  const skip = music?.skip_seq ?? 0;
  const back = music?.back_seq ?? 0;
  useEffect(() => {
    const p = player.current;
    const fresh = seenSkip.current === null;
    const skipped = !fresh && skip > (seenSkip.current ?? 0);
    const backed = !fresh && back > (seenBack.current ?? 0);
    seenSkip.current = skip;
    seenBack.current = back;
    if (!p || !ready.current || !controlled || !radio) return;
    if (skipped) {
      let hasNext = false;
      try {
        const list = p.getPlaylist();
        hasNext = !!list && p.getPlaylistIndex() < list.length - 1;
      } catch {
        hasNext = false;
      }
      if (hasNext) safe(() => p.nextVideo());
      else live.current.onEnded?.(music?.version ?? 0);
    } else if (backed) {
      safe(() => p.previousVideo());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skip, back]);

  if (!mode) return null;
  return (
    <div className={className} data-testid="tv-music">
      <div className={`relative aspect-video overflow-hidden bg-black ${big ? 'rounded-[calc(var(--u)*2.4)]' : 'rounded-[calc(var(--u)*1.6)]'}`}>
        {failed ? (
          <p className="absolute inset-0 grid place-items-center px-[1vw] text-center text-[length:calc(var(--u)*2)] text-cream/50">Não foi possível tocar a música.</p>
        ) : null}
        <div ref={box} className={`absolute inset-0 ${failed ? 'hidden' : ''}`} />
        {/* Capa transparente: o vídeo não recebe o mouse, então a setinha some também em cima dele. */}
        <div className="absolute inset-0" aria-hidden="true" data-testid="tv-music-cover" />
        {controls}
      </div>
      {current ? (
        <p className={`mt-[calc(var(--u)*1)] truncate text-cream/70 ${big ? 'text-[length:calc(var(--u)*2.8)]' : 'text-[length:calc(var(--u)*2.2)]'}`} data-testid="tv-music-title">
          {music?.playing ? 'Tocando' : 'Pausada'}: <span className="text-cream">{(radio && nowTitle) || current.title}</span>
        </p>
      ) : null}
    </div>
  );
});

function safe(fn: () => void) {
  try {
    fn();
  } catch {
    /* player ainda carregando ou removido */
  }
}

function safeGet<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}
