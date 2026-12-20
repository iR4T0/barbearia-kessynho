import { useEffect, useState } from 'react';

/**
 * Sugestões enquanto digita, como na caixa de pesquisa do YouTube.
 * 1) As sugestões do próprio YouTube (serviço de autocompletar do Google, sem chave e
 *    sem gastar a cota da pesquisa). Não é um serviço oficial: se falhar, some sem erro.
 * 2) O que já foi pesquisado neste aparelho (fica guardado aqui).
 */
const HISTORY_KEY = 'music-searches';
const MAX = 6;
let seq = 0;

export function readHistory(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(HISTORY_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Guarda a pesquisa feita (as mais recentes primeiro, até 30). */
export function rememberSearch(q: string) {
  const t = q.trim();
  if (!t) return;
  const list = [t, ...readHistory().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 30);
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch {
    /* sem armazenamento */
  }
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Do histórico: as que começam (ou têm uma palavra que começa) com o que foi digitado. */
export function historyMatches(q: string, list = readHistory()): string[] {
  const n = norm(q.trim());
  if (!n) return [];
  return list.filter((h) => norm(h) !== n && (norm(h).startsWith(n) || norm(h).includes(` ${n}`)));
}

/** Sugestões do YouTube (JSONP: o serviço não deixa ler por fetch de outro site). */
export function youtubeSuggest(q: string, timeoutMs = 2500): Promise<string[]> {
  return new Promise((resolve) => {
    const name = `__ytSuggest${++seq}`;
    const w = window as unknown as Record<string, unknown>;
    const script = document.createElement('script');
    let done = false;
    const finish = (list: string[]) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      delete w[name];
      script.remove();
      resolve(list);
    };
    const timer = window.setTimeout(() => finish([]), timeoutMs);
    w[name] = (data: unknown) => {
      const raw = Array.isArray(data) && Array.isArray(data[1]) ? (data[1] as unknown[]) : [];
      finish(raw.map((x) => (Array.isArray(x) ? x[0] : x)).filter((x): x is string => typeof x === 'string'));
    };
    script.onerror = () => finish([]);
    script.src = `https://suggestqueries.google.com/complete/search?client=youtube&ds=yt&hl=pt-BR&gl=BR&q=${encodeURIComponent(q)}&callback=${name}`;
    document.head.appendChild(script);
  });
}

/** Lista de sugestões para o texto digitado (espera parar de digitar um instante). */
export function useSuggestions(query: string, enabled = true): string[] {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    const q = query.trim();
    if (!enabled || q.length < 2) {
      setList([]);
      return;
    }
    let alive = true;
    const local = historyMatches(q);
    setList(local.slice(0, MAX));
    const t = window.setTimeout(() => {
      void youtubeSuggest(q).then((remote) => {
        if (!alive) return;
        const seen = new Set<string>();
        const merged = [...local, ...remote].filter((s) => {
          const k = norm(s);
          if (seen.has(k) || k === norm(q)) return false;
          seen.add(k);
          return true;
        });
        setList(merged.slice(0, MAX));
      });
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query, enabled]);
  return list;
}
