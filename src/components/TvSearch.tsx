import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { tvRemote } from '../lib/api';
import { friendlyMessage } from '../lib/errors';
import { rememberSearch, useSuggestions } from '../lib/suggest';
import { searchYoutube, type YoutubeResult } from '../lib/youtube';

const CODE_KEY = 'tv-remote-code';
const COLS = 4;

/** Teclas de "voltar" dos controles (Samsung, LG, Android TV) e do teclado. */
const BACK_KEYS = new Set(['Escape', 'GoBack', 'BrowserBack', 'Back']);
const BACK_CODES = new Set([461, 10009, 27]);

export function readCode(): string {
  try {
    return window.localStorage.getItem(CODE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveCode(code: string) {
  try {
    if (code) window.localStorage.setItem(CODE_KEY, code);
    else window.localStorage.removeItem(CODE_KEY);
  } catch {
    /* sem armazenamento: pede o código de novo da próxima vez */
  }
}

/**
 * Pesquisa de música na própria TV, feita para o controle remoto:
 * setas andam entre os campos e resultados, OK escolhe, Voltar fecha.
 * Na primeira vez pede o código da TV (fica no painel, em "Colocar na TV").
 */
export function TvSearch({ slug, radio, onClose, onChanged }: { slug: string; radio: boolean; onClose: () => void; onChanged: () => void }) {
  const [code, setCode] = useState(readCode);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [step, setStep] = useState<'checking' | 'code' | 'search'>(code ? 'checking' : 'code');
  const [codeInput, setCodeInput] = useState('');
  const [query, setQuery] = useState('');
  const [typing, setTyping] = useState(false);
  const suggestions = useSuggestions(query, typing && step === 'search');
  const [results, setResults] = useState<YoutubeResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // Código guardado: confere e já pega a chave de pesquisa.
  useEffect(() => {
    if (step !== 'checking') return;
    tvRemote<{ ok: boolean; youtube_api_key: string | null }>(slug, code, 'check')
      .then((r) => {
        setApiKey(r.youtube_api_key);
        setStep('search');
      })
      .catch(() => {
        saveCode('');
        setCode('');
        setStep('code');
      });
  }, [step, slug, code]);

  // Voltar fecha a pesquisa mesmo com o foco fora dela (ex.: aberta pela setinha do navegador).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (box.current?.contains(document.activeElement)) return;
      if (BACK_KEYS.has(e.key) || BACK_CODES.has(e.keyCode)) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Foco inicial no campo certo (o teclado da TV abre ao focar).
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[data-nav-first]');
    el?.focus();
  }, [step]);

  async function enterCode(e: FormEvent) {
    e.preventDefault();
    const c = codeInput.replace(/\D/g, '');
    if (c.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await tvRemote<{ ok: boolean; youtube_api_key: string | null }>(slug, c, 'check');
      saveCode(c);
      setCode(c);
      setApiKey(r.youtube_api_key);
      setStep('search');
    } catch (err) {
      setError(friendlyMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function search(e: FormEvent | null, picked?: string) {
    e?.preventDefault();
    if (picked) setQuery(picked);
    setTyping(false);
    const q = (picked ?? query).trim();
    if (!q || busy) return;
    if (!apiKey) return setError('Falta a chave do YouTube nos Ajustes do painel.');
    setBusy(true);
    setError(null);
    try {
      const list = await searchYoutube(apiKey, q);
      rememberSearch(q);
      setResults(list);
      if (!list.length) setError('Nada encontrado. Tente outro nome.');
      // Vai direto para o primeiro resultado: é só apertar OK.
      window.setTimeout(() => box.current?.querySelector<HTMLElement>('[data-grid]')?.focus(), 50);
    } catch (err) {
      setError(err instanceof Error && !('code' in err) ? err.message : friendlyMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function send(action: 'add' | 'skip' | 'next', payload: Record<string, unknown> = {}) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await tvRemote(slug, code, action, payload);
      onChanged();
      onClose();
    } catch (err) {
      setError(friendlyMessage(err));
      setBusy(false);
    }
  }

  // Controle remoto: setas andam entre os itens, Voltar fecha.
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const native = e.nativeEvent as globalThis.KeyboardEvent;
    const target = e.target as HTMLElement;
    const typing = target.tagName === 'INPUT';
    if (BACK_KEYS.has(e.key) || BACK_CODES.has(native.keyCode) || (e.key === 'Backspace' && !typing)) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    const dirs: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS };
    if (!(e.key in dirs)) return;
    if (typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return; // anda dentro do texto
    if (typing && e.key === 'ArrowDown') {
      const first = box.current?.querySelector<HTMLElement>('[data-sugg]');
      if (first) {
        e.preventDefault();
        e.stopPropagation();
        first.focus();
        return;
      }
    }
    const items = Array.from(box.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? []);
    const grid = items.filter((el) => el.hasAttribute('data-grid'));
    const i = items.indexOf(target);
    let next: HTMLElement | undefined;
    const g = grid.indexOf(target);
    const delta = dirs[e.key] ?? 0;
    if (g >= 0) {
      const to = g + delta;
      const first = grid[0] as HTMLElement;
      const last = grid[grid.length - 1] as HTMLElement;
      if (to >= 0 && to < grid.length) next = grid[to];
      else if (delta < 0) next = items[items.indexOf(first) - 1];
      else next = items[items.indexOf(last) + 1];
    } else {
      next = items[i + (delta > 0 ? 1 : -1)];
    }
    if (next) {
      e.preventDefault();
      e.stopPropagation();
      next.focus();
      next.scrollIntoView?.({ block: 'nearest' });
    }
  }

  const focusRing = 'outline-none focus:ring-[length:calc(var(--u)*0.6)] focus:ring-gold-400 focus:ring-offset-[length:calc(var(--u)*0.4)] focus:ring-offset-ink';
  const btn = `rounded-[calc(var(--u)*1.6)] px-[calc(var(--u)*3)] py-[calc(var(--u)*1.6)] text-[length:calc(var(--u)*2.6)] font-semibold ${focusRing}`;
  const input = `min-w-0 flex-1 rounded-[calc(var(--u)*1.6)] bg-white px-[calc(var(--u)*2.4)] py-[calc(var(--u)*1.6)] text-[length:calc(var(--u)*3)] text-ink ${focusRing}`;

  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label="Pesquisar música"
      data-testid="tv-search"
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-[18] flex flex-col bg-ink/95 px-[3.5vw] py-[calc(var(--u)*4)]"
    >
      <div className="flex items-center justify-between gap-[2vw]">
        <h2 className="font-display text-[length:calc(var(--u)*4.6)] text-cream">Pesquisar música</h2>
        <button type="button" data-nav onClick={onClose} className={`${btn} bg-white/10 text-cream`}>
          Fechar
        </button>
      </div>

      {step === 'checking' ? <p className="mt-[calc(var(--u)*4)] text-[length:calc(var(--u)*3)] text-cream/60">Carregando…</p> : null}

      {step === 'code' ? (
        <form onSubmit={(e) => void enterCode(e)} className="mt-[calc(var(--u)*4)] max-w-[calc(var(--u)*100)]">
          <p className="text-[length:calc(var(--u)*3)] text-cream/75">
            Digite o código da TV. Ele aparece no painel do barbeiro, em "Colocar na TV". Só precisa fazer isso uma vez.
          </p>
          <div className="mt-[calc(var(--u)*3)] flex gap-[1.5vw]">
            <input
              data-nav
              data-nav-first
              aria-label="Código da TV"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              className={`${input} max-w-[calc(var(--u)*40)] text-center tracking-[0.2em]`}
            />
            <button type="submit" data-nav disabled={busy || codeInput.length !== 6} className={`${btn} bg-gold-500 text-white disabled:opacity-50`}>
              Entrar
            </button>
          </div>
        </form>
      ) : null}

      {step === 'search' ? (
        <>
          <form onSubmit={(e) => void search(e)} className="mt-[calc(var(--u)*3)] flex gap-[1.5vw]">
            <input
              data-nav
              data-nav-first
              aria-label="Nome do cantor ou da música"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setTyping(true);
              }}
              autoComplete="off"
              placeholder="Nome do cantor ou da música"
              enterKeyHint="search"
              className={input}
            />
            <button type="submit" data-nav disabled={busy} className={`${btn} bg-gold-500 text-white disabled:opacity-50`}>
              {busy ? 'Buscando…' : 'Buscar'}
            </button>
            <button type="button" data-nav disabled={busy} onClick={() => void send(radio ? 'skip' : 'next')} className={`${btn} bg-white/10 text-cream`}>
              Pular música
            </button>
          </form>

          {typing && suggestions.length > 0 ? (
            <ul className="mt-[calc(var(--u)*1.5)] flex flex-wrap gap-[1vw]" data-testid="tv-suggestions">
              {suggestions.map((sg) => (
                <li key={sg}>
                  <button
                    type="button"
                    data-nav
                    data-sugg
                    onClick={() => void search(null, sg)}
                    className={`rounded-full bg-white/10 px-[calc(var(--u)*2.4)] py-[calc(var(--u)*1.2)] text-[length:calc(var(--u)*2.6)] text-cream ${focusRing} focus:bg-white focus:text-ink`}
                  >
                    {sg}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {results && results.length > 0 ? (
            <ul className="mt-[calc(var(--u)*3)] grid min-h-0 flex-1 grid-cols-4 content-start gap-[1.5vw] overflow-y-auto pb-[calc(var(--u)*2)]" data-testid="tv-search-results">
              {results.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    data-nav
                    data-grid
                    disabled={busy}
                    onClick={() => void send('add', { item: { id: r.id, title: r.title, channel: r.channel }, play_now: true })}
                    className={`w-full rounded-[calc(var(--u)*1.6)] bg-white/[0.06] p-[calc(var(--u)*1)] text-left ${focusRing} focus:bg-white/15`}
                  >
                    <img src={r.thumb} alt="" className="aspect-video w-full rounded-[calc(var(--u)*1)] bg-black object-cover" />
                    <span className="mt-[calc(var(--u)*1)] line-clamp-2 block text-[length:calc(var(--u)*2.2)] font-semibold leading-snug text-cream">{r.title}</span>
                    {r.channel ? <span className="mt-[calc(var(--u)*0.4)] block truncate text-[length:calc(var(--u)*1.8)] text-cream/55">{r.channel}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-[calc(var(--u)*3)] text-[length:calc(var(--u)*2.6)] text-cream/55">
              Use as setas do controle para andar e OK para escolher. Depois da música escolhida, o YouTube segue com as parecidas.
            </p>
          )}
        </>
      ) : null}

      {error ? (
        <p role="alert" className="mt-[calc(var(--u)*2)] text-[length:calc(var(--u)*2.6)] font-semibold text-gold-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
