// SOMENTE PARA TESTES. Substitui @supabase/supabase-js no bundle de teste.
// Implementa o subconjunto usado pelo app e fala com tests/e2e/server.mjs, que executa as
// funções RPC no Postgres real sob os papéis anon/authenticated (RLS e GRANTs valem de verdade).
// NÃO exercita o Realtime/PostgREST/GoTrue reais do Supabase.

type Json = unknown;
interface Session { access_token: string; user: { id: string; email: string } }
type AuthCb = (event: string, session: Session | null) => void;
const SESSION_KEY = 'shim:session';

export function createClient(url: string, _key: string) {
  let session: Session | null = null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    session = raw ? (JSON.parse(raw) as Session) : null;
  } catch { /* ignora */ }
  const listeners = new Set<AuthCb>();

  const setSession = (s: Session | null, event: string) => {
    session = s;
    try {
      if (s) window.localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else window.localStorage.removeItem(SESSION_KEY);
    } catch { /* ignora */ }
    listeners.forEach((cb) => cb(event, s));
  };

  async function post(path: string, body: Json) {
    const res = await fetch(`${url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-token': session?.access_token ?? '' },
      body: JSON.stringify(body ?? {}),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, json: text ? (JSON.parse(text) as Json) : null };
  }

  return {
    async rpc(fn: string, args?: Record<string, unknown>) {
      try {
        const r = await post(`/rest/v1/rpc/${fn}`, args ?? {});
        if (!r.ok) return { data: null, error: r.json as { message: string; code?: string } };
        return { data: r.json, error: null };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } };
      }
    },

    auth: {
      async getSession() {
        return { data: { session } };
      },
      onAuthStateChange(cb: AuthCb) {
        listeners.add(cb);
        return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
      },
      async signInWithPassword(c: { email: string; password: string }) {
        const r = await post('/auth/v1/token', c);
        if (!r.ok) return { error: { message: 'Invalid login credentials' } };
        setSession(r.json as Session, 'SIGNED_IN');
        return { error: null };
      },
      async signOut() {
        setSession(null, 'SIGNED_OUT');
        return { error: null };
      },
    },

    channel(_name: string) {
      const handlers: { table: string; cb: (p: unknown) => void }[] = [];
      let es: EventSource | null = null;
      const ch = {
        on(_type: string, filter: { table?: string }, cb: (p: unknown) => void) {
          handlers.push({ table: filter.table ?? '*', cb });
          return ch;
        },
        subscribe(statusCb?: (s: string) => void) {
          // Imita a RLS do Realtime: anônimo só recebe a tabela pública.
          const staff = Boolean(session);
          es = new EventSource(`${url}/__events`);
          es.onopen = () => statusCb?.('SUBSCRIBED');
          es.onerror = () => statusCb?.('CHANNEL_ERROR');
          es.onmessage = (msg) => {
            const { table } = JSON.parse(msg.data) as { table: string };
            if (!staff && table !== 'queue_public_state') return;
            for (const h of handlers) if (h.table === table) h.cb({ table });
          };
          return ch;
        },
        _close() {
          es?.close();
        },
      };
      return ch;
    },

    async removeChannel(ch: { _close?: () => void }) {
      ch._close?.();
      return 'ok';
    },
  };
}

export type SupabaseClient = ReturnType<typeof createClient>;
export type { Session };
