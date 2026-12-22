// Regras do aviso sonoro da tela de TV (puro, sem navegador: fácil de testar).

/**
 * Deve tocar o aviso? Só quando uma senha NOVA passa a ser chamada.
 * - Primeira carga da tela (prev === undefined): não toca (evita "chamar" quem já estava na cadeira).
 * - Ninguém sendo atendido (next === null): não toca.
 * - Mesma senha de antes: não toca.
 */
export function shouldAnnounce(prev: number | null | undefined, next: number | null | undefined): boolean {
  if (prev === undefined) return false;
  if (next === null || next === undefined) return false;
  return next !== prev;
}

/** Texto falado: "Senha 7, Simão. Sua vez." (número por extenso fica a cargo da voz do aparelho). */
export function speechText(n: number, name?: string | null): string {
  const who = name?.trim();
  return who ? `Senha ${n}, ${who}. Sua vez.` : `Senha ${n}. Sua vez.`;
}

/** Identificação única de cada chamada: número + horário em que foi chamado ("Chamar de novo" gera outra). */
export function callKey(n: number | null | undefined, calledAt: string | null | undefined): string | null {
  return n === null || n === undefined ? null : `${n}|${calledAt ?? ''}`;
}

/**
 * Toca a chamada? Só uma vez por chamada:
 * - primeira carga da tela (prev === undefined) não toca, nem ao recarregar a página;
 * - a mesma chamada que já tocou (last, guardada no aparelho) não toca de novo,
 *   mesmo que o Supabase mande a mesma atualização duas vezes.
 */
export function shouldAnnounceCall(prev: string | null | undefined, next: string | null, last: string | null): boolean {
  if (prev === undefined || next === null) return false;
  return next !== prev && next !== last;
}
