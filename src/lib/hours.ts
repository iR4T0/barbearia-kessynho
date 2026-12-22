/**
 * Horário da barbearia a partir do texto livre dos Ajustes, por exemplo:
 * "Seg, ter e qui a sáb, das 8h às 19h. Dom, das 8h às 12h. Fechado às quartas."
 * Vira um horário por dia da semana (0 = domingo). Se o texto não for entendido, devolve null
 * e a página mostra o texto como foi escrito.
 */
export type DayHours = { open: number; close: number } | 'closed' | null; // minutos desde 0h

const DAY_KEYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
export const DAY_NAMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
/** Ordem de exibição: segunda a domingo. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const strip = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function dayOf(word: string): number {
  const w = word.replace(/[^a-z]/g, '');
  if (w.length < 3) return -1;
  return DAY_KEYS.findIndex((k) => w.startsWith(k));
}

function daysIn(text: string): number[] {
  if (/todos os dias|diariamente/.test(text)) return [0, 1, 2, 3, 4, 5, 6];
  const words = text.split(/[\s,]+/).filter(Boolean);
  const out = new Set<number>();
  for (let i = 0; i < words.length; i++) {
    const d = dayOf(words[i]!);
    if (d < 0) continue;
    const sep = words[i + 1];
    const d2 = words[i + 2] !== undefined ? dayOf(words[i + 2]!) : -1;
    if ((sep === 'a' || sep === 'ate' || sep === '-' || sep === 'as') && d2 >= 0) {
      for (let x = d; ; x = (x + 1) % 7) {
        out.add(x);
        if (x === d2) break;
      }
      i += 2;
    } else out.add(d);
  }
  return [...out];
}

const TIME = /(\d{1,2})\s*(?:h|:)\s*(\d{2})?\s*(?:h\s*)?(?:as|a|ate|-|–)\s*(\d{1,2})\s*(?:h|:)?\s*(\d{2})?/;

export function parseHours(note: string | null | undefined): DayHours[] | null {
  if (!note) return null;
  const week: DayHours[] = [null, null, null, null, null, null, null];
  let understood = 0;
  for (const raw of strip(note).split(/[.;\n]+/)) {
    const seg = raw.trim();
    if (!seg) continue;
    const t = seg.match(TIME);
    const days = daysIn(t ? seg.slice(0, t.index) : seg);
    if (!days.length) continue;
    if (/fechad/.test(seg) && !t) {
      days.forEach((d) => (week[d] = 'closed'));
      understood++;
    } else if (t) {
      const open = Number(t[1]) * 60 + Number(t[2] ?? 0);
      const close = Number(t[3]) * 60 + Number(t[4] ?? 0);
      if (open >= 24 * 60 || close > 24 * 60 || close <= open) return null;
      days.forEach((d) => (week[d] = { open, close }));
      understood++;
    }
  }
  return understood ? week : null;
}

/** 480 -> "8h"; 510 -> "8h30" */
export function fmtTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

export function fmtDay(h: DayHours | undefined): string {
  if (h === 'closed') return 'Fechado';
  if (!h) return '—';
  return `${fmtTime(h.open)} às ${fmtTime(h.close)}`;
}

/** Dia da semana e minutos de agora no fuso da barbearia. */
export function nowIn(timeZone = 'America/Sao_Paulo', date = new Date()): { day: number; min: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, min: Number(get('hour')) * 60 + Number(get('minute')) };
}

/** "Barbearia aberta, até as 19h" / "Barbearia fechada, abre às 8h" / "Fechado hoje". */
export function openNow(week: DayHours[], now: { day: number; min: number }): { open: boolean; text: string } {
  const today = week[now.day];
  if (today && today !== 'closed') {
    if (now.min >= today.open && now.min < today.close) return { open: true, text: `Barbearia aberta, até as ${fmtTime(today.close)}` };
    if (now.min < today.open) return { open: false, text: `Barbearia fechada, abre às ${fmtTime(today.open)}` };
  }
  for (let i = 1; i <= 7; i++) {
    const d = (now.day + i) % 7;
    const h = week[d];
    if (h && h !== 'closed') {
      const when = i === 1 ? 'amanhã' : DAY_NAMES[d]!.toLowerCase();
      return { open: false, text: `Barbearia fechada, abre ${when} às ${fmtTime(h.open)}` };
    }
  }
  return { open: false, text: 'Barbearia fechada' };
}

/** Próximo dia com senha pelo celular: "amanhã", "sábado"... (null se não houver). */
export function nextQueueDay(weekdays: number[], today: number): string | null {
  for (let i = 1; i <= 7; i++) {
    const d = (today + i) % 7;
    if (weekdays.includes(d)) return i === 1 ? 'amanhã' : DAY_NAMES[d]!.toLowerCase();
  }
  return null;
}

const SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const PLURAL = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados'];

function joinPt(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`;
}

/**
 * Monta o texto do horário a partir dos dias (o mesmo texto que parseHours entende):
 * "Seg, ter, qui, sex e sáb, das 8h às 19h. Dom, das 8h às 12h. Fechado às quartas."
 */
export function hoursToText(week: DayHours[]): string {
  const groups = new Map<string, number[]>();
  const closed: number[] = [];
  for (const d of WEEK_ORDER) {
    const h = week[d];
    if (h === 'closed' || !h) closed.push(d);
    else {
      const k = `${h.open}-${h.close}`;
      groups.set(k, [...(groups.get(k) ?? []), d]);
    }
  }
  const parts = [...groups.entries()].map(([k, days]) => {
    const [o, c] = k.split('-').map(Number) as [number, number];
    const names = joinPt(days.map((d) => SHORT[d]!));
    return `${names.charAt(0).toUpperCase()}${names.slice(1)}, das ${fmtTime(o)} às ${fmtTime(c)}`;
  });
  if (closed.length && closed.length < 7) {
    parts.push(`Fechado ${joinPt(closed.map((d) => `${d === 0 || d === 6 ? 'aos' : 'às'} ${PLURAL[d]}`))}`);
  }
  return parts.length ? `${parts.join('. ')}.` : '';
}
