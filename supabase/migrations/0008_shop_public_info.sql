-- =============================================================================
-- 0008_shop_public_info.sql — Informações públicas da barbearia na landing page
-- =============================================================================
-- Campos opcionais: só aparecem na página quando preenchidos.
--   update public.barbershops
--      set address = 'Rua Exemplo, 123 - Bairro, Cidade - UF',
--          whatsapp = '71999990000',          -- DDD + número, só dígitos
--          instagram = 'barbeariaexemplo',    -- sem @
--          hours_note = 'Sábados, das 8h às 18h'
--    where slug = 'minha-barbearia';
-- =============================================================================

alter table public.barbershops
  add column address    text check (address is null or char_length(btrim(address)) between 5 and 160),
  add column whatsapp   text check (whatsapp is null or whatsapp ~ '^[0-9]{10,13}$'),
  add column instagram  text check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  add column hours_note text check (hours_note is null or char_length(btrim(hours_note)) between 2 and 120);

-- Mantém a mesma assinatura e as mesmas permissões; só acrescenta o bloco "info".
create or replace function public.get_public_queue(p_slug text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v       jsonb := public._get_public_queue_base(p_slug);
  v_q     uuid;
  v_ahead integer;
  b       public.barbershops;
begin
  if (v->>'found')::boolean is not true then
    return v;
  end if;

  select * into b from public.barbershops where id = (v->'shop'->>'id')::uuid;
  v := v || jsonb_build_object('info', jsonb_build_object(
         'address', b.address,
         'whatsapp', b.whatsapp,
         'instagram', b.instagram,
         'hours_note', b.hours_note));

  if v->'queue' is null or jsonb_typeof(v->'queue') = 'null' then
    return v;
  end if;

  v_q := (v->'queue'->>'id')::uuid;
  v_ahead := (v->'queue'->>'waiting_count')::integer
             + case when v->'queue'->>'current_number' is null then 0 else 1 end;

  return jsonb_set(v, '{queue}', (v->'queue') || jsonb_build_object(
    'estimated_wait_minutes',
      case when v->>'state' in ('open', 'paused') then public._estimate_wait_minutes(v_q, v_ahead) end,
    'avg_service_minutes', public._avg_service_minutes(v_q)));
end;
$$;

revoke all on function public.get_public_queue(text) from public, anon, authenticated;
grant execute on function public.get_public_queue(text) to anon, authenticated;
