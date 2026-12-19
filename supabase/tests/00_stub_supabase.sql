-- =============================================================================
-- STUB DO SUPABASE — SOMENTE PARA TESTES LOCAIS (nunca aplicar em produção)
-- =============================================================================
-- Reproduz o mínimo do ambiente Supabase de que as migrações dependem:
-- papéis anon/authenticated/service_role, schema auth (users + uid()),
-- publicação supabase_realtime e os privilégios PERMISSIVOS por padrão que o
-- Supabase concede em schema public. Assim os testes provam que as nossas
-- revogações explícitas realmente fecham o acesso.
-- =============================================================================

create role anon          nologin noinherit;
create role authenticated nologin noinherit;
create role service_role  nologin noinherit bypassrls;

create schema auth;
create table auth.users (
  id    uuid primary key default gen_random_uuid(),
  email text unique
);

-- Mesma implementação do Supabase
create function auth.uid() returns uuid
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create publication supabase_realtime;

-- Privilégios padrão do Supabase para objetos novos em public
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
