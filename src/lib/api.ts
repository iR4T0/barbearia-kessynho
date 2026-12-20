// Única camada que fala com o Supabase. Todas as operações são funções RPC
// (a validação acontece no banco). As telas nunca escrevem em tabelas.

import { ApiError, toApiError } from './errors';
import { supabase } from './supabase';
import type {
  AdminSettings,
  AdminDashboard,
  AdminMe,
  AdminTicket,
  HistoryEntry,
  NotFound,
  PublicQueue,
  ShopNotice,
  MusicState,
  Service,
  TicketView,
} from './types';

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new ApiError('NOT_CONFIGURED');
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw error;
    return data as T;
  } catch (err) {
    throw toApiError(err);
  }
}

// --- Cliente (sem login) ---------------------------------------------------

export const getPublicQueue = (slug: string) =>
  rpc<PublicQueue | NotFound>('get_public_queue', { p_slug: slug });

export const getTicketByToken = (token: string) =>
  rpc<TicketView | NotFound>('get_ticket_by_token', { p_token: token });

/** Controle remoto da TV: com o código do painel, pesquisa e toca música pela própria TV. */
export type TvRemoteAction = 'check' | 'call_next' | 'recall' | 'no_show' | 'add' | 'skip' | 'back' | 'next' | 'prev' | 'pause' | 'resume' | 'volume';
export const tvRemote = <T = MusicState>(slug: string, code: string, action: TvRemoteAction, payload: Record<string, unknown> = {}) =>
  rpc<T>('tv_remote', { p_slug: slug, p_code: code, p_action: action, p_payload: payload });

export const tvMusicAdvance = (slug: string, version: number) =>
  rpc<MusicState>('tv_music_advance', { p_slug: slug, p_version: version });

export const withdrawTicket = (token: string) =>
  rpc<TicketView>('withdraw_ticket_by_token', { p_token: token });

export const issueTicketOnline = (slug: string, name: string, phone: string, requestId: string, serviceId?: string | null) =>
  rpc<TicketView>('issue_ticket_online', {
    p_slug: slug,
    p_name: name,
    p_phone: phone.trim() === '' ? null : phone,
    p_request_id: requestId,
    p_service: serviceId ?? null,
  });

// --- Barbeiro (login obrigatório; o banco confere se é da equipe) ----------

export const adminMe = () => rpc<AdminMe>('admin_me');
export const adminDashboard = (shopId: string) => rpc<AdminDashboard>('admin_dashboard', { p_shop: shopId });
export const adminHistory = (shopId: string, limit = 50) =>
  rpc<HistoryEntry[]>('admin_get_history', { p_shop: shopId, p_limit: limit });

export const adminOpenQueue = (shopId: string, startNumber?: number | null) =>
  startNumber && startNumber > 1
    ? rpc('admin_open_queue', { p_shop: shopId, p_start_number: startNumber })
    : rpc('admin_open_queue', { p_shop: shopId });
export const adminSetNextNumber = (shopId: string, next: number, renumber: boolean) =>
  rpc('admin_set_next_number', { p_shop: shopId, p_next: next, p_renumber: renumber });
export const adminSetNotice = (shopId: string, text: string) =>
  rpc<ShopNotice | null>('admin_set_notice', { p_shop: shopId, p_text: text });
export type MusicAction = 'add' | 'remove' | 'play' | 'pause' | 'resume' | 'next' | 'prev' | 'skip' | 'back' | 'clear' | 'volume';
export const adminMusic = (shopId: string, action: MusicAction, payload: Record<string, unknown> = {}) =>
  rpc<MusicState>('admin_music', { p_shop: shopId, p_action: action, p_payload: payload });
export const adminPauseQueue = (shopId: string) => rpc('admin_pause_queue', { p_shop: shopId });
export const adminResumeQueue = (shopId: string) => rpc('admin_resume_queue', { p_shop: shopId });
export const adminCloseQueue = (shopId: string) => rpc('admin_close_queue', { p_shop: shopId });

export const adminAddWalkin = (shopId: string, name: string, phone: string, serviceId?: string | null) =>
  rpc<AdminTicket>('admin_add_walkin', {
    p_shop: shopId,
    p_name: name.trim() === '' ? null : name,
    p_phone: phone.trim() === '' ? null : phone,
    p_service: serviceId ?? null,
  });
export const adminRecallTicket = (ticketId: string) => rpc<AdminTicket>('admin_recall_ticket', { p_ticket_id: ticketId });
export const adminSaveServices = (shopId: string, items: { id?: string; name: string; price_cents: number | null; minutes: number | null }[]) =>
  rpc<Service[]>('admin_save_services', { p_shop: shopId, p_items: items });

export const adminCallNext = (shopId: string) => rpc<AdminTicket>('admin_call_next', { p_shop: shopId });
/** Chamar próximo (finaliza quem está na cadeira) ou "Não veio". null = ninguém esperando. */
export const adminAdvance = (shopId: string, action: 'next' | 'no_show') =>
  rpc<AdminTicket | null>('admin_advance', { p_shop: shopId, p_action: action });
export const adminStartService = (ticketId: string) =>
  rpc<AdminTicket>('admin_start_service', { p_ticket_id: ticketId });
export const adminFinishService = (ticketId: string) =>
  rpc<AdminTicket>('admin_finish_service', { p_ticket_id: ticketId });
export const adminSkipTicket = (ticketId: string) =>
  rpc<AdminTicket>('admin_skip_ticket', { p_ticket_id: ticketId });
export const adminRestoreTicket = (ticketId: string) =>
  rpc<AdminTicket>('admin_restore_ticket', { p_ticket_id: ticketId });
export const adminCancelTicket = (ticketId: string, reason: string) =>
  rpc<AdminTicket>('admin_cancel_ticket', {
    p_ticket_id: ticketId,
    p_reason: reason.trim() === '' ? null : reason,
  });

export const adminGetSettings = (shopId: string) => rpc<AdminSettings>('admin_get_settings', { p_shop: shopId });
export const adminSaveSettings = (shopId: string, settings: Record<string, unknown>) =>
  rpc<AdminSettings>('admin_save_settings', { p_shop: shopId, p_settings: settings });
