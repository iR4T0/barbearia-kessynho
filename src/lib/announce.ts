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

/** Texto falado: "Senha 7. Pode vir para a cadeira." (número por extenso fica a cargo da voz do aparelho). */
export function speechText(n: number): string {
  return `Senha ${n}. Pode vir para a cadeira.`;
}
