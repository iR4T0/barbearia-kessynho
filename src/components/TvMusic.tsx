import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { loadYoutubeApi, parseYoutube, type YtPlayer } from '../lib/youtube';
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

interface Props {
  /** Link fixo dos Ajustes (playlist ou vídeo), usado quando a fila do painel está vazia. */
  url?: string | null;
  /** Fila controlada pelo painel do barbeiro. */
  music?: MusicState | null;
  /** A música atual acabou (ou não pôde tocar): a TV pede a próxima. */
  onEnded?: (version: number) => void;
  /** O navegador já liberou o som (alguém apertou OK/tocou na tela). */
  unlocked?: boolean;
  className?: string;
}

/** Player do YouTube no cantinho da TV. */
export const TvMusic = forwardRef<TvMusicHandle, Props>(function TvMusic({ url, music, onEnded, unlocked: unlockedProp = false, className = '' }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<YtPlayer | null>(null);
  const ready = useRef(false);
  const loadedId = useRef<string | null>(null);
  const wasPlaying = useRef(false);
  const unlocked = useRef(unlockedProp);
  if (unlockedProp) unlocked.current = true;
  const ducked = useRef(false);
  const [failed, setFailed] = useState(false);

  const controlled = !!music && music.queue.length > 0;
  const current = controlled ? (music.queue[music.idx] ?? music.queue[0]) : null;
  const legacy = controlled ? null : parseYoutube(url);
  const mode = controlled ? 'fila' : legacy ? `link|${legacy.videoId ?? ''}|${legacy.listId ?? ''}` : '';

  // Valores atuais para os callbacks do player (que são criados uma vez só).
  const live = useRef({ music, onEnded, controlled });
  live.current = { music, onEnded, controlled };

  const shouldPlay = () => unlocked.current && !ducked.current && (live.current.controlled ? !!live.current.music?.playing : true);

  useImperativeHandle(ref, () => ({
    duck() {
      ducked.current = true;
      try {
        wasPlaying.current = player.current?.getPlayerState() === PLAYING;
        player.current?.pauseVideo();
      } catch {
        wasPlaying.current = false;
      }
    },
    resume() {
      ducked.current = false;
      const again = live.current.controlled ? !!live.current.music?.playing : wasPlaying.current;
      wasPlaying.current = false;
      if (again) safe(() => player.current?.playVideo());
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
    box.current.appendChild(host);
    loadYoutubeApi()
      .then((YT) => {
        if (cancelled) return;
        const playerVars: Record<string, unknown> = { autoplay: 0, controls: 0, rel: 0, playsinline: 1, modestbranding: 1, disablekb: 1 };
        let videoId: string | undefined;
        if (live.current.controlled) {
          const m = live.current.music as MusicState;
          videoId = (m.queue[m.idx] ?? m.queue[0])?.id;
          loadedId.current = videoId ?? null;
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
              if (live.current.controlled && m) safe(() => player.current?.setVolume(m.volume));
              if (shouldPlay()) safe(() => player.current?.playVideo());
            },
            onStateChange: (e: { data: number }) => {
              if (e.data === ENDED && live.current.controlled && live.current.music) {
                live.current.onEnded?.(live.current.music.version);
              }
            },
            onError: () => {
              if (live.current.controlled && live.current.music) {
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
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Obedece o painel: troca de música, pausa/toca, volume.
  useEffect(() => {
    if (!controlled || !current || !ready.current || !player.current) return;
    const p = player.current;
    if (loadedId.current !== current.id) {
      loadedId.current = current.id;
      safe(() => (shouldPlay() ? p.loadVideoById(current.id) : p.cueVideoById(current.id)));
    } else if (shouldPlay()) {
      safe(() => p.playVideo()); // inclui recomeçar a mesma música quando a fila tem uma só
    } else if (!music?.playing) {
      safe(() => p.pauseVideo());
    }
    safe(() => p.setVolume(music?.volume ?? 80));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlled, current?.id, current?.key, music?.playing, music?.volume, music?.version]);

  if (!mode) return null;
  return (
    <div className={className} data-testid="tv-music">
      <div className="relative aspect-video overflow-hidden rounded-[1.6vh] bg-black">
        {failed ? (
          <p className="absolute inset-0 grid place-items-center px-[1vw] text-center text-[2vh] text-cream/50">Não foi possível tocar a música.</p>
        ) : null}
        <div ref={box} className={`absolute inset-0 ${failed ? 'hidden' : ''}`} />
      </div>
      {current ? (
        <p className="mt-[1vh] truncate text-[2.2vh] text-cream/70" data-testid="tv-music-title">
          {music?.playing ? 'Tocando' : 'Pausada'}: <span className="text-cream">{current.title}</span>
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
