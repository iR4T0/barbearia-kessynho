import { useEffect, useState } from 'react';
import { adminHistory } from '../../lib/api';
import { formatTime } from '../../lib/format';
import { describeHistory } from '../../lib/queueLogic';
import type { HistoryEntry } from '../../lib/types';
import { Card } from '../ui';

/** Histórico administrativo (auditoria). Só é buscado quando aberto. */
export function HistoryPanel({ shopId, refreshKey }: { shopId: string; refreshKey: unknown }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<HistoryEntry[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    adminHistory(shopId, 60)
      .then((rows) => {
        if (!cancelled) {
          setItems(rows);
          setFailed(false);
        }
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [open, shopId, refreshKey]);

  return (
    <Card className="p-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between rounded-2xl px-5 py-4 text-left font-display text-lg font-semibold uppercase tracking-wide text-cream"
      >
        Histórico de ações
        <span aria-hidden="true" className="text-gold-300">{open ? '−' : '+'}</span>
      </button>
      {open ? (
        <div className="border-t border-white/8 px-5 pb-4 pt-2">
          {failed ? <p className="py-3 text-sm text-danger">Não foi possível carregar o histórico.</p> : null}
          {!failed && items === null ? <p className="py-3 text-sm text-cream/60">Carregando…</p> : null}
          {items && items.length === 0 ? <p className="py-3 text-sm text-cream/60">Nada registrado ainda.</p> : null}
          <ul className="divide-y divide-white/6">
            {items?.map((h) => (
              <li key={h.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                <span className="text-cream/90">{describeHistory(h)}</span>
                <span className="shrink-0 text-xs text-cream/50">
                  {formatTime(h.created_at)} · {h.actor_type === 'barber' ? 'barbeiro' : h.actor_type === 'customer' ? 'cliente' : 'sistema'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
