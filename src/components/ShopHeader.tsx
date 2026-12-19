import type { ShopInfo } from '../lib/types';

export function ShopHeader({ shop, subtitle }: { shop: Pick<ShopInfo, 'name' | 'logo_url'> | null; subtitle?: string }) {
  return (
    <header className="flex flex-col items-center gap-3 pb-2 pt-8 text-center">
      <img src={shop?.logo_url ?? '/logo.svg'} alt={shop ? `Logo ${shop.name}` : 'Logo'} className="size-20 rounded-full object-cover shadow-[0_0_0_1px_rgba(201,162,75,0.35),0_12px_32px_-12px_rgba(201,162,75,0.5)]" />
      <div>
        <h1 className="font-display text-3xl font-semibold uppercase tracking-[0.12em] text-cream">{shop?.name ?? 'Barbearia'}</h1>
        {subtitle ? <p className="mt-1 text-sm text-gold-300/90">{subtitle}</p> : null}
      </div>
    </header>
  );
}
