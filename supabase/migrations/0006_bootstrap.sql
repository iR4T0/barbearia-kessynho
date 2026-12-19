-- =============================================================================
-- 0006_bootstrap.sql — Cadastro inicial da barbearia
-- =============================================================================
-- Uso (SQL Editor do Supabase, depois de criar o usuário do barbeiro em
-- Authentication > Users):
--
--   select public.bootstrap_barbershop(
--     'Nome da Barbearia',        -- nome exibido aos clientes
--     'nome-da-barbearia',        -- slug (minúsculas, números e hífens)
--     'barbeiro@email.com'        -- e-mail do usuário criado no Auth
--   );
--
-- Cria a barbearia, as configurações padrão, a agenda (somente SÁBADO ativo) e
-- vincula o usuário como dono. Não é acessível pela API (somente SQL Editor /
-- service_role).
-- =============================================================================

create function public.bootstrap_barbershop(
  p_name        text,
  p_slug        text,
  p_owner_email text,
  p_logo_url    text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_shop uuid;
begin
  select u.id into v_user
  from auth.users u
  where lower(u.email) = lower(btrim(p_owner_email));

  if v_user is null then
    raise exception 'Usuário "%" não encontrado em Authentication > Users. Crie o usuário primeiro.', p_owner_email;
  end if;

  insert into public.barbershops (name, slug, logo_url)
  values (btrim(p_name), lower(btrim(p_slug)), p_logo_url)
  returning id into v_shop;

  insert into public.barbershop_settings (barbershop_id) values (v_shop);

  insert into public.operating_days (barbershop_id, weekday, is_active)
  select v_shop, d, (d = 6) from generate_series(0, 6) as d;

  insert into public.barbershop_staff (barbershop_id, user_id, role)
  values (v_shop, v_user, 'owner');

  return v_shop;
end;
$$;

revoke all on function public.bootstrap_barbershop(text, text, text, text) from public, anon, authenticated;
