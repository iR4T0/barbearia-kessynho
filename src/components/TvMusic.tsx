import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { loadYoutubeApi, parseYoutube, type YtPlayer } from '../lib/youtube';

export interface TvMusicHandle {
  /** Pausa para chamar a senha. */
  duck(): void;
  /** Volta a tocar depois da chamada (se estava tocando). */
  resume(): void;
  /** Começa a tocar (precisa vir depois de um toque/tecla, por causa do navegador). */
  start(): void;
}

const PLAYING = 1;

/** Player do YouTube no cantinho da TV. */
export const TvMusic = forwardRef<TvMusicHandle, { url: string; className?: string }>(function TvMusic({ url, className = '' }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<YtPlayer | null>(null);
  const wasPlaying = useRef(false);
  const wantPlay = useRef(false);
  const [failed, setFailed] = useState(false);
  const src = parseYoutube(url);
  const key = src ? `${src.videoId ?? ''}|${src.listId ?? ''}` : '';

  useImperativeHandle(ref, () => ({
    duck() {
      const p = player.current;
      try {
        wasPlaying.current = !!p && p.getPlayerState() === PLAYING;
        if (wasPlaying.current) p?.pauseVideo();
      } catch {
        wasPlaying.current = false;
      }
    },
    resume() {
      if (!wasPlaying.current) return;
      wasPlaying.current = false;
      try {
        player.current?.playVideo();
      } catch {
        /* ignora */
      }
    },
    start() {
      wantPlay.current = true;
      try {
        player.current?.playVideo();
      } catch {
        /* ainda carregando: toca quando ficar pronto */
      }
    },
  }));

  useEffect(() => {
    if (!src || !box.current) return;
    let cancelled = false;
    const host = document.createElement('div');
    box.current.appendChild(host);
    loadYoutubeApi()
      .then((YT) => {
        if (cancelled) return;
        const playerVars: Record<string, unknown> = {
          autoplay: 1,
          controls: 0,
          rel: 0,
          playsinline: 1,
          modestbranding: 1,
          disablekb: 1,
          loop: 1,
        };
        if (src.listId) {
          playerVars.listType = 'playlist';
          playerVars.list = src.listId;
        } else if (src.videoId) {
          playerVars.playlist = src.videoId; // necessário para repetir um vídeo só
        }
        player.current = new YT.Player(host, {
          width: '100%',
          height: '100%',
          videoId: src.videoId ?? undefined,
          playerVars,
          events: {
            onReady: () => {
              if (wantPlay.current) player.current?.playVideo();
            },
            onError: () => setFailed(true),
          },
        });
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      try {
        player.current?.destroy();
      } catch {
        /* ignora */
      }
      player.current = null;
      host.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!src) return null;
  return (
    <div className={`overflow-hidden rounded-[1.6vh] bg-black ${className}`} data-testid="tv-music">
      {failed ? (
        <p className="grid h-full place-items-center px-[1vw] text-center text-[2vh] text-cream/50">Não foi possível tocar a música.</p>
      ) : null}
      <div ref={box} className={`size-full ${failed ? 'hidden' : ''}`} />
    </div>
  );
});
