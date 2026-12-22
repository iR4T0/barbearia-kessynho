// Guardado da TV que sobrevive a recarregar a página.
// Alguns navegadores de Smart TV apagam o localStorage ao recarregar: aí vale a cópia no cookie.

function readCookie(key: string): string | null {
  try {
    const m = document.cookie.split('; ').find((c) => c.startsWith(`${key}=`));
    return m ? decodeURIComponent(m.slice(key.length + 1)) : null;
  } catch {
    return null;
  }
}

function writeCookie(key: string, value: string | null) {
  try {
    document.cookie = value === null
      ? `${key}=; path=/; max-age=0; SameSite=Lax`
      : `${key}=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;
  } catch {
    /* sem cookie */
  }
}

export function tvGet(key: string): string | null {
  let v: string | null = null;
  try {
    v = window.localStorage.getItem(key);
  } catch {
    v = null;
  }
  return v ?? readCookie(key);
}

/** Grava nos dois lugares. Valor grande demais para cookie (> 3,5 mil letras) fica só no localStorage. */
export function tvSet(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* sem armazenamento */
  }
  if (value === null || encodeURIComponent(value).length < 3500) writeCookie(key, value);
}
