import { useEffect, useState, type FormEvent } from 'react';
import { adminGetSettings, adminSaveServices, adminSaveSettings } from '../../lib/api';
import { friendlyMessage } from '../../lib/errors';
import { formatPrice, formatStoredPhone, maskPhone, parsePrice } from '../../lib/format';
import { Button } from '../Button';
import { Modal } from '../Modal';
import { ErrorBox, Field, inputClass } from '../ui';

const DAYS = [
  { d: 0, label: 'Dom' },
  { d: 1, label: 'Seg' },
  { d: 2, label: 'Ter' },
  { d: 3, label: 'Qua' },
  { d: 4, label: 'Qui' },
  { d: 5, label: 'Sex' },
  { d: 6, label: 'Sáb' },
];

interface Form {
  weekdays: number[];
  daily_limit: string;
  online_until: string;
  default_service_minutes: string;
  hours_note: string;
  address: string;
  whatsapp: string;
  instagram: string;
  tv_youtube: string;
  youtube_api_key: string;
  services: { id?: string; name: string; price: string }[];
}

/** Ajustes que o próprio barbeiro muda: dias da fila, limites e informações da página. */
export function SettingsDialog({ open, shopId, onClose, onSaved }: { open: boolean; shopId: string; onClose: () => void; onSaved: (youtubeKey: string | null) => void }) {
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(null);
    setError(null);
    adminGetSettings(shopId)
      .then((s) =>
        setForm({
          weekdays: s.weekdays,
          daily_limit: s.daily_limit ? String(s.daily_limit) : '',
          online_until: s.online_until ?? '',
          default_service_minutes: String(s.default_service_minutes),
          hours_note: s.hours_note ?? '',
          address: s.address ?? '',
          whatsapp: s.whatsapp ? formatStoredPhone(s.whatsapp) : '',
          instagram: s.instagram ?? '',
          tv_youtube: s.tv_youtube ?? '',
          youtube_api_key: s.youtube_api_key ?? '',
          services: (s.services ?? []).map((x) => ({ id: x.id, name: x.name, price: x.price_cents != null ? formatPrice(x.price_cents).replace('R$ ', '') : '' })),
        }),
      )
      .catch((e) => setError(friendlyMessage(e)));
  }, [open, shopId]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    const items = form.services
      .filter((x) => x.name.trim() || x.price.trim())
      .map((x) => ({ id: x.id, name: x.name.trim(), price_cents: parsePrice(x.price), minutes: null }));
    const bad = items.find((x) => x.price_cents !== null && Number.isNaN(x.price_cents));
    if (bad) return setError(`Preço inválido em "${bad.name || 'serviço'}". Use só números, ex.: 35 ou 35,50.`);
    if (items.some((x) => x.name.length < 2)) return setError('Cada serviço precisa de um nome.');
    setBusy(true);
    setError(null);
    try {
      const { services: _ignored, ...rest } = form;
      await adminSaveSettings(shopId, rest);
      await adminSaveServices(shopId, items);
      onSaved(rest.youtube_api_key || null);
      onClose();
    } catch (err) {
      setError(friendlyMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title="Ajustes" onClose={() => !busy && onClose()}>
      {!form ? (
        error ? <ErrorBox message={error} /> : <p className="py-6 text-center text-cream/60">Carregando…</p>
      ) : (
        <form onSubmit={submit} className="space-y-6">
          <section className="space-y-4">
            <h3 className="font-bold text-cream">Fila por senha</h3>
            <fieldset>
              <legend className="text-sm font-semibold text-cream">Dias em que a fila funciona</legend>
              <div className="mt-2 grid grid-cols-7 gap-1.5">
                {DAYS.map(({ d, label }) => {
                  const on = form.weekdays.includes(d);
                  return (
                    <label
                      key={d}
                      className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg text-sm font-semibold ${on ? 'bg-gold-500 text-white' : 'bg-white/5 text-cream/70'}`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={on}
                        onChange={() => set('weekdays', on ? form.weekdays.filter((x) => x !== d) : [...form.weekdays, d])}
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <Field label="Limite de senhas pelo celular por dia" htmlFor="set-limit" hint="Em branco = sem limite. Você sempre pode adicionar cliente no balcão.">
              <input
                id="set-limit"
                inputMode="numeric"
                className={inputClass}
                value={form.daily_limit}
                placeholder="Sem limite"
                onChange={(e) => set('daily_limit', e.target.value.replace(/\D/g, '').slice(0, 3))}
              />
            </Field>
            <Field label="Parar de pegar senha pelo celular às" htmlFor="set-until" hint="Em branco = até você encerrar o expediente.">
              <input id="set-until" type="time" className={inputClass} value={form.online_until} onChange={(e) => set('online_until', e.target.value)} />
            </Field>
            <Field label="Tempo médio de um corte (minutos)" htmlFor="set-minutes" hint="Usado na espera estimada até o sistema aprender com os cortes do dia.">
              <input
                id="set-minutes"
                inputMode="numeric"
                className={inputClass}
                value={form.default_service_minutes}
                onChange={(e) => set('default_service_minutes', e.target.value.replace(/\D/g, '').slice(0, 3))}
              />
            </Field>
          </section>

          <section className="space-y-3 border-t border-white/10 pt-5" aria-label="Serviços e preços">
            <h3 className="font-bold text-cream">Serviços e preços</h3>
            <p className="text-sm text-cream/60">Aparecem na página do cliente, e ele escolhe o serviço ao pegar a senha.</p>
            {form.services.map((sv, i) => (
              <div key={sv.id ?? `novo-${i}`} className="flex items-center gap-2">
                <input
                  aria-label={`Serviço ${i + 1}`}
                  className={inputClass}
                  value={sv.name}
                  maxLength={60}
                  placeholder="Ex.: Corte"
                  onChange={(e) => set('services', form.services.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                />
                <div className="relative w-32 shrink-0">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-cream/50">R$</span>
                  <input
                    aria-label={`Preço do serviço ${i + 1}`}
                    inputMode="decimal"
                    className={`${inputClass} pl-9`}
                    value={sv.price}
                    placeholder="35"
                    onChange={(e) => set('services', form.services.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))}
                  />
                </div>
                <button
                  type="button"
                  aria-label={`Tirar serviço ${i + 1}`}
                  className="grid size-11 shrink-0 place-items-center rounded-xl text-xl text-cream/55 hover:bg-white/5 hover:text-cream"
                  onClick={() => set('services', form.services.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
            ))}
            <Button variant="dark" size="sm" disabled={form.services.length >= 30} onClick={() => set('services', [...form.services, { name: '', price: '' }])}>
              Adicionar serviço
            </Button>
          </section>

          <section className="space-y-4 border-t border-white/10 pt-5">
            <h3 className="font-bold text-cream">Informações da página</h3>
            <Field label="Horário de funcionamento" htmlFor="set-hours" hint="Separe por ponto. Ex.: Seg a sáb, das 8h às 19h. Dom, das 8h às 12h.">
              <input id="set-hours" className={inputClass} value={form.hours_note} maxLength={120} onChange={(e) => set('hours_note', e.target.value)} />
            </Field>
            <Field label="Endereço" htmlFor="set-address" hint="Abre no mapa quando o cliente toca.">
              <input id="set-address" className={inputClass} value={form.address} maxLength={160} placeholder="Rua, número, bairro, cidade" onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label="WhatsApp" htmlFor="set-whatsapp">
              <input
                id="set-whatsapp"
                type="tel"
                inputMode="tel"
                className={inputClass}
                value={form.whatsapp}
                placeholder="(28) 99999-0000"
                onChange={(e) => set('whatsapp', maskPhone(e.target.value))}
              />
            </Field>
            <Field label="Instagram" htmlFor="set-instagram">
              <input id="set-instagram" className={inputClass} value={form.instagram} placeholder="kessynho07" onChange={(e) => set('instagram', e.target.value.trim())} />
            </Field>
          </section>

          <section className="space-y-4 border-t border-white/10 pt-5">
            <h3 className="font-bold text-cream">Tela da TV</h3>
            <Field
              label="Música de fundo (link do YouTube)"
              htmlFor="set-youtube"
              hint="Toca quando a fila de músicas do painel está vazia. Cole o link de uma playlist ou de um vídeo. Em branco = sem música."
            >
              <input
                id="set-youtube"
                inputMode="url"
                className={inputClass}
                value={form.tv_youtube}
                placeholder="https://www.youtube.com/playlist?list=..."
                onChange={(e) => set('tv_youtube', e.target.value)}
              />
            </Field>
            <Field label="Chave do YouTube (para pesquisar músicas)" htmlFor="set-ytkey">
              <input
                id="set-ytkey"
                className={`${inputClass} font-mono text-sm`}
                value={form.youtube_api_key}
                autoComplete="off"
                spellCheck={false}
                placeholder="AIza..."
                onChange={(e) => set('youtube_api_key', e.target.value.trim())}
              />
            </Field>
            <details className="rounded-xl bg-white/5 p-3 text-sm text-cream/75">
              <summary className="cursor-pointer font-semibold text-cream">Como pegar a chave (grátis, 5 minutos)</summary>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5">
                <li>
                  Abra{' '}
                  <a className="text-gold-300 underline" href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">
                    esta página do Google
                  </a>{' '}
                  e entre com sua conta do Gmail.
                </li>
                <li>Se pedir, crie um projeto (qualquer nome, ex.: Barbearia).</li>
                <li>Toque em <strong>Ativar</strong> (YouTube Data API v3).</li>
                <li>
                  Vá em <strong>Credenciais</strong>, toque em <strong>Criar credenciais</strong> e depois em <strong>Chave de API</strong>.
                </li>
                <li>Copie a chave (começa com AIza) e cole aqui. Depois toque em Salvar ajustes.</li>
              </ol>
              <p className="mt-2 text-xs text-cream/55">Dá umas 100 pesquisas por dia sem pagar nada. Colar link funciona sem chave.</p>
            </details>
          </section>

          {error ? <ErrorBox message={error} /> : null}
          <div className="flex flex-col gap-2">
            <Button type="submit" size="lg" full loading={busy}>
              Salvar ajustes
            </Button>
            <Button variant="ghost" full disabled={busy} onClick={onClose}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
