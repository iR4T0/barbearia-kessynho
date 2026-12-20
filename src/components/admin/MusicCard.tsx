import { rememberSearch, useSuggestions } from '../../lib/suggest';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { adminMusic, getPublicQueue, type MusicAction } from '../../lib/api';
import { friendlyMessage } from '../../lib/errors';
import { parseYoutube, playlistVideos, searchYoutube, videoInfo, type YoutubeResult } from '../../lib/youtube';
import type { MusicItem, MusicState } from '../../lib/types';
import { Button } from '../Button';
import { useToast } from '../Toast';
import { Card, inputClass, StatusDot } from '../ui';

const thumb = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** Controle da música da TV: pesquisar, tocar, fila, pular, pausar e volume. */
export function MusicCard({ shopId, slug, apiKey, onOpenSettings }: { shopId: string; slug: string; apiKey: string | null; onOpenSettings: () => void }) {
  const toast = useToast();
  const [state, setState] = useState<MusicState | null>(null);
  const [query, setQuery] = useState('');
  const [typing, setTyping] = useState(false);
  const suggestions = useSuggestions(query, typing && !!apiKey && !parseYoutube(query));
  const [results, setResults] = useState<YoutubeResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showQueue, setShowQueue] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await getPublicQueue(slug);
      if (r.found && r.tv?.music) setState(r.tv.music);
    } catch {
      /* tenta de novo no próximo ciclo */
    }
  }, [slug]);

  // A TV passa para a próxima sozinha: acompanha de tempos em tempos.
  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 8000);
    return () => window.clearInterval(id);
  }, [load]);

  async function send(key: string, action: MusicAction, payload: Record<string, unknown> = {}, ok?: string) {
    if (busy) return;
    setBusy(key);
    try {
      setState(await adminMusic(shopId, action, payload));
      if (ok) toast.show(ok, 'success');
    } catch (e) {
      toast.show(friendlyMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  }

  const add = (r: YoutubeResult, playNow: boolean) =>
    send(`add-${r.id}-${playNow}`, 'add', { item: { id: r.id, title: r.title, channel: r.channel }, play_now: playNow }, playNow ? 'Tocando na TV. Pode levar uns segundos.' : 'Na fila. Toca quando acabar a que está tocando.');

  async function submit(e: FormEvent | null, picked?: string) {
    e?.preventDefault();
    if (picked) setQuery(picked);
    setTyping(false);
    const q = (picked ?? query).trim();
    if (!q || searching) return;
    const link = parseYoutube(q);
    setSearching(true);
    try {
      if (link) {
        if (link.listId && !link.videoId) {
          if (!apiKey) throw new Error('Para adicionar uma playlist inteira, coloque a chave do YouTube nos Ajustes.');
          const list = await playlistVideos(apiKey, link.listId);
          if (!list.length) throw new Error('Não achei músicas nessa playlist.');
          for (const r of list) await adminMusic(shopId, 'add', { item: { id: r.id, title: r.title, channel: r.channel } });
          await load();
          toast.show(`${list.length} músicas na fila.`, 'success');
        } else if (link.videoId) {
          const info = apiKey ? await videoInfo(apiKey, link.videoId).catch(() => null) : null;
          await add(info ?? { id: link.videoId, title: 'Música do YouTube', channel: '', thumb: thumb(link.videoId) }, false);
        }
        setQuery('');
        setResults(null);
      } else {
        if (!apiKey) throw new Error('Para pesquisar pelo nome, coloque a chave do YouTube nos Ajustes. Sem ela, cole o link da música.');
        setResults(await searchYoutube(apiKey, q));
        rememberSearch(q);
      }
    } catch (err) {
      toast.show(err instanceof Error && !('code' in err) ? err.message : friendlyMessage(err), 'error');
    } finally {
      setSearching(false);
    }
  }

  const queue = state?.queue ?? [];
  const current: MusicItem | null = queue[state?.idx ?? 0] ?? null;
  // Última da fila com rádio: o YouTube escolhe as próximas, e os botões andam dentro do rádio.
  const radio = !!current?.radio && (state?.idx ?? 0) >= queue.length - 1;

  return (
    <Card flat>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-cream">Música na TV</h2>
        {current ? (
          <StatusDot testId="music-status" tone={state?.playing ? 'ok' : 'off'}>
            {state?.playing ? 'Tocando' : 'Pausada'}
          </StatusDot>
        ) : null}
      </div>

      {current ? (
        <div className="mt-3 flex items-center gap-3" data-testid="music-current">
          <img src={thumb(current.id)} alt="" className="h-14 w-24 shrink-0 rounded-lg bg-black object-cover" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-cream">{current.title}</p>
            {current.channel ? <p className="truncate text-sm text-cream/60">{current.channel}</p> : null}
          </div>
        </div>
      ) : null}
      {current && radio ? (
        <p className="mt-2 text-xs text-cream/50" data-testid="music-radio">
          Depois, o YouTube segue com parecidas.
        </p>
      ) : null}
      {!current ? <p className="mt-1 text-sm text-cream/60">Pesquise uma música ou cole o link do YouTube.</p> : null}

      {current ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="dark" size="sm" disabled={!!busy} onClick={() => void send('prev', radio ? 'back' : 'prev')} aria-label="Música anterior">
            Anterior
          </Button>
          {state?.playing ? (
            <Button size="sm" loading={busy === 'pause'} disabled={!!busy} onClick={() => void send('pause', 'pause')}>
              Pausar
            </Button>
          ) : (
            <Button size="sm" loading={busy === 'resume'} disabled={!!busy} onClick={() => void send('resume', 'resume')}>
              Tocar
            </Button>
          )}
          <Button variant="dark" size="sm" disabled={!!busy} onClick={() => void send('next', radio ? 'skip' : 'next')} aria-label="Próxima música">
            Próxima
          </Button>
          <div className="ml-auto flex items-center gap-1" aria-label="Volume da TV">
            <Button variant="ghost" size="sm" disabled={!!busy || (state?.volume ?? 0) <= 0} onClick={() => void send('vol', 'volume', { value: Math.max(0, (state?.volume ?? 80) - 10) })} aria-label="Diminuir volume">
              −
            </Button>
            <span className="w-12 text-center text-sm tabular-nums text-cream/80" data-testid="music-volume">
              {state?.volume ?? 80}%
            </span>
            <Button variant="ghost" size="sm" disabled={!!busy || (state?.volume ?? 100) >= 100} onClick={() => void send('vol', 'volume', { value: Math.min(100, (state?.volume ?? 80) + 10) })} aria-label="Aumentar volume">
              +
            </Button>
          </div>
        </div>
      ) : null}

      <form onSubmit={(e) => void submit(e)} className="relative mt-4 flex gap-2">
        <label htmlFor="music-search" className="sr-only">
          Pesquisar no YouTube ou colar link
        </label>
        <input
          id="music-search"
          className={inputClass}
          placeholder={apiKey ? 'Pesquisar música ou colar link' : 'Colar link do YouTube'}
          value={query}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value);
            setTyping(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setTyping(false);
          }}
        />
        {typing && suggestions.length > 0 ? (
          <ul className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-xl border border-white/10 bg-graphite-800 shadow-xl" data-testid="music-suggestions">
            {suggestions.map((sg) => (
              <li key={sg}>
                <button type="button" className="block w-full px-3 py-2.5 text-left text-sm text-cream/90 hover:bg-white/8" onClick={() => void submit(null, sg)}>
                  {sg}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <Button type="submit" variant="dark" loading={searching} disabled={!query.trim()}>
          {query.trim() && parseYoutube(query) ? 'Adicionar' : 'Buscar'}
        </Button>
      </form>
      {!apiKey ? (
        <p className="mt-1.5 text-xs text-cream/55">
          Para pesquisar pelo nome, coloque a chave do YouTube em{' '}
          <button type="button" aria-label="Abrir os Ajustes" className="underline underline-offset-2 hover:text-cream" onClick={onOpenSettings}>
            Ajustes
          </button>
          .
        </p>
      ) : null}

      {results ? (
        <div className="mt-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-cream/80">{results.length ? 'Resultados' : 'Nada encontrado.'}</p>
            <button type="button" className="min-h-9 px-2 text-sm text-cream/60 hover:text-cream" onClick={() => setResults(null)}>
              Fechar
            </button>
          </div>
          <ul className="mt-1 divide-y divide-white/8" data-testid="music-results">
            {results.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2.5">
                <img src={r.thumb} alt="" className="h-12 w-20 shrink-0 rounded-md bg-black object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-semibold leading-snug text-cream">{r.title}</p>
                  <p className="truncate text-xs text-cream/55">{r.channel}</p>
                </div>
                <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                  <Button size="sm" disabled={!!busy} onClick={() => void add(r, true)}>
                    Tocar agora
                  </Button>
                  <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void add(r, false)}>
                    Depois desta
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {queue.length > 0 ? (
        <div className="mt-4 border-t border-white/8 pt-3">
          <button
            type="button"
            className="flex min-h-10 w-full items-center justify-between text-sm font-semibold text-cream/80"
            aria-expanded={showQueue}
            onClick={() => setShowQueue((v) => !v)}
          >
            <span>Fila de músicas ({queue.length})</span>
            <span aria-hidden="true">{showQueue ? '▴' : '▾'}</span>
          </button>
          {showQueue ? (
            <>
              <ol className="mt-1 divide-y divide-white/8" data-testid="music-queue">
                {queue.map((m, i) => (
                  <li key={m.key} className="flex items-center gap-3 py-2">
                    <span className={`w-6 text-right text-sm tabular-nums ${i === state?.idx ? 'font-bold text-gold-300' : 'text-cream/45'}`}>{i + 1}</span>
                    <p className={`min-w-0 flex-1 truncate text-sm ${i === state?.idx ? 'font-semibold text-cream' : 'text-cream/80'}`}>{m.title}</p>
                    {i !== state?.idx ? (
                      <button type="button" className="min-h-9 px-2 text-sm text-gold-300 hover:underline" disabled={!!busy} onClick={() => void send(`play-${i}`, 'play', { index: i })}>
                        Tocar
                      </button>
                    ) : null}
                    <button type="button" className="min-h-9 px-2 text-sm text-cream/55 hover:text-cream" disabled={!!busy} onClick={() => void send(`rm-${m.key}`, 'remove', { key: m.key })} aria-label={`Tirar ${m.title} da fila`}>
                      Tirar
                    </button>
                  </li>
                ))}
              </ol>
              <Button variant="ghost" size="sm" className="mt-2" disabled={!!busy} onClick={() => void send('clear', 'clear', {}, 'Fila de músicas limpa.')}>
                Limpar fila
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
