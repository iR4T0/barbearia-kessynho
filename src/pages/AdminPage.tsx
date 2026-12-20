import { useEffect, useState } from 'react';
import { Button } from '../components/Button';
import { CancelDialog, CloseQueueDialog, PauseDialog, WalkinDialog } from '../components/admin/Dialogs';
import { DaySummaryCard } from '../components/admin/DaySummaryCard';
import { SettingsDialog } from '../components/admin/SettingsDialog';
import { TvSetupDialog } from '../components/admin/TvSetupDialog';
import { MusicCard } from '../components/admin/MusicCard';
import { NoticeCard } from '../components/admin/NoticeCard';
import { HistoryPanel } from '../components/admin/HistoryPanel';
import { TicketRow } from '../components/admin/TicketRow';
import { useToast } from '../components/Toast';
import { Card, ErrorBox, inputClass, StatusDot } from '../components/ui';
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
  adminAdvance,
  adminCancelTicket,
  adminCloseQueue,
  adminDashboard,
  adminMe,
  adminOpenQueue,
  adminPauseQueue,
  adminRestoreTicket,
  adminResumeQueue,
  adminSkipTicket,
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
  const [tvCode, setTvCode] = useState<string | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('fila');
  const loadKey = () => {
    void getPublicQueue(shop.slug)
      .then((r) => r.found && setServices(r.services ?? []))
      .catch(() => undefined);
    return adminGetSettings(shop.id)
      .then((st) => {
        setYtKey(st.youtube_api_key ?? null);
        setTvCode(st.tv_code ?? null);
      })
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
  // Um botão só, igual à TV: chamar o próximo já finaliza quem está na cadeira.
  const canCall = (status === 'open' && nextWaiting !== null) || (!!current && (status === 'open' || status === 'paused'));

  const callHint = !q
    ? 'Abra a fila para começar.'
    : status === 'paused'
      ? 'Fila pausada: retome para chamar o próximo.'
      : status === 'closed'
        ? 'Expediente encerrado.'
        : current
          ? nextWaiting
            ? `Finaliza a ${formatTicketNumber(current.number)} e chama a ${formatTicketNumber(nextWaiting.number)}, ${nextWaiting.name}`
            : 'Ninguém esperando: só finaliza o atendimento.'
          : nextWaiting
            ? `Próxima: ${formatTicketNumber(nextWaiting.number)}, ${nextWaiting.name}`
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
  ];

  const queueLabel = status === 'open' ? 'Fila aberta' : status === 'paused' ? 'Fila pausada' : status === 'closed' ? 'Fila encerrada' : 'Fila não aberta';
  const queueReady = status === 'open' || status === 'paused';

  return (
    <main className="mx-auto w-full max-w-xl overflow-x-clip px-4 pb-20">
      {/* Cabeçalho: nome, dia, estado da fila e o menu com o resto */}
      <header className="relative flex items-center gap-3 py-4">
        <img src={shop.logo_url ?? '/logo.svg'} alt="" className="size-10 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-lg font-semibold text-cream">{shop.name}</h1>
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-cream/55">
            <span className="hidden sm:inline">{q ? formatQueueDate(q.date) : 'Painel do barbeiro'}</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <StatusDot testId="queue-status" tone={status === 'open' ? (live ? 'ok' : 'warn') : status === 'paused' ? 'warn' : 'off'} small>
              {status === 'open' ? 'Aberta' : status === 'paused' ? 'Pausada' : status === 'closed' ? 'Encerrada' : 'Não aberta'}
            </StatusDot>
          </p>
        </div>
        <button
          type="button"
          aria-expanded={menuOpen}
          aria-label="Menu"
          onClick={() => setMenuOpen((v) => !v)}
          className="flex h-10 items-center gap-2 rounded-full bg-white/[0.06] px-4 text-sm font-semibold text-cream hover:bg-white/10"
        >
          <svg viewBox="0 0 20 20" className="size-4" fill="currentColor" aria-hidden="true"><path d="M3 5h14v1.6H3zM3 9.2h14v1.6H3zM3 13.4h14V15H3z" /></svg>
          Menu
        </button>
        {menuOpen ? (
          <>
            <button type="button" aria-label="Fechar menu" className="fixed inset-0 z-30 cursor-default" onClick={() => setMenuOpen(false)} />
            <nav aria-label="Menu" className="absolute right-0 top-16 z-40 w-64 overflow-hidden rounded-2xl border border-white/10 bg-graphite-800 py-1 shadow-2xl">
              <button type="button" className={menuItem} onClick={() => { setMenuOpen(false); setTvOpen(true); }}>
                Colocar na TV
                {tvCode ? <span className="text-xs font-medium text-cream/50" data-testid="nav-tv-code">código {tvCode}</span> : null}
              </button>
              <Link to={`/b/${shop.slug}`} className={menuItem}>
                Página do cliente
              </Link>
              <a href={`/b/${shop.slug}/qr`} target="_blank" rel="noopener" className={menuItem} onClick={() => setMenuOpen(false)}>
                QR Code
              </a>
              <button type="button" className={menuItem} onClick={() => { setMenuOpen(false); setSettingsOpen(true); }}>
                Ajustes
              </button>
              <div className="my-1 border-t border-white/8" />
              <button type="button" className={`${menuItem} !text-cream/60`} onClick={onSignOut}>
                Sair
              </button>
            </nav>
          </>
        ) : null}
      </header>

      {error ? <div className="mb-4"><ErrorBox message={error.message} onRetry={() => void refresh()} /></div> : null}

      {/* Atendimento: o que o barbeiro mais usa, sempre em cima */}
      <section aria-label="Atendimento" className="rounded-3xl bg-graphite-800/70 p-5">
        {!queueReady ? (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-cream">{status === 'closed' ? 'Expediente encerrado' : 'Fila fechada'}</h2>
              <p className="mt-1 text-sm text-cream/60">
                {!q && !data.weekday_allowed
                  ? 'Hoje não é dia de atendimento por senha. A fila só abre nos dias de funcionamento.'
                  : status === 'closed'
                    ? 'Se precisar, dá para reabrir a fila de hoje.'
                    : 'Abra a fila para os clientes pegarem senha.'}
              </p>
            </div>
            {status === null && data.weekday_allowed ? (
              <StartNumberField
                key="novo"
                initial={startNumber}
                issued={0}
                firstNumber={null}
                onChange={setStartNumber}
                busy={false}
              />
            ) : null}
            <Button size="lg" full disabled={isBusy || !data.weekday_allowed} loading={busy === 'open'} onClick={() => void run('open', () => adminOpenQueue(shop.id, status === null ? startNumber : null), status === 'closed' ? 'Fila reaberta.' : `Fila aberta, começando na senha ${formatTicketNumber(startNumber)}.`)}>
              Abrir fila
            </Button>
          </div>
        ) : (
          <>
            {current ? (
              <div data-testid="current-card">
                <div className="flex items-center gap-4">
                  <span className="ticket-number text-6xl">{formatTicketNumber(current.number)}</span>
                  <div className="min-w-0">
                    <p className="truncate text-lg font-semibold text-cream">{current.name}</p>
                    <p className="text-sm text-cream/60">
                      {current.service ? <span className="font-semibold text-cream/80">{current.service} · </span> : null}
                      {current.status === 'called' ? (current.recalls ? `chamada ${current.recalls + 1}ª vez` : 'chamada') : 'na cadeira'}
                    </p>
                    {current.phone ? (
                      <a
                        className="text-sm text-gold-300 underline underline-offset-2"
                        href={whatsappLink(current.phone, `Olá ${current.name}! Sua vez na ${shop.name}.`)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {formatStoredPhone(current.phone)}
                      </a>
                    ) : null}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {current.status === 'called' ? (
                    <Button size="sm" variant="dark" disabled={isBusy} loading={busy === 'recall'} onClick={() => void run('recall', () => adminRecallTicket(current.id), `Senha ${formatTicketNumber(current.number)} chamada de novo.`)}>
                      Chamar de novo
                    </Button>
                  ) : null}
                  {current.status === 'called' ? (
                    <Button
                      size="sm"
                      variant="dark"
                      disabled={isBusy}
                      loading={busy === 'no-show'}
                      onClick={() =>
                        void run('no-show', async () => {
                          const t = await adminAdvance(shop.id, 'no_show');
                          toast.show(
                            t ? `Senha ${formatTicketNumber(current.number)} perdeu a vez. Chamando ${formatTicketNumber(t.number)}, ${t.name}.` : `Senha ${formatTicketNumber(current.number)} perdeu a vez.`,
                            'success',
                          );
                        })
                      }
                    >
                      Não veio
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" className="!text-danger" disabled={isBusy} onClick={() => setCancelTarget(current)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-cream/70" data-testid="no-current">Ninguém na cadeira agora.</p>
            )}

            <div className="mt-5 space-y-2">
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
              <Button
                size="lg"
                full
                variant={status === 'paused' ? 'dark' : 'gold'}
                disabled={!canCall || isBusy}
                loading={busy === 'call'}
                onClick={() =>
                  void run('call', async () => {
                    const t = await adminAdvance(shop.id, 'next');
                    toast.show(t ? `Chamando a senha ${formatTicketNumber(t.number)}, ${t.name}.` : 'Atendimento finalizado.', 'success');
                  })
                }
              >
                {current && !(status === 'open' && nextWaiting) ? 'Finalizar atendimento' : 'Chamar próximo'}
              </Button>
              <p className="text-center text-sm text-cream/55" data-testid="call-hint">{callHint}</p>
            </div>
          </>
        )}
      </section>

      {/* Números do dia numa frase só */}
      <p aria-label="Números de hoje" className="mt-3 flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-cream/55">
        <span><b data-testid="stat-waiting" className="font-semibold text-cream">{counts.waiting}</b> esperando</span>
        <span><b data-testid="stat-done" className="font-semibold text-cream">{counts.done}</b> atendidos</span>
        <span><b data-testid="stat-cancelled" className="font-semibold text-cream">{counts.cancelled}</b> cancelados</span>
        <span><b data-testid="stat-issued" className="font-semibold text-cream">{counts.issued}</b> senhas</span>
      </p>

      {/* Abas: um assunto por vez */}
      <div role="tablist" aria-label="Seções" className="sticky top-0 z-20 -mx-4 mt-5 flex border-b border-white/8 bg-ink/95 px-4 backdrop-blur">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px flex-1 border-b-2 py-3 text-sm font-semibold ${tab === t.id ? 'border-gold-500 text-cream' : 'border-transparent text-cream/50 hover:text-cream/80'}`}
          >
            {t.label}
            {t.id === 'recado' && data.notice ? <span className="ml-1.5 inline-block size-1.5 rounded-full bg-gold-500 align-middle" aria-hidden="true" /> : null}
          </button>
        ))}
      </div>

      <div className="pt-5">
        {tab === 'fila' ? (
          <div className="space-y-8">
            <section>
              <div className="flex items-center justify-between gap-2">
                <div role="tablist" aria-label="Filtro" className="flex gap-1 overflow-x-auto">
                  {filters.map((f) => (
                    <button
                      key={f.id}
                      role="tab"
                      type="button"
                      aria-selected={filter === f.id}
                      onClick={() => setFilter(f.id)}
                      className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${filter === f.id ? 'bg-white/10 text-cream' : 'text-cream/50 hover:text-cream/80'}`}
                    >
                      {f.label} ({f.n})
                    </button>
                  ))}
                </div>
              </div>
              {visible.length === 0 ? (
                <p className="py-8 text-center text-sm text-cream/50">Nenhuma senha aqui.</p>
              ) : (
                <ul className="mt-2 divide-y divide-white/[0.06]" data-testid="ticket-list">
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
              {queueReady ? (
                <Button full variant="dark" className="mt-3" disabled={isBusy} onClick={() => setWalkinOpen(true)}>
                  Adicionar cliente presencial
                </Button>
              ) : null}
            </section>

            {queueReady ? (
              <section className="space-y-4 border-t border-white/8 pt-6">
                <h2 className="text-base font-semibold text-cream">{queueLabel}</h2>
                <StartNumberField
                  key={q?.id ?? 'novo'}
                  initial={q ? q.last_number + 1 : startNumber}
                  issued={counts.issued}
                  firstNumber={tickets.length ? Math.min(...tickets.map((t) => t.number)) : null}
                  onChange={setStartNumber}
                  onSave={(n, renumber) =>
                    void run(
                      'start-number',
                      () => adminSetNextNumber(shop.id, n, renumber),
                      renumber ? `Senhas de hoje renumeradas. A primeira agora é ${formatTicketNumber(n)}.` : `A próxima senha será ${formatTicketNumber(n)}.`,
                    )
                  }
                  busy={busy === 'start-number'}
                />
                <div className="flex flex-wrap gap-2">
                  {status === 'open' ? (
                    <Button variant="dark" disabled={isBusy} loading={busy === 'pause'} onClick={() => setPauseOpen(true)}>
                      Pausar fila
                    </Button>
                  ) : null}
                  <Button variant="ghost" className="!text-danger" disabled={isBusy} onClick={() => setCloseOpen(true)}>
                    Encerrar expediente
                  </Button>
                </div>
              </section>
            ) : null}
          </div>
        ) : null}

        {tab === 'recado' ? (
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
        ) : null}

        {tab === 'musica' ? <MusicCard shopId={shop.id} slug={shop.slug} apiKey={ytKey} onOpenSettings={() => setSettingsOpen(true)} /> : null}

        {tab === 'dia' ? (
          <div className="space-y-6">
            {q ? <DaySummaryCard tickets={tickets} timeZone={data.timezone} defaultOpen /> : <p className="text-sm text-cream/55">O resumo aparece depois que a fila de hoje abrir.</p>}
            <HistoryPanel shopId={shop.id} refreshKey={data} />
          </div>
        ) : null}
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

const menuItem = 'flex w-full flex-col items-start px-4 py-3 text-left text-sm font-semibold text-cream hover:bg-white/[0.06]';

type Tab = 'fila' | 'recado' | 'musica' | 'dia';
const TABS: { id: Tab; label: string }[] = [
  { id: 'fila', label: 'Fila' },
  { id: 'recado', label: 'Recado' },
  { id: 'musica', label: 'Música' },
  { id: 'dia', label: 'Dia' },
];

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
