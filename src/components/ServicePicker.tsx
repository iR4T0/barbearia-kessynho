import { formatPrice } from '../lib/format';
import type { Service } from '../lib/types';

/** Escolha do serviço (opcional) em botões grandes, com o preço. */
export function ServicePicker({
  services,
  value,
  onChange,
  label = 'Serviço (opcional)',
}: {
  services: Service[];
  value: string | null;
  onChange: (id: string | null) => void;
  label?: string;
}) {
  if (!services.length) return null;
  return (
    <fieldset>
      <legend className="mb-1.5 block text-sm font-semibold text-cream">{label}</legend>
      <div className="flex flex-wrap gap-2" role="radiogroup">
        {services.map((s) => {
          const on = value === s.id;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(on ? null : s.id)}
              className={`min-h-11 rounded-xl border px-3.5 text-left text-[15px] transition-colors ${
                on ? 'border-gold-500 bg-gold-500 text-white' : 'border-white/15 bg-white/5 text-cream hover:bg-white/10'
              }`}
            >
              <span className="font-semibold">{s.name}</span>
              {s.price_cents != null ? <span className={on ? 'text-white/85' : 'text-cream/60'}> · {formatPrice(s.price_cents)}</span> : null}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
