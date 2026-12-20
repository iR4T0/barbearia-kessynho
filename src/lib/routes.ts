// Rotas do app (puro, sem React: fácil de testar).

export type Route =
  | { name: 'home' }
  | { name: 'shop'; slug: string }
  | { name: 'ticket'; token: string }
  | { name: 'tv'; slug: string | null }
  | { name: 'qr'; slug: string | null }
  | { name: 'admin' }
  | { name: 'adminLogin' }
  | { name: 'notFound' };

/** Função pura (testável): caminho -> rota. */
export function matchRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { name: 'home' };
  if (path === '/admin') return { name: 'admin' };
  if (path === '/admin/login') return { name: 'adminLogin' };
  // Digitado no controle da TV: aceita /TV, /Tv etc.
  if (path.toLowerCase() === '/tv') return { name: 'tv', slug: null };
  if (path === '/qr') return { name: 'qr', slug: null };

  const qr = path.match(/^\/b\/([a-z0-9]+(?:-[a-z0-9]+)*)\/qr$/);
  if (qr?.[1]) return { name: 'qr', slug: qr[1] };

  const tv = path.match(/^\/b\/([a-z0-9]+(?:-[a-z0-9]+)*)\/tv$/);
  if (tv?.[1]) return { name: 'tv', slug: tv[1] };

  const ticket = path.match(/^\/senha\/([0-9a-f]{64})$/);
  if (ticket?.[1]) return { name: 'ticket', token: ticket[1] };

  const shop = path.match(/^\/b\/([a-z0-9]+(?:-[a-z0-9]+)*)$/);
  if (shop?.[1]) return { name: 'shop', slug: shop[1] };

  return { name: 'notFound' };
}
