import { useEffect, useState } from 'react';
import { Button } from '../components/Button';
import { CancelDialog, CloseQueueDialog, PauseDialog, WalkinDialog } from '../components/admin/Dialogs';
import { DaySummaryCard } from '../components/admin/DaySummaryCard';
import { SettingsDialog } from '../components/admin/SettingsDialog';
import { TvSetupDialog } from '../components/admin/TvSetupDialog';
import { MusicCard } from '../components/admin/MusicCard';
import { NoticeCard } from '../components/admin/NoticeCard';
import { HistoryPanel } from '../components/admin/HistoryPanel';
import { StatCard } from '../components/admin/StatCard';
import { TicketRow } from '../components/admin/TicketRow';
import { useToast } from '../components/Toast';
import { Card, ErrorBox, inputClass, LiveDot, StatusBadge, StatusDot } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import { useLiveData } from '../hooks/useLiveData';
import {
  adminSetNextNumber,
  adminSetNotice,
  adminGetSettings,
  adminRecallTicket,
  adminSetNotice as setNoticeApi,
  getPublicQueue,
  adminAddWalkin,
  adminCallNext,
  adminCancelTicket,
  adminCloseQueue,
  adminDashboard,
  adminFinishService,
  adminMe,
  adminOpenQueue,
  adminPauseQueue,
  adminRestoreTicket,
  adminResumeQueue,
  adminSkipTicket,
  adminStartService,
} from '../lib/api';
import { friendlyMessage } from '../lib/errors';
import { formatQueueDate, formatStoredPhone, formatTicketNumber, whatsappLink } from '../lib/format';
import { Link, navigate } from '../lib/router';
import type { AdminDashboard, AdminMe, AdminTicket, Service, ShopInfo } from '../lib/types';

export function AdminPage() {
  const auth = useAuth();
  const [me, setMe] = useState<AdminMe | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const userId = auth.session?.user.id ?? null;

  useEffect(() => {
    document.title = 'Painel do barbeiro';
  }, []);

  // Rota protegida (a proteção real é feita pelo banco: RLS + checagem em cada função)
  useEffect(() => {
    if (!auth.loading && !auth.session) navigate('/admin/login', { replace: true });
  }, [auth.loading, auth.session]);

  useEffect(() => {
    if (!userId) {
      setMe(null);
      setMeError(null);
      return;
    }
    let cancelled = false;
    adminMe()
      .then((m) => !cancelled && setMe(m))
      .catch((e) => !cancelled && setMeError(friendlyMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (auth.loading || (userId && !me && !meError)) {
    return <p className="py-24 text-center text-cream/60">Carregando painel…</p>;
  }
  if (!auth.session) return null;

  if (meError || !me) {
    return (
      <main className="mx-auto max-w-sm px-4 py-16">
        <Card className="space-y-4 text-center">
          <h1 className="font-display text-2xl font-semibold text-gold-300">Sem acesso</h1>
          <p className="text-sm text-cream/80">{meError ?? 'Esta conta não pertence à equipe da barbearia.'}</p>
          <Button variant="outline" full onClick={() => void auth.signOut()}>
            Sair
          </Button>
        </Card>
      </main>
    );
  }

  return <Panel shop={me.barbershop} onSignOut={() => void auth.signOut()} />;
}

type Filter = 'queue' | 'done' | 'cancelled' | 'all';
const ACTIVE = ['waiting', 'called', 'in_service', 'skipped'];

function Panel({ shop, onSignOut }: { shop: ShopInfo; onSignOut: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [startNumber, setStartNumber] = useState(1);
  const [filter, setFilter] = useState<Filter>('queue');
  const [walkinOpen, setWalkinOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<AdminTicket | null>(null);
  const [closeOpen, setCloseOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tvOpen, setTvOpen] = useState(false);
  const [ytKey, setYtKey] = useState<string | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [pauseOpen, setPauseOpen] = useState(false);
  const loadKey = () => {
    void getPublicQueue(shop.slug)
      .then((r) => r.found && setServices(r.services ?? []))
      .catch(() => undefined);
    return adminGetSettings(shop.id)
      .then((st) => setYtKey(st.youtube_api_key ?? null))
      .catch(() => undefined);
  };
  useEffect(() => {
    void loadKey();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shop.id]);

  const { data, error, loading, live, refresh } = useLiveData<AdminDashboard>({
    fetcher: () => adminDashboard(shop.id),
    channel: `admin:${shop.id}`,
    subs: [
      { table: 'tickets', filter: `barbershop_id=eq.${shop.id}` },
      { table: 'queues', filter: `barbershop_id=eq.${shop.id}` },
    ],
    pollMs: 12000,
  });

  /** Executa uma ação, mostra o resultado e SEMPRE atualiza a tela (mesmo em erro). */
  async function run(key: string, action: () => Promise<unknown>, success?: string): Promise<boolean> {
    if (busy) return false;
    setBusy(key);
    try {
      await action();
      if (success) toast.show(success, 'success');
      return true;
    } catch (e) {
      toast.show(friendlyMessage(e), 'error');
      return false;
    } finally {
      await refresh();
      setBusy(null);
    }
  }

  if (loading && !data) return <p className="py-24 text-center text-cream/60">Carregando painel…</p>;
  if (!data) {
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <ErrorBox message={error?.message ?? 'Não foi possível carregar o painel.'} onRetry={() => void refresh()} />
      </main>
    );
  }

  const q = data.queue;
  const status = q?.status ?? null;
  const { counts, current } = data;
  // Ordem real da fila (quem perdeu a vez e voltou fica no fim)
  const tickets = [...data.tickets].sort((a, b) => (a.pos ?? a.number) - (b.pos ?? b.number));
  const nextWaiting = tickets.find((t) => t.status === 'waiting') ?? null;
  const isBusy = busy !== null;
  const canCall = status === 'open' && !current && nextWaiting !== null;

  const callHint = !q
    ? 'Abra a fila para começar.'
    : status === 'paused'
      ? 'Fila pausada: retome para chamar o próximo.'
      : status === 'closed'
        ? 'Expediente encerrado.'
        : current
          ? 'Finalize ou cancele o atendimento atual para chamar o próximo.'
          : nextWaiting
            ? `Próxima: ${formatTicketNumber(nextWaiting.number)} — ${nextWaiting.name}`
            : 'Ninguém aguardando.';

  const visible = tickets.filter((t) =>
    filter === 'all' ? true : filter === 'queue' ? ACTIVE.includes(t.status) : filter === 'done' ? t.status === 'done' : t.status === 'cancelled',
  );

  const copyLink = async (t: AdminTicket) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/senha/${t.token}`);
      toast.show(`Link da senha ${formatTicketNumber(t.number)} copiado.`, 'success');
    } catch {
      toast.show('Não foi possível copiar o link.', 'error');
    }
  };

  const filters: { id: Filter; label: string; n: number }[] = [
    { id: 'queue', label: 'Em fila', n: counts.waiting + counts.called + counts.in_service + counts.skipped },
    { id: 'done', label: 'Atendidas', n: counts.done },
    { id: 'cancelled', label: 'Canceladas', n: counts.cancelled },
    { id: 'all', label: 'Todas', n: counts.issued },
  ];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-16">
      {/* Cabeçalho */}
      <header className="flex flex-wrap items-center justify-between gap-3 py-5">
        <div className="flex items-center gap-3">
          <img src={shop.logo_url ?? '/logo.svg'} alt="" className="size-12 rounded-full" />
          <div>
            <h1 className="font-display text-2xl font-semibold text-cream">{shop.name}</h1>
            <p className="flex items-center gap-3 text-sm text-cream/60">
              <span>{q ? formatQueueDate(q.date) : 'Painel do barbeiro'}</span>
              <LiveDot live={live} />
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/b/${shop.slug}`} className="inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-semibold text-cream/75 hover:bg-white/5 hover:text-cream">
            Página do cliente
          </Link>
          <button
            type="button"
            onClick={() => setTvOpen(true)}
            className="inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-semibold text-cream/75 hover:bg-white/5 hover:text-cream"
          >
            Colocar na TV
          </button>
          <a
            href={`/b/${shop.slug}/qr`}
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-semibold text-cream/75 hover:bg-white/5 hover:text-cream"
          >
            QR Code
          </a>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-semibold text-cream/75 hover:bg-white/5 hover:text-cream"
          >
            Ajustes
          </button>
          <Button size="sm" variant="ghost" onClick={onSignOut}>
            Sair
          </Button>
        </div>
      </header>

      {error ? <div className="mb-4"><ErrorBox message={error.message} onRetry={() => void refresh()} /></div> : null}

      {/* Indicadores */}
      <section aria-label="Indicadores" className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <StatCard label="Senhas emitidas" value={counts.issued} testId="stat-issued" />
        <StatCard label="Aguardando" value={counts.waiting} testId="stat-waiting" />
        <StatCard label="Atendidos" value={counts.done} testId="stat-done" />
        <StatCard label="Cancelados" value={counts.cancelled} testId="stat-cancelled" />
        <StatCard label="Senha atual" value={formatTicketNumber(current?.number)} highlight testId="stat-current" />
      </section>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
        <NoticeCard
          notice={data.notice ?? null}
          busy={busy === 'notice-save' ? 'save' : busy === 'notice-clear' ? 'clear' : null}
          onSave={(text) =>
            run(
              text ? 'notice-save' : 'notice-clear',
              () => adminSetNotice(shop.id, text),
              text ? 'Recado publicado.' : 'Recado apagado.',
            )
          }
        />
        <MusicCard shopId={shop.id} slug={shop.slug} apiKey={ytKey} onOpenSettings={() => setSettingsOpen(true)} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          {/* Atendimento */}
          <Card>
            <h2 className="text-lg font-bold text-cream">Atendimento</h2>
            {current ? (
              <div className="mt-3 space-y-4" data-testid="current-card">
                <div className="flex items-center gap-4">
                  <span className="ticket-number text-7xl">{formatTicketNumber(current.number)}</span>
                  <div className="min-w-0">
                    <p className="truncate text-lg font-semibold">{current.name}</p>
                    {current.service ? <p className="text-sm font-semibold text-cream/80">{current.service}</p> : null}
                    <StatusBadge status={current.status} />
                    {current.phone ? (
                      <p className="mt-1 text-sm">
                        <a
                          className="text-gold-300 underline underline-offset-2"
                          href={whatsappLink(current.phone, `Olá ${current.name}! Sua vez na ${shop.name}.`)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {formatStoredPhone(current.phone)}
                        </a>
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="grid gap-2">
                  {current.status === 'called' ? (
                    <Button
                      variant="dark"
                      full
                      disabled={isBusy}
                      loading={busy === 'recall'}
                      onClick={() => void run('recall', () => adminRecallTicket(current.id), `Senha ${formatTicketNumber(current.number)} chamada de novo.`)}
                    >
                      Chamar de novo{current.recalls ? ` (${current.recalls + 1}ª vez)` : ''}
                    </Button>
                  ) : null}
                  {current.status === 'called' ? (
                    <Button size="lg" full disabled={isBusy} loading={busy === 'start'} onClick={() => void run('start', () => adminStartService(current.id), `Atendimento da senha ${formatTicketNumber(current.number)} iniciado.`)}>
                      Iniciar atendimento
                    </Button>
                  ) : (
                    <Button size="lg" full disabled={isBusy} loading={busy === 'finish'} onClick={() => void run('finish', () => adminFinishService(current.id), `Senha ${formatTicketNumber(current.number)} finalizada.`)}>
                      Finalizar atendimento
                    </Button>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" disabled={isBusy || current.status !== 'called'} loading={busy === 'skip'} onClick={() => void run('skip', () => adminSkipTicket(current.id), `Senha ${formatTicketNumber(current.number)} pulada.`)}>
                      Pular senha
                    </Button>
                    <Button variant="danger" disabled={isBusy} onClick={() => setCancelTarget(current)}>
                      Cancelar senha
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-cream/70" data-testid="no-current">Nenhum atendimento em andamento.</p>
            )}

            <div className="mt-4 space-y-2 border-t border-white/8 pt-4">
              <Button
                size="lg"
                full
                disabled={!canCall || isBusy}
                loading={busy === 'call'}
                onClick={() =>
                  void run('call', async () => {
                    const t = await adminCallNext(shop.id);
                    toast.show(`Chamando a senha ${formatTicketNumber(t.number)} — ${t.name}`, 'success');
                  })
                }
              >
                Chamar próximo
              </Button>
              <p className="text-center text-sm text-cream/60" data-testid="call-hint">{callHint}</p>
            </div>
          </Card>

          {/* Controle da fila */}
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-cream">Fila</h2>
              <StatusDot
                testId="queue-status"
                tone={status === 'open' ? 'ok' : status === 'paused' ? 'warn' : 'off'}
              >
                {status === 'open' ? 'Aberta' : status === 'paused' ? 'Pausada' : status === 'closed' ? 'Encerrada' : 'Não aberta'}
              </StatusDot>
            </div>

            {!q && !data.weekday_allowed ? (
              <p className="mt-3 rounded-lg border border-white/10 bg-white/5 p-3 text-sm text-cream/75">
                Hoje não é dia de atendimento por senha. A fila só pode ser aberta nos dias de funcionamento.
              </p>
            ) : null}

            <div className="mt-4 grid gap-2">
              {(status === null && data.weekday_allowed) || status === 'open' || status === 'paused' ? (
                <StartNumberField
                  key={q?.id ?? 'novo'}
                  initial={q ? q.last_number + 1 : startNumber}
                  issued={counts.issued}
                  firstNumber={tickets.length ? Math.min(...tickets.map((t) => t.number)) : null}
                  onChange={setStartNumber}
                  onSave={
                    q
                      ? (n, renumber) =>
                          void run(
                            'start-number',
                            () => adminSetNextNumber(shop.id, n, renumber),
                            renumber
                              ? `Senhas de hoje renumeradas. A primeira agora é ${formatTicketNumber(n)}.`
                              : `A próxima senha será ${formatTicketNumber(n)}.`,
                          )
                      : undefined
                  }
                  busy={busy === 'start-number'}
                />
              ) : null}
              {status === null || status === 'closed' ? (
                <Button size="lg" full disabled={isBusy || !data.weekday_allowed} loading={busy === 'open'} onClick={() => void run('open', () => adminOpenQueue(shop.id, status === null ? startNumber : null), status === 'closed' ? 'Fila reaberta.' : `Fila aberta, começando na senha ${formatTicketNumber(startNumber)}.`)}>
                  Abrir fila
                </Button>
              ) : null}
              {status === 'open' ? (
                <Button size="md" full variant="dark" disabled={isBusy} loading={busy === 'pause'} onClick={() => setPauseOpen(true)}>
                  Pausar fila
                </Button>
              ) : null}
              {status === 'paused' ? (
                <Button size="lg" full disabled={isBusy} loading={busy === 'resume'} onClick={() =>
                    void run(
                      'resume',
                      async () => {
                        await adminResumeQueue(shop.id);
                        // O recado da pausa sai sozinho quando a fila volta.
                        if (data.notice?.text.startsWith('Pausa')) await setNoticeApi(shop.id, '');
                      },
                      'Fila retomada.',
                    )
                  }>
                  Retomar fila
                </Button>
              ) : null}
              <Button size="md" full variant="dark" disabled={isBusy || (status !== 'open' && status !== 'paused')} onClick={() => setWalkinOpen(true)}>
                Adicionar cliente presencial
              </Button>
              {status === 'open' || status === 'paused' ? (
                <Button size="sm" variant="ghost" className="mx-auto mt-1 !text-danger" disabled={isBusy} onClick={() => setCloseOpen(true)}>
                  Encerrar expediente
                </Button>
              ) : null}
            </div>
          </Card>
        </div>

        {/* Lista */}
        <Card className="self-start">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-cream">Senhas</h2>
            <div role="tablist" aria-label="Filtro" className="flex flex-wrap gap-0.5 rounded-xl bg-ink/60 p-1">
              {filters.map((f) => (
                <button
                  key={f.id}
                  role="tab"
                  type="button"
                  aria-selected={filter === f.id}
                  onClick={() => setFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${filter === f.id ? 'bg-white/10 text-cream' : 'text-cream/55 hover:text-cream/80'}`}
                >
                  {f.label} ({f.n})
                </button>
              ))}
            </div>
          </div>

          {visible.length === 0 ? (
            <p className="py-8 text-center text-sm text-cream/55">Nenhuma senha aqui.</p>
          ) : (
            <ul className="mt-3 divide-y divide-white/[0.06]" data-testid="ticket-list">
              {visible.map((t) => (
                <TicketRow
                  key={t.id}
                  ticket={t}
                  busy={isBusy}
                  shopName={shop.name}
                  onSkip={(x) => void run(`skip-${x.id}`, () => adminSkipTicket(x.id), `Senha ${formatTicketNumber(x.number)} pulada.`)}
                  onRestore={(x) => void run(`restore-${x.id}`, () => adminRestoreTicket(x.id), `Senha ${formatTicketNumber(x.number)} voltou para o fim da fila.`)}
                  onCancel={setCancelTarget}
                  onCopyLink={(x) => void copyLink(x)}
                />
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-5 flex flex-col gap-5">
        {q ? <DaySummaryCard tickets={tickets} timeZone={data.timezone} defaultOpen={status === 'closed'} /> : null}
        <HistoryPanel shopId={shop.id} refreshKey={data} />
      </div>

      <TvSetupDialog open={tvOpen} slug={shop.slug} shopId={shop.id} onClose={() => setTvOpen(false)} />
      <SettingsDialog
        open={settingsOpen}
        shopId={shop.id}
        onClose={() => setSettingsOpen(false)}
        onSaved={(key) => {
          setYtKey(key); // a pesquisa de música já usa a chave nova, sem esperar recarregar
          toast.show('Ajustes salvos.', 'success');
          void refresh();
          void loadKey();
        }}
      />

      <PauseDialog
        open={pauseOpen}
        busy={busy === 'pause'}
        onClose={() => setPauseOpen(false)}
        onConfirm={async (reason, back) => {
          const ok = await run(
            'pause',
            async () => {
              await adminPauseQueue(shop.id);
              const text = `Pausa${reason ? ` para o ${reason}` : ''}.${back ? ` Volto às ${back}.` : ' Já volto.'}`;
              await setNoticeApi(shop.id, text);
            },
            'Fila pausada. Os clientes veem o aviso.',
          );
          if (ok) setPauseOpen(false);
        }}
      />
      <WalkinDialog
        open={walkinOpen}
        shopName={shop.name}
        onClose={() => setWalkinOpen(false)}
        services={services}
        onSubmit={async (name, phone, serviceId) => {
          const t = await adminAddWalkin(shop.id, name, phone, serviceId);
          void refresh();
          return t;
        }}
      />
      <CancelDialog
        ticket={cancelTarget}
        onClose={() => setCancelTarget(null)}
        onConfirm={async (t, reason) => {
          const ok = await run(`cancel-${t.id}`, () => adminCancelTicket(t.id, reason), `Senha ${formatTicketNumber(t.number)} cancelada.`);
          if (ok) setCancelTarget(null);
        }}
      />
      <CloseQueueDialog
        open={closeOpen}
        waiting={counts.waiting + counts.skipped}
        onClose={() => setCloseOpen(false)}
        onConfirm={async () => {
          const ok = await run('close', () => adminCloseQueue(shop.id), 'Expediente encerrado.');
          if (ok) setCloseOpen(false);
        }}
      />
    </main>
  );
}

/** Número da senha: a primeira do dia, ou a próxima com a fila já andando (com opção de renumerar). */
function StartNumberField({
  initial,
  issued,
  firstNumber,
  onChange,
  onSave,
  busy,
}: {
  initial: number;
  issued: number;
  firstNumber: number | null;
  onChange: (n: number) => void;
  onSave?: (n: number, renumber: boolean) => void;
  busy: boolean;
}) {
  const [value, setValue] = useState(String(initial));
  const [renumber, setRenumber] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Enquanto o barbeiro não mexe no campo, ele acompanha a fila (nova senha => próximo número).
  useEffect(() => {
    if (!dirty) setValue(String(renumber && firstNumber !== null ? firstNumber : initial));
  }, [initial, firstNumber, renumber, dirty]);
  const n = Number.parseInt(value, 10);
  const valid = Number.isInteger(n) && n >= 1 && n <= 9999;
  const hasTickets = issued > 0 && firstNumber !== null;
  const tooLow = hasTickets && !renumber && valid && n < initial;
  const unchanged = renumber ? n === firstNumber : n === initial;
  return (
    <div className="pb-2">
      <label htmlFor="start-number" className="block text-sm font-semibold text-cream">
        {hasTickets ? 'Próxima senha' : 'Primeira senha de hoje'}
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="start-number"
          inputMode="numeric"
          className={`${inputClass} !w-32 text-center text-lg font-bold`}
          value={value}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '').slice(0, 4);
            setValue(v);
            setDirty(true);
            const x = Number.parseInt(v, 10);
            if (x >= 1) onChange(x);
          }}
        />
        {onSave ? (
          <Button
            variant="dark"
            disabled={!valid || busy || unchanged || tooLow}
            loading={busy}
            onClick={() => {
              if (!valid) return;
              onSave(n, hasTickets && renumber);
              setDirty(false);
              setRenumber(false);
            }}
          >
            Salvar
          </Button>
        ) : null}
      </div>
      {hasTickets && onSave ? (
        <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 text-sm text-cream/85">
          <input
            type="checkbox"
            className="mt-0.5 size-5 accent-[var(--color-gold-500)]"
            checked={renumber}
            onChange={(e) => {
              setRenumber(e.target.checked);
              setDirty(false);
            }}
          />
          <span>
            {issued === 1 ? 'Renumerar a senha de hoje' : `Renumerar as ${issued} senhas de hoje`}
            {renumber && valid && firstNumber !== null ? (
              <> (a {String(firstNumber).padStart(3, '0')} vira {String(n).padStart(3, '0')}, e as outras seguem)</>
            ) : null}
          </span>
        </label>
      ) : null}
      <p className="mt-1.5 text-xs text-cream/55">
        {!hasTickets
          ? 'Continue de onde parou nas senhas de papel.'
          : renumber
            ? 'Os clientes continuam com o mesmo link e veem o número novo na hora.'
            : tooLow
              ? `Use um número a partir de ${String(initial).padStart(3, '0')}. Para trocar as que já saíram, marque "Renumerar".`
              : 'As senhas que já saíram ficam como estão.'}
      </p>
    </div>
  );
}
