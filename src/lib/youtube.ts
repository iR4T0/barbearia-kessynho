// Música do YouTube na TV: leitura do link e carregamento da API oficial do player.

export interface YoutubeSource {
  videoId: string | null;
  listId: string | null;
}

const ID = /^[A-Za-z0-9_-]{6,64}$/;

/** Aceita links de vídeo, playlist, youtu.be, shorts, music.youtube.com. */
export function parseYoutube(raw: string | null | undefined): YoutubeSource | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let videoId: string | null = null;
  if (host === 'youtu.be') videoId = url.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com') {
    const m = url.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/);
    videoId = m?.[1] ?? url.searchParams.get('v');
  } else return null;
  const listId = url.searchParams.get('list');
  const v = videoId && ID.test(videoId) ? videoId : null;
  const l = listId && ID.test(listId) ? listId : null;
  return v || l ? { videoId: v, listId: l } : null;
}

/* Tipos mínimos da IFrame API do YouTube. */
export interface YtPlayer {
  playVideo(): void;
  pauseVideo(): void;
  getPlayerState(): number;
  setVolume(v: number): void;
  destroy(): void;
}
interface YtNamespace {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YtPlayer;
}
declare global {
  interface Window {
    YT?: YtNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YtNamespace> | null = null;

export function loadYoutubeApi(): Promise<YtNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (window.YT) resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => {
      apiPromise = null;
      reject(new Error('YT_LOAD_FAILED'));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}
