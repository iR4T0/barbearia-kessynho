import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, toApiError } from '../lib/errors';
import { supabase } from '../lib/supabase';

export interface RealtimeSub {
  table: string;
  /** Filtro do Realtime, ex.: "barbershop_id=eq.<uuid>" */
  filter?: string;
}

interface Options<T> {
  fetcher: () => Promise<T>;
  /** Nome do canal Realtime. null/ausência de subs = só busca + polling. */
  channel: string | null;
  subs: RealtimeSub[];
  /** Intervalo de segurança caso o websocket caia (ms). */
  pollMs?: number;
  enabled?: boolean;
}

export interface LiveData<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  /** true quando o canal Realtime está conectado */
  live: boolean;
  refresh: () => Promise<void>;
}

/**
 * Busca um dado e o mantém atualizado:
 *  1. Supabase Realtime (postgres_changes) dispara nova busca a cada mudança;
 *  2. polling de segurança (pausado com a aba oculta);
 *  3. nova busca ao voltar para a aba / reconectar a internet.
 * Respostas fora de ordem são descartadas.
 */
export function useLiveData<T>({ fetcher, channel, subs, pollMs = 20000, enabled = true }: Options<T>): LiveData<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [live, setLive] = useState(false);

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const result = await fetcherRef.current();
      if (mine !== seq.current) return;
      setData(result);
      setError(null);
    } catch (e) {
      if (mine !== seq.current) return;
      setError(toApiError(e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  // Busca inicial
  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);

  // Polling de segurança
  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, pollMs);
    return () => window.clearInterval(id);
  }, [enabled, pollMs, refresh]);

  // Volta para a aba / internet voltou
  useEffect(() => {
    if (!enabled) return;
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    const onOnline = () => void refresh();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onVisible);
    };
  }, [enabled, refresh]);

  // Supabase Realtime
  const subsKey = JSON.stringify(subs);
  useEffect(() => {
    if (!enabled || !supabase || !channel || subs.length === 0) return;
    const client = supabase;

    let debounce: number | undefined;
    const onChange = () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => void refresh(), 120);
    };

    let ch = client.channel(channel);
    for (const s of subs) {
      const filter = s.filter ? { event: '*' as const, schema: 'public', table: s.table, filter: s.filter } : { event: '*' as const, schema: 'public', table: s.table };
      ch = ch.on('postgres_changes', filter, onChange);
    }
    ch.subscribe((status: string) => {
      setLive(status === 'SUBSCRIBED');
      // Ao (re)conectar, garante que nada se perdeu no intervalo.
      if (status === 'SUBSCRIBED') void refresh();
    });

    return () => {
      window.clearTimeout(debounce);
      setLive(false);
      void client.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, channel, subsKey, refresh]);

  return { data, error, loading, live, refresh };
}
