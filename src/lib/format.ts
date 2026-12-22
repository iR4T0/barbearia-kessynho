export const TIMEZONE = 'America/Sao_Paulo';

/** 7 -> "007" */
export function formatTicketNumber(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return String(n).padStart(3, '0');
}

const timeFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
});

const dateFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TIMEZONE,
  weekday: 'long',
  day: '2-digit',
  month: 'long',
});

/** ISO -> "14:05" no fuso de São Paulo */
export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : timeFmt.format(d);
}

/** "2026-12-19" -> "sábado, 19 de dezembro" */
export function formatQueueDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T12:00:00-03:00`);
  return Number.isNaN(d.getTime()) ? '' : dateFmt.format(d);
}

/** Só dígitos, no máximo 13 (55 + DDD + 9 dígitos). */
export function digitsOnly(value: string): string {
  return value.replace(/\D/g, '').slice(0, 13);
}

/** Máscara de digitação: (28) 99999-0000 */
export function maskPhone(value: string): string {
  let d = digitsOnly(value);
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Valida o formato aceito pelo banco (10–11 dígitos, com ou sem +55). Vazio é válido. */
export function isValidPhone(value: string): boolean {
  let d = digitsOnly(value);
  if (d === '') return true;
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  return d.length === 10 || d.length === 11;
}

/** Telefone guardado (10–11 dígitos) -> exibição */
export function formatStoredPhone(phone: string | null | undefined): string {
  return phone ? maskPhone(phone) : '';
}

/** Link do WhatsApp para um telefone brasileiro guardado sem o 55. */
export function whatsappLink(phone: string, text: string): string {
  const d = digitsOnly(phone);
  const full = d.length <= 11 ? `55${d}` : d;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

/**
 * Tempo de espera em texto curto e honesto (é uma estimativa):
 * 0 -> "agora", 7 -> "cerca de 10 min", 70 -> "cerca de 1h10", 120 -> "cerca de 2h".
 * Arredonda para cima em blocos de 5 minutos.
 */
export function formatWait(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes < 0) return '';
  if (minutes === 0) return 'agora';
  const m = Math.max(5, Math.ceil(minutes / 5) * 5);
  if (m < 60) return `cerca de ${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `cerca de ${h}h` : `cerca de ${h}h${String(rest).padStart(2, '0')}`;
}

export function pluralize(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

const WEEKDAYS_PLURAL = ['aos domingos', 'às segundas', 'às terças', 'às quartas', 'às quintas', 'às sextas', 'aos sábados'];

/** [6] -> "aos sábados"; [5, 6] -> "às sextas e aos sábados" */
export function weekdaysText(weekdays: number[]): string {
  const names = [...weekdays]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)) // semana começa na segunda
    .map((d) => WEEKDAYS_PLURAL[d])
    .filter((x): x is string => Boolean(x));
  if (names.length === 0) return 'em dias a definir';
  if (names.length === 1) return names[0] as string;
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1] as string}`;
}

/** Preço em centavos -> "R$ 35" ou "R$ 35,50". */
export function formatPrice(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '';
  const reais = Math.floor(cents / 100);
  const c = cents % 100;
  return c === 0 ? `R$ ${reais}` : `R$ ${reais},${String(c).padStart(2, '0')}`;
}

/** "35", "35,50", "R$ 35.5" -> centavos. Vazio -> null. Inválido -> NaN. */
export function parsePrice(text: string): number | null {
  const t = text.replace(/R\$|\s/gi, '').replace(',', '.');
  if (t === '') return null;
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(t)) return Number.NaN;
  return Math.round(Number.parseFloat(t) * 100);
}

/** Horário previsto daqui a N minutos, arredondado para cima de 5 em 5: "15h40". */
export function etaClock(minutes: number, now: Date = new Date(), timeZone = 'America/Sao_Paulo'): string {
  const step = 5 * 60000;
  const t = new Date(Math.ceil((now.getTime() + minutes * 60000) / step) * step);
  const parts = new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return m === '00' ? `${h}h` : `${h}h${m}`;
}
