import type { ShopNotice } from '../lib/types';

export function noticeTime(notice: ShopNotice): string {
  return new Date(notice.set_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/** Recado do dia escrito pelo barbeiro. Some sozinho no dia seguinte. */
export function NoticeBanner({ notice, className = '' }: { notice?: ShopNotice | null; className?: string }) {
  if (!notice?.text) return null;
  return (
    <aside
      role="status"
      data-testid="notice-banner"
      className={`rounded-2xl border-l-4 border-gold-500 bg-graphite-700 px-4 py-3.5 ${className}`}
    >
      <p className="text-xs font-semibold text-gold-300">
        Recado do barbeiro <span className="font-normal text-cream/50">· {noticeTime(notice)}</span>
      </p>
      <p className="mt-1 text-[17px] font-semibold leading-snug text-cream">{notice.text}</p>
    </aside>
  );
}
