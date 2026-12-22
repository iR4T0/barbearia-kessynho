// Guarda o token da senha no aparelho para reabrir o acompanhamento sem refazer nada.
// Tudo em try/catch: modo privado ou storage bloqueado não pode quebrar o app.

const TICKET_KEY = (slug: string) => `barbearia:ticket:${slug}`;
const REQUEST_KEY = (slug: string) => `barbearia:request:${slug}`;

function safeGet(store: Storage | undefined, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function safeSet(store: Storage | undefined, key: string, value: string): void {
  try {
    store?.setItem(key, value);
  } catch {
    /* ignora */
  }
}
function safeRemove(store: Storage | undefined, key: string): void {
  try {
    store?.removeItem(key);
  } catch {
    /* ignora */
  }
}

const local = (): Storage | undefined => (typeof window === 'undefined' ? undefined : window.localStorage);
const session = (): Storage | undefined => (typeof window === 'undefined' ? undefined : window.sessionStorage);

const TICKETS_KEY = (slug: string) => `barbearia:tickets:${slug}`;
const isToken = (t: unknown): t is string => typeof t === 'string' && /^[0-9a-f]{64}$/.test(t);
/** Até 6 senhas guardadas por aparelho (a pessoa pode pegar para o filho, um amigo...). */
const MAX_TICKETS = 6;

/** Senhas guardadas neste aparelho, a mais nova primeiro. */
export function loadTicketTokens(slug: string): string[] {
  let list: string[] = [];
  try {
    const v = JSON.parse(safeGet(local(), TICKETS_KEY(slug)) ?? '[]');
    if (Array.isArray(v)) list = v.filter(isToken);
  } catch {
    list = [];
  }
  // Versão antiga guardava uma senha só.
  const old = safeGet(local(), TICKET_KEY(slug));
  if (isToken(old) && !list.includes(old)) list.push(old);
  return list.slice(0, MAX_TICKETS);
}
function storeTokens(slug: string, list: string[]): void {
  safeSet(local(), TICKETS_KEY(slug), JSON.stringify(list.slice(0, MAX_TICKETS)));
  safeRemove(local(), TICKET_KEY(slug));
}
export function saveTicketToken(slug: string, token: string): void {
  storeTokens(slug, [token, ...loadTicketTokens(slug).filter((t) => t !== token)]);
}
export function loadTicketToken(slug: string): string | null {
  return loadTicketTokens(slug)[0] ?? null;
}
export function removeTicketToken(slug: string, token: string): void {
  storeTokens(slug, loadTicketTokens(slug).filter((t) => t !== token));
}

const DONE_KEY = (slug: string) => `barbearia:done:${slug}`;
/** Último corte terminado neste aparelho: a página inicial mostra "Curtiu o corte?" por algumas horas. */
export function saveLastDone(slug: string, token: string): void {
  try {
    const old = JSON.parse(safeGet(local(), DONE_KEY(slug)) ?? 'null');
    if (old?.token === token) return; // já guardado (não reabre se a pessoa fechou)
  } catch {
    /* ignora */
  }
  safeSet(local(), DONE_KEY(slug), JSON.stringify({ token, at: Date.now(), closed: false }));
}
export function loadLastDone(slug: string): { token: string; at: number; closed: boolean } | null {
  try {
    const v = JSON.parse(safeGet(local(), DONE_KEY(slug)) ?? 'null');
    if (!v || typeof v.token !== 'string' || typeof v.at !== 'number') return null;
    if (v.closed || Date.now() - v.at > 8 * 60 * 60 * 1000) return null;
    return v;
  } catch {
    return null;
  }
}
export function closeLastDone(slug: string): void {
  const v = loadLastDone(slug);
  if (v) safeSet(local(), DONE_KEY(slug), JSON.stringify({ ...v, closed: true }));
}

export function newUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // Fallback para navegadores muito antigos
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * Chave de idempotência da emissão. Fica estável enquanto a tentativa não for
 * concluída: duplo clique ou "tentar de novo" após falha de rede NÃO gera
 * uma segunda senha. Depois do sucesso, é descartada.
 */
export function getRequestId(slug: string): string {
  const existing = safeGet(session(), REQUEST_KEY(slug));
  if (existing) return existing;
  const id = newUuid();
  safeSet(session(), REQUEST_KEY(slug), id);
  return id;
}
export function clearRequestId(slug: string): void {
  safeRemove(session(), REQUEST_KEY(slug));
}
