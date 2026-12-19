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

export function saveTicketToken(slug: string, token: string): void {
  safeSet(local(), TICKET_KEY(slug), token);
}
export function loadTicketToken(slug: string): string | null {
  const t = safeGet(local(), TICKET_KEY(slug));
  return t && /^[0-9a-f]{64}$/.test(t) ? t : null;
}
export function clearTicketToken(slug: string): void {
  safeRemove(local(), TICKET_KEY(slug));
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
