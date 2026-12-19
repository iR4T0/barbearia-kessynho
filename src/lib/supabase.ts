import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const DEFAULT_SHOP_SLUG = (import.meta.env.VITE_DEFAULT_SHOP_SLUG ?? '').trim().toLowerCase();

export const isSupabaseConfigured = Boolean(url && anonKey);

/**
 * Cliente único do Supabase. Usa SOMENTE a chave pública (anon/publishable).
 * A chave service_role jamais deve aparecer neste projeto.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url as string, anonKey as string, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      realtime: { params: { eventsPerSecond: 10 } },
    })
  : null;
