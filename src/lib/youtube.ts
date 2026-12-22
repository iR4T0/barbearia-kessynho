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
  loadVideoById(id: string): void;
  cueVideoById(id: string): void;
  loadPlaylist(opts: { list: string; listType: 'playlist'; index?: number; startSeconds?: number } | string[], index?: number, startSeconds?: number): void;
  cuePlaylist(opts: { list: string; listType: 'playlist'; index?: number; startSeconds?: number } | string[], index?: number, startSeconds?: number): void;
  seekTo?(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime?(): number;
  nextVideo(): void;
  previousVideo(): void;
  getPlaylist(): string[] | null;
  getPlaylistIndex(): number;
  getVideoData?(): { title?: string; video_id?: string };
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

// --- Busca (YouTube Data API v3, com a chave do próprio barbeiro) -----------

export interface YoutubeResult {
  id: string;
  title: string;
  channel: string;
  thumb: string;
}

const API = 'https://www.googleapis.com/youtube/v3';

/** O YouTube devolve títulos com entidades HTML (&amp;, &#39;...). */
function decode(s: string): string {
  const t = document.createElement('textarea');
  t.innerHTML = s;
  return t.value;
}

async function call<T>(path: string, params: Record<string, string>): Promise<T> {
  const r = await fetch(`${API}/${path}?${new URLSearchParams(params)}`);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const reason = body?.error?.errors?.[0]?.reason ?? '';
    throw new Error(
      reason === 'quotaExceeded' || reason === 'dailyLimitExceeded'
        ? 'A busca do YouTube chegou no limite de hoje. Amanhã volta, ou cole o link da música.'
        : r.status === 400 || r.status === 403
          ? 'A chave do YouTube não funcionou. Confira nos Ajustes.'
          : 'Não deu para pesquisar agora. Tente de novo.',
    );
  }
  return body as T;
}

interface Snippet {
  title: string;
  channelTitle: string;
  thumbnails?: { medium?: { url: string }; default?: { url: string } };
  resourceId?: { videoId?: string };
}

function toResult(id: string, sn: Snippet): YoutubeResult {
  return {
    id,
    title: decode(sn.title),
    channel: decode(sn.channelTitle ?? ''),
    thumb: sn.thumbnails?.medium?.url ?? sn.thumbnails?.default?.url ?? `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
  };
}

export async function searchYoutube(key: string, q: string): Promise<YoutubeResult[]> {
  const data = await call<{ items: { id: { videoId?: string }; snippet: Snippet }[] }>('search', {
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    maxResults: '12',
    regionCode: 'BR',
    relevanceLanguage: 'pt',
    q,
    key,
  });
  return data.items.filter((i) => i.id.videoId).map((i) => toResult(i.id.videoId as string, i.snippet));
}

export async function videoInfo(key: string, id: string): Promise<YoutubeResult | null> {
  const data = await call<{ items: { id: string; snippet: Snippet }[] }>('videos', { part: 'snippet', id, key });
  const it = data.items[0];
  return it ? toResult(it.id, it.snippet) : null;
}

export async function playlistVideos(key: string, list: string): Promise<YoutubeResult[]> {
  const data = await call<{ items: { snippet: Snippet }[] }>('playlistItems', { part: 'snippet', playlistId: list, maxResults: '50', key });
  return data.items
    .filter((i) => i.snippet.resourceId?.videoId && i.snippet.title !== 'Private video' && i.snippet.title !== 'Deleted video')
    .map((i) => toResult(i.snippet.resourceId?.videoId as string, i.snippet));
}

/** Lista "Mix" do YouTube a partir de um vídeo: o próprio YouTube escolhe as próximas. */
export const radioList = (videoId: string) => `RD${videoId}`;
