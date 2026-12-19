import type { ReactNode } from 'react';
import type { ShopInfo } from '../lib/types';
import { LiveDot } from './ui';

/** Topo enxuto das páginas do cliente: logo, nome, uma linha de situação e o "ao vivo". */
export function SiteHeader({ shop, sub, live }: { shop: Pick<ShopInfo, 'name' | 'logo_url'>; sub?: ReactNode; live?: boolean }) {
  return (
    <header className="flex items-center gap-3 pt-6">
      <img src={shop.logo_url ?? '/logo.svg'} alt="" className="size-11 rounded-full object-cover" />
      <div className="min-w-0">
        <p className="truncate text-lg font-bold leading-tight text-cream">{shop.name}</p>
        {sub ? <div className="text-sm text-cream/60">{sub}</div> : null}
      </div>
      {live !== undefined ? (
        <span className="ml-auto">
          <LiveDot live={live} />
        </span>
      ) : null}
    </header>
  );
}
