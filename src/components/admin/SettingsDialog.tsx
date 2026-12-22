import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CALL_SOUNDS, createAudio, playCallSound, type CallSoundType } from '../../lib/chime';
import { DAY_NAMES, fmtTime, hoursToText, parseHours, WEEK_ORDER, type DayHours } from '../../lib/hours';
import { adminGetSettings, adminSaveServices, adminSaveSettings } from '../../lib/api';
import { friendlyMessage } from '../../lib/errors';
import { formatPrice, formatStoredPhone, maskPhone, parsePrice } from '../../lib/format';
import { Button } from '../Button';
import { Modal } from '../Modal';
import { ErrorBox, Field, inputClass } from '../ui';

const DAYS = [
  { d: 1, label: 'Seg' },
  { d: 2, label: 'Ter' },
  { d: 3, label: 'Qua' },
  { d: 4, label: 'Qui' },
  { d: 5, label: 'Sex' },
  { d: 6, label: 'Sáb' },
  { d: 0, label: 'Dom' },
];

type Section = 'fila' | 'precos' | 'pagina' | 'tv';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'fila', label: 'Fila' },
  { id: 'precos', label: 'Preços' },
  { id: 'pagina', label: 'Página' },
  { id: 'tv', label: 'TV' },
];

/** Linha curta: nome à esquerda, campo pequeno à direita. */
function Row({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor: string; aria?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-[15px] font-semibold text-cream">
          {label}
        </label>
        {hint ? <p className="text-xs text-cream/50">{hint}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Horários de 30 em 30 min, das 5h às 23h30. */
const TIMES = Array.from({ length: 38 }, (_, i) => 300 + i * 30);
const withTime = (m: number) => (TIMES.includes(m) ? TIMES : [...TIMES, m].sort((a, b) => a - b));

/** Horário da barbearia, dia por dia: aberto ou fechado, abre e fecha. Vira o texto que a página mostra. */
function HoursEditor({ note, onChange }: { note: string; onChange: (text: string) => void }) {
  const parsed = parseHours(note);
  const [week, setWeek] = useState<DayHours[]>(() =>
    parsed ?? [null, { open: 480, close: 1140 }, { open: 480, close: 1140 }, { open: 480, close: 1140 }, { open: 480, close: 1140 }, { open: 480, close: 1140 }, { open: 480, close: 1140 }],
  );
  const update = (d: number, h: DayHours) => {
    const next = week.map((x, i) => (i === d ? h : x));
    setWeek(next);
    onChange(hoursToText(next));
  };
  return (
    <fieldset data-testid="hours-editor">
      <legend className="text-sm font-semibold text-cream">Horário de funcionamento</legend>
      {!parsed && note.trim() ? <p className="mt-1 text-xs text-amber-100">Antes estava escrito: "{note}". Confira os dias abaixo e salve.</p> : null}
      <ul className="mt-2 divide-y divide-white/8 rounded-xl bg-white/[0.03]">
        {WEEK_ORDER.map((d) => {
          const h = week[d];
          const open = !!h && h !== 'closed';
          return (
            <li key={d} className="flex min-h-12 items-center gap-2 px-3 py-1.5">
              <button
                type="button"
                role="switch"
                aria-checked={open}
                aria-label={`${DAY_NAMES[d]} aberto`}
                onClick={() => update(d, open ? 'closed' : { open: 480, close: d === 0 ? 720 : 1140 })}
                className={`relative h-6 w-10 shrink-0 rounded-full ${open ? 'bg-gold-500' : 'bg-white/15'}`}
              >
                <span className={`absolute top-0.5 size-5 rounded-full bg-white ${open ? 'left-[18px]' : 'left-0.5'}`} />
              </button>
              <span className={`w-[4.5rem] text-[15px] ${open ? 'font-semibold text-cream' : 'text-cream/45'}`}>{DAY_NAMES[d]}</span>
              {open ? (
                <span className="ml-auto flex items-center gap-1.5 text-sm text-cream/50">
                  <select
                    aria-label={`${DAY_NAMES[d]} abre`}
                    className="h-10 w-[5.2rem] rounded-lg border border-white/10 bg-ink/70 px-2 text-center text-[15px] text-cream"
                    value={h.open}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (v < h.close) update(d, { ...h, open: v });
                    }}
                  >
                    {withTime(h.open).map((t) => (
                      <option key={t} value={t}>
                        {fmtTime(t)}
                      </option>
                    ))}
                  </select>
                  às
                  <select
                    aria-label={`${DAY_NAMES[d]} fecha`}
                    className="h-10 w-[5.2rem] rounded-lg border border-white/10 bg-ink/70 px-2 text-center text-[15px] text-cream"
                    value={h.close}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (v > h.open) update(d, { ...h, close: v });
                    }}
                  >
                    {withTime(h.close).map((t) => (
                      <option key={t} value={t}>
                        {fmtTime(t)}
                      </option>
                    ))}
                  </select>
                </span>
              ) : (
                <span className="ml-auto text-sm text-cream/40">Fechado</span>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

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
  google_review_url: string;
  call_sound_on: boolean;
  call_sound_type: string;
  call_sound_volume: number;
  services: { id?: string; name: string; price: string }[];
}

/** Ajustes que o próprio barbeiro muda: dias da fila, limites e informações da página. */
export function SettingsDialog({ open, shopId, onClose, onSaved }: { open: boolean; shopId: string; onClose: () => void; onSaved: (youtubeKey: string | null) => void }) {
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState<Section>('fila');

  useEffect(() => {
    if (!open) return;
    setForm(null);
    setError(null);
    setSection('fila');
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
          google_review_url: s.google_review_url ?? '',
          call_sound_on: s.call_sound_on ?? true,
          call_sound_type: s.call_sound_type ?? 'recepcao',
          call_sound_volume: s.call_sound_volume ?? 70,
          services: (s.services ?? []).map((x) => ({ id: x.id, name: x.name, price: x.price_cents != null ? formatPrice(x.price_cents).replace('R$ ', '') : '' })),
        }),
      )
      .catch((e) => setError(friendlyMessage(e)));
  }, [open, shopId]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  // "Testar som": toca aqui no celular o mesmo som que a TV vai tocar.
  const audio = useRef<AudioContext | null>(null);
  function testSound() {
    if (!form) return;
    try {
      if (!audio.current) audio.current = createAudio();
      playCallSound(audio.current, form.call_sound_type as CallSoundType, form.call_sound_volume);
    } catch {
      /* aparelho sem som */
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    const items = form.services
      .filter((x) => x.name.trim() || x.price.trim())
      .map((x) => ({ id: x.id, name: x.name.trim(), price_cents: parsePrice(x.price), minutes: null }));
    const bad = items.find((x) => x.price_cents !== null && Number.isNaN(x.price_cents));
    if (bad) setSection('precos');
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
        <form onSubmit={submit}>
          {/* Um assunto por vez */}
          <div role="tablist" aria-label="Partes dos ajustes" className="-mx-5 -mt-1 mb-5 flex border-b border-white/10 px-5">
            {SECTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={section === t.id}
                onClick={() => setSection(t.id)}
                className={`-mb-px flex-1 border-b-2 py-2.5 text-sm font-semibold ${section === t.id ? 'border-gold-500 text-cream' : 'border-transparent text-cream/50'}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div hidden={section !== 'fila'} className="min-h-[22rem] space-y-6">
            <fieldset>
              <legend className="text-sm font-semibold text-cream">Dias com senha pelo celular</legend>
              <div className="mt-2 grid grid-cols-7 gap-1">
                {DAYS.map(({ d, label }) => {
                  const on = form.weekdays.includes(d);
                  return (
                    <label
                      key={d}
                      className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg text-[13px] font-semibold ${on ? 'bg-gold-500 text-white' : 'bg-white/5 text-cream/60'}`}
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
              <p className="mt-1.5 text-xs text-cream/55">Nos outros dias é por ordem de chegada.</p>
            </fieldset>

            <div className="divide-y divide-white/8 border-y border-white/8">
              <Row label="Senhas pelo celular por dia" htmlFor="set-limit" aria="Limite de senhas pelo celular por dia" hint="Vazio = sem limite">
                <input
                  id="set-limit"
                  aria-label="Limite de senhas pelo celular por dia"
                  inputMode="numeric"
                  className={`${inputClass} !w-28 text-center`}
                  value={form.daily_limit}
                  placeholder="Sem limite"
                  onChange={(e) => set('daily_limit', e.target.value.replace(/\D/g, '').slice(0, 3))}
                />
              </Row>
              <Row label="Senha pelo celular até" htmlFor="set-until" hint="Vazio = até encerrar">
                <input id="set-until" type="time" className={`${inputClass} !w-32 text-center`} value={form.online_until} onChange={(e) => set('online_until', e.target.value)} />
              </Row>
              <Row label="Tempo de um corte" htmlFor="set-minutes" hint="Depois o sistema aprende sozinho">
                <div className="relative w-28">
                  <input
                    id="set-minutes"
                    inputMode="numeric"
                    className={`${inputClass} pr-12 text-center`}
                    value={form.default_service_minutes}
                    onChange={(e) => set('default_service_minutes', e.target.value.replace(/\D/g, '').slice(0, 3))}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-cream/45">min</span>
                </div>
              </Row>
            </div>
          </div>

          <div hidden={section !== 'precos'} className="min-h-[22rem] space-y-3" aria-label="Serviços e preços">
            <p className="text-sm text-cream/60">Aparecem na página e na TV. O cliente escolhe o serviço ao pegar a senha.</p>
            {form.services.length === 0 ? <p className="rounded-xl bg-white/[0.04] px-4 py-5 text-center text-sm text-cream/55">Nenhum serviço ainda.</p> : null}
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
                <div className="relative w-28 shrink-0">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-cream/50">R$</span>
                  <input
                    aria-label={`Preço do serviço ${i + 1}`}
                    inputMode="decimal"
                    className={`${inputClass} pl-10`}
                    value={sv.price}
                    placeholder="35"
                    onChange={(e) => set('services', form.services.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))}
                  />
                </div>
                <button
                  type="button"
                  aria-label={`Tirar serviço ${i + 1}`}
                  className="grid size-10 shrink-0 place-items-center rounded-xl text-xl text-cream/45 hover:bg-white/5 hover:text-cream"
                  onClick={() => set('services', form.services.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
            ))}
            <Button variant="dark" full disabled={form.services.length >= 30} onClick={() => set('services', [...form.services, { name: '', price: '' }])}>
              Adicionar serviço
            </Button>
          </div>

          <div hidden={section !== 'pagina'} className="min-h-[22rem] space-y-5">
            <HoursEditor note={form.hours_note} onChange={(t) => set('hours_note', t)} />
            <Field label="Link de avaliação do Google" htmlFor="set-review" hint="Aparece para o cliente depois do corte e na TV. Pegue em Perfil da Empresa > Pedir avaliações, ou cole o link da barbearia no Google Maps.">
              <input id="set-review" inputMode="url" className={inputClass} value={form.google_review_url} placeholder="https://g.page/r/..." onChange={(e) => set('google_review_url', e.target.value.trim())} />
            </Field>
            <Field label="Endereço" htmlFor="set-address" hint="Abre no mapa quando o cliente toca.">
              <input id="set-address" className={inputClass} value={form.address} maxLength={160} placeholder="Rua, número, bairro, cidade" onChange={(e) => set('address', e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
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
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-cream/45">@</span>
                  <input id="set-instagram" className={`${inputClass} pl-8`} value={form.instagram} placeholder="kessynho07" onChange={(e) => set('instagram', e.target.value.trim().replace(/^@/, ''))} />
                </div>
              </Field>
            </div>
          </div>

          <div hidden={section !== 'tv'} className="min-h-[22rem] space-y-5">
            <fieldset data-testid="call-sound">
              <legend className="text-sm font-semibold text-cream">Som da chamada</legend>
              <div className="mt-1 divide-y divide-white/8 border-y border-white/8">
                <div className="flex items-center justify-between gap-3 py-3">
                  <span className="text-[15px] font-semibold text-cream">Tocar som ao chamar</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.call_sound_on}
                    aria-label="Tocar som ao chamar"
                    onClick={() => set('call_sound_on', !form.call_sound_on)}
                    className={`relative h-6 w-10 shrink-0 rounded-full ${form.call_sound_on ? 'bg-gold-500' : 'bg-white/15'}`}
                  >
                    <span className={`absolute top-0.5 size-5 rounded-full bg-white ${form.call_sound_on ? 'left-[18px]' : 'left-0.5'}`} />
                  </button>
                </div>
                {form.call_sound_on ? (
                  <>
                    <Row label="Som" htmlFor="set-sound">
                      <select
                        id="set-sound"
                        className="h-11 max-w-[13rem] rounded-lg border border-white/10 bg-ink/70 px-2 text-[15px] text-cream"
                        value={form.call_sound_type}
                        onChange={(e) => set('call_sound_type', e.target.value)}
                      >
                        {CALL_SOUNDS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </Row>
                    <div className="py-3">
                      <label htmlFor="set-volume" className="flex items-center justify-between text-[15px] font-semibold text-cream">
                        Volume <span className="tabular-nums text-cream/60" data-testid="call-volume">{form.call_sound_volume}%</span>
                      </label>
                      <input
                        id="set-volume"
                        type="range"
                        min={10}
                        max={100}
                        step={10}
                        className="mt-2 w-full accent-gold-500"
                        value={form.call_sound_volume}
                        onChange={(e) => set('call_sound_volume', Number(e.target.value))}
                      />
                    </div>
                    <div className="py-3">
                      <Button type="button" variant="outline" full onClick={testSound}>
                        Testar som
                      </Button>
                      <p className="mt-1.5 text-xs text-cream/50">Toca aqui no celular. Na TV, vale depois de salvar.</p>
                    </div>
                  </>
                ) : (
                  <p className="py-3 text-sm text-cream/55">A TV chama só na tela, sem som e sem voz.</p>
                )}
              </div>
            </fieldset>
            <Field label="Música de fundo (link do YouTube)" htmlFor="set-youtube" hint="Toca quando a fila de músicas está vazia. Playlist ou vídeo. Vazio = sem música.">
              <input
                id="set-youtube"
                inputMode="url"
                className={inputClass}
                value={form.tv_youtube}
                placeholder="https://www.youtube.com/playlist?list=..."
                onChange={(e) => set('tv_youtube', e.target.value)}
              />
            </Field>
            <Field label="Chave do YouTube (para pesquisar músicas)" htmlFor="set-ytkey" hint={form.youtube_api_key ? 'Chave colocada. A pesquisa de músicas está liberada.' : undefined}>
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
            {!form.youtube_api_key ? (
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
            ) : null}
          </div>

          {/* Salvar sempre à vista */}
          <div className="sticky bottom-0 -mx-5 -mb-5 mt-6 space-y-2 border-t border-white/10 bg-graphite-800 px-5 pb-5 pt-4">
            {error ? <ErrorBox message={error} /> : null}
            <Button type="submit" size="lg" full loading={busy}>
              Salvar ajustes
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
