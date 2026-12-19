-- =============================================================================
-- 0001_schema.sql — Esquema base do sistema de senhas da barbearia
-- =============================================================================
-- Convenções
--   * Todas as escritas passam por funções RPC (SECURITY DEFINER) que validam
--     tudo no banco. Nenhuma tabela aceita INSERT/UPDATE/DELETE direto de
--     clientes (ver 0005_security.sql).
--   * weekday segue o padrão do Postgres (extract(dow)): 0 = domingo … 6 = sábado.
-- =============================================================================

create type public.queue_status  as enum ('open', 'paused', 'closed');
create type public.ticket_status as enum ('waiting', 'called', 'in_service', 'done', 'skipped', 'cancelled');
create type public.ticket_source as enum ('online', 'walk_in');
create type public.staff_role    as enum ('owner', 'barber');

-- ---------------------------------------------------------------------------
-- Barbearias
-- ---------------------------------------------------------------------------
create table public.barbershops (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 2 and 80),
  slug       text not null unique
             check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  logo_url   text check (logo_url is null or logo_url ~ '^(https://|/)'),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Configurações (uma linha por barbearia)
-- ---------------------------------------------------------------------------
create table public.barbershop_settings (
  barbershop_id      uuid primary key references public.barbershops(id) on delete cascade,
  timezone           text     not null default 'America/Sao_Paulo',
  -- Quando faltarem N pessoas à frente, o cliente recebe "Sua vez está chegando!"
  alert_threshold    smallint not null default 2  check (alert_threshold between 1 and 10),
  -- Limite de senhas aguardando ao mesmo tempo (proteção contra lotação/abuso)
  max_waiting        smallint not null default 60 check (max_waiting between 1 and 500),
  -- Máximo de senhas ONLINE emitidas por minuto (proteção contra flood)
  online_burst_limit smallint not null default 20 check (online_burst_limit between 1 and 200),
  updated_at         timestamptz not null default now()
);

create function public.validate_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = new.timezone) then
    raise exception 'INVALID_TIMEZONE';
  end if;
  return new;
end;
$$;

create trigger barbershop_settings_validate_tz
  before insert or update of timezone on public.barbershop_settings
  for each row execute function public.validate_timezone();

-- ---------------------------------------------------------------------------
-- Dias de funcionamento (agenda semanal). Por padrão apenas o sábado (6).
-- ---------------------------------------------------------------------------
create table public.operating_days (
  barbershop_id uuid     not null references public.barbershops(id) on delete cascade,
  weekday       smallint not null check (weekday between 0 and 6),
  is_active     boolean  not null default false,
  primary key (barbershop_id, weekday)
);

-- ---------------------------------------------------------------------------
-- Equipe (quem pode acessar o painel administrativo)
-- ---------------------------------------------------------------------------
create table public.barbershop_staff (
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  role          public.staff_role not null default 'owner',
  created_at    timestamptz not null default now(),
  primary key (barbershop_id, user_id)
);
create index barbershop_staff_user_idx on public.barbershop_staff (user_id);

-- ---------------------------------------------------------------------------
-- Filas: uma por barbearia por dia. A numeração é por fila => cada sábado
-- recomeça em 001 e pausar NÃO reinicia (last_number só cresce).
-- ---------------------------------------------------------------------------
create table public.queues (
  id            uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  queue_date    date not null,
  status        public.queue_status not null default 'open',
  last_number   integer not null default 0 check (last_number >= 0),
  opened_at     timestamptz not null default now(),
  paused_at     timestamptz,
  closed_at     timestamptz,
  created_at    timestamptz not null default now(),
  unique (barbershop_id, queue_date)
);

-- ---------------------------------------------------------------------------
-- Senhas
-- ---------------------------------------------------------------------------
create table public.tickets (
  id             uuid primary key default gen_random_uuid(),
  queue_id       uuid not null references public.queues(id) on delete cascade,
  barbershop_id  uuid not null references public.barbershops(id) on delete cascade,
  number         integer not null check (number > 0),
  customer_name  text not null check (char_length(customer_name) between 1 and 60),
  customer_phone text check (customer_phone ~ '^[0-9]{10,11}$'),
  source         public.ticket_source not null,
  status         public.ticket_status not null default 'waiting',
  -- Token individual (244 bits) que dá acesso somente ao acompanhamento desta senha
  public_token   text not null unique check (public_token ~ '^[0-9a-f]{64}$'),
  -- Chave de idempotência enviada pelo navegador (evita duplo clique / retry de rede)
  request_id     uuid,
  issued_at      timestamptz not null,
  called_at      timestamptz,
  started_at     timestamptz,
  finished_at    timestamptz,
  skipped_at     timestamptz,
  cancelled_at   timestamptz,
  cancel_reason  text check (cancel_reason is null or char_length(cancel_reason) <= 200),
  created_by     uuid references auth.users(id) on delete set null,
  unique (queue_id, number),
  unique (queue_id, request_id)
);

create index tickets_queue_status_number_idx on public.tickets (queue_id, status, number);
create index tickets_barbershop_idx          on public.tickets (barbershop_id);

-- Garantia no nível do banco: só UMA senha chamada/em atendimento por fila.
create unique index tickets_one_active_per_queue_uidx
  on public.tickets (queue_id)
  where status in ('called', 'in_service');

-- Garantia no nível do banco: o mesmo telefone não tem duas senhas ativas na fila.
create unique index tickets_active_phone_uidx
  on public.tickets (queue_id, customer_phone)
  where customer_phone is not null
    and status in ('waiting', 'called', 'in_service', 'skipped');

-- ---------------------------------------------------------------------------
-- Estado público da fila: SÓ dados não sensíveis (sem nomes nem telefones).
-- É a única tabela que clientes anônimos podem ler / assinar no Realtime.
-- ---------------------------------------------------------------------------
create table public.queue_public_state (
  queue_id       uuid primary key references public.queues(id) on delete cascade,
  barbershop_id  uuid not null references public.barbershops(id) on delete cascade,
  queue_date     date not null,
  status         public.queue_status not null,
  current_number integer,
  waiting_count  integer not null default 0,
  issued_count   integer not null default 0,
  done_count     integer not null default 0,
  next_numbers   integer[] not null default '{}',
  updated_at     timestamptz not null default now()
);
create index queue_public_state_shop_idx on public.queue_public_state (barbershop_id, queue_date desc);

-- ---------------------------------------------------------------------------
-- Histórico de ações (auditoria). Nunca guarda telefone.
-- ---------------------------------------------------------------------------
create table public.action_log (
  id            bigint generated always as identity primary key,
  barbershop_id uuid not null references public.barbershops(id) on delete cascade,
  queue_id      uuid references public.queues(id) on delete set null,
  ticket_id     uuid references public.tickets(id) on delete set null,
  actor_id      uuid references auth.users(id) on delete set null,
  actor_type    text not null check (actor_type in ('barber', 'customer', 'system')),
  action        text not null,
  details       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index action_log_shop_created_idx on public.action_log (barbershop_id, created_at desc);
create index action_log_ticket_idx       on public.action_log (ticket_id);
