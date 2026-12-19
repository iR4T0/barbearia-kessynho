-- =============================================================================
-- 0005_security.sql — RLS, permissões e Realtime
-- =============================================================================
-- Modelo de segurança (defesa em profundidade):
--   1. RLS ligado em TODAS as tabelas.
--   2. Só existem políticas de SELECT. Não há política de INSERT/UPDATE/DELETE:
--      nenhum cliente (nem o barbeiro) altera tabelas direto; só via funções RPC.
--   3. anon só lê queue_public_state (dados agregados, sem nomes/telefones).
--   4. Privilégios de tabela e EXECUTE de funções revogados por padrão e
--      concedidos um a um.
--   5. A chave service_role NUNCA vai para o frontend.
-- =============================================================================

alter table public.barbershops          enable row level security;
alter table public.barbershop_settings  enable row level security;
alter table public.operating_days       enable row level security;
alter table public.barbershop_staff     enable row level security;
alter table public.queues               enable row level security;
alter table public.tickets              enable row level security;
alter table public.queue_public_state   enable row level security;
alter table public.action_log           enable row level security;

-- Equipe da barbearia lê os dados da própria barbearia (também vale para Realtime).
create policy staff_select on public.barbershops
  for select to authenticated using (public.is_staff(id));

create policy staff_select on public.barbershop_settings
  for select to authenticated using (public.is_staff(barbershop_id));

create policy staff_select on public.operating_days
  for select to authenticated using (public.is_staff(barbershop_id));

create policy own_membership on public.barbershop_staff
  for select to authenticated using (user_id = (select auth.uid()));

create policy staff_select on public.queues
  for select to authenticated using (public.is_staff(barbershop_id));

create policy staff_select on public.tickets
  for select to authenticated using (public.is_staff(barbershop_id));

create policy staff_select on public.action_log
  for select to authenticated using (public.is_staff(barbershop_id));

-- Dado público de propósito: sem nomes, sem telefones.
create policy public_read on public.queue_public_state
  for select to anon, authenticated using (true);

-- ---------------------------------------------------------------------------
-- Privilégios de tabela: começa do zero e concede só o necessário.
-- ---------------------------------------------------------------------------
revoke all on all tables    in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

grant usage on schema public to anon, authenticated;

grant select on
  public.barbershops, public.barbershop_settings, public.operating_days,
  public.barbershop_staff, public.queues, public.tickets, public.action_log
  to authenticated;

grant select on public.queue_public_state to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Funções: por padrão o Postgres concede EXECUTE a PUBLIC. Revogamos tudo e
-- concedemos apenas a API pública e a administrativa.
-- ---------------------------------------------------------------------------
revoke all on all functions in schema public from public, anon, authenticated;

-- API pública (clientes, sem login)
grant execute on function public.get_public_queue(text)                          to anon, authenticated;
grant execute on function public.get_ticket_by_token(text)                       to anon, authenticated;
grant execute on function public.issue_ticket_online(text, text, text, uuid)     to anon, authenticated;

-- API administrativa (cada função ainda exige ser equipe da barbearia)
grant execute on function public.admin_me()                                      to authenticated;
grant execute on function public.admin_dashboard(uuid)                           to authenticated;
grant execute on function public.admin_get_history(uuid, integer)                to authenticated;
grant execute on function public.admin_open_queue(uuid)                          to authenticated;
grant execute on function public.admin_pause_queue(uuid)                         to authenticated;
grant execute on function public.admin_resume_queue(uuid)                        to authenticated;
grant execute on function public.admin_close_queue(uuid)                         to authenticated;
grant execute on function public.admin_add_walkin(uuid, text, text)             to authenticated;
grant execute on function public.admin_call_next(uuid)                           to authenticated;
grant execute on function public.admin_start_service(uuid)                       to authenticated;
grant execute on function public.admin_finish_service(uuid)                      to authenticated;
grant execute on function public.admin_skip_ticket(uuid)                         to authenticated;
grant execute on function public.admin_restore_ticket(uuid)                      to authenticated;
grant execute on function public.admin_cancel_ticket(uuid, text)                 to authenticated;

-- Usada pelas políticas de RLS (avaliadas com o papel de quem consulta).
grant execute on function public.is_staff(uuid)                                  to authenticated;

-- Funções criadas no futuro também nascem sem acesso para anon/authenticated.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime
--   * queue_public_state: assinada por clientes anônimos (dados públicos).
--   * tickets e queues: só chegam a quem passa na política (equipe).
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['queue_public_state', 'tickets', 'queues'] loop
      if not exists (
        select 1 from pg_publication_tables
         where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;
