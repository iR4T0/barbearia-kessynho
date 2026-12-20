import { useEffect, useState, type FormEvent } from 'react';
import { adminGetSettings, adminSaveSettings } from '../../lib/api';
import { friendlyMessage } from '../../lib/errors';
import { formatStoredPhone, maskPhone } from '../../lib/format';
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
}

/** Ajustes que o próprio barbeiro muda: dias da fila, limites e informações da página. */
export function SettingsDialog({ open, shopId, onClose, onSaved }: { open: boolean; shopId: string; onClose: () => void; onSaved: () => void }) {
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
        }),
      )
      .catch((e) => setError(friendlyMessage(e)));
  }, [open, shopId]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    setBusy(true);
    setError(null);
    try {
      await adminSaveSettings(shopId, { ...form });
      onSaved();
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
              label="Música na TV (link do YouTube)"
              htmlFor="set-youtube"
              hint="Cole o link de uma playlist ou de um vídeo. A música pausa sozinha quando você chama uma senha. Em branco = sem música."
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
