// Tipos que espelham o JSON devolvido pelas funções RPC (ver supabase/migrations).

export type QueueState = 'closed_day' | 'not_started' | 'open' | 'paused' | 'ended';
export type TicketQueueState = 'open' | 'paused' | 'ended';
export type QueueStatus = 'open' | 'paused' | 'closed';
export type TicketStatus = 'waiting' | 'called' | 'in_service' | 'done' | 'skipped' | 'cancelled';
export type TicketSource = 'online' | 'walk_in';

export interface ShopInfo {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
}

// --- Cliente --------------------------------------------------------------

export interface ShopNotice {
  text: string;
  set_at: string;
}

export interface Service {
  id: string;
  name: string;
  price_cents: number | null;
  minutes: number | null;
}

export interface MusicItem {
  id: string;
  title: string;
  channel: string;
  key: string;
  /** Depois dela, o YouTube escolhe as próximas (rádio). */
  radio?: boolean;
}

export interface MusicState {
  queue: MusicItem[];
  idx: number;
  playing: boolean;
  volume: number;
  version: number;
  skip_seq?: number;
  back_seq?: number;
}

export interface PublicQueue {
  found: true;
  shop: ShopInfo;
  state: QueueState;
  queue: {
    id: string;
    date: string;
    current_number: number | null;
    /** Nome de quem foi chamado (só o atual; quem aguarda não aparece). */
    current_name?: string | null;
    waiting_count: number;
    issued_count: number;
    done_count: number;
    next_numbers: number[];
    /** Primeiro nome das próximas (TV), por número. */
    next_names?: Record<string, string>;
    /** Minutos estimados para quem pegar senha agora (null se a fila não está aberta/pausada). */
    estimated_wait_minutes?: number | null;
    avg_service_minutes?: number;
    /** Quando a senha atual foi chamada (muda também no "Chamar de novo"). */
    current_called_at?: string | null;
  } | null;
  operating_weekdays: number[];
  alert_threshold: number;
  /** Informações públicas opcionais (aparecem na página só quando preenchidas). */
  info?: {
    address: string | null;
    whatsapp: string | null;
    instagram: string | null;
    hours_note: string | null;
    /** Link para avaliar a barbearia no Google. */
    google_review?: string | null;
    /** Som da chamada na TV (Ajustes do barbeiro). */
    call_sound?: { on: boolean; type: string; volume: number } | null;
  };
  /** Regras da retirada pelo celular (ajustes do barbeiro). */
  online?: {
    until: string | null;
    daily_limit: number | null;
    remaining: number | null;
    closed_reason: 'cutoff' | 'limit' | null;
  };
  /** Recado do dia do barbeiro (null quando não há). */
  notice?: ShopNotice | null;
  /** Opções da tela da TV. */
  tv?: { youtube: string | null; music?: MusicState };
  /** Tabela de preços (serviços ativos). */
  services?: Service[];
}

export interface AdminSettings {
  weekdays: number[];
  daily_limit: number | null;
  online_until: string | null;
  default_service_minutes: number;
  address: string | null;
  whatsapp: string | null;
  instagram: string | null;
  hours_note: string | null;
  tv_youtube?: string | null;
  youtube_api_key?: string | null;
  google_review_url?: string | null;
  call_sound_on?: boolean;
  call_sound_type?: string;
  call_sound_volume?: number;
  services?: Service[];
  /** Código que a TV pede para pesquisar música pelo controle. */
  tv_code?: string;
}

export interface NotFound {
  found: false;
}

export interface TicketView {
  found: true;
  token: string;
  shop: ShopInfo;
  queue: {
    id: string;
    date: string;
    state: TicketQueueState;
    current_number: number | null;
  };
  ticket: {
    number: number;
    name: string;
    status: TicketStatus;
    source: TicketSource;
    issued_at: string;
    called_at: string | null;
    finished_at: string | null;
    cancel_reason: string | null;
    service?: string | null;
  };
  people_ahead: number | null;
  position: number | null;
  alert_threshold: number;
  /** Minutos estimados até ser chamado (só enquanto aguarda). */
  estimated_wait_minutes?: number | null;
  /** O próprio cliente ainda pode desistir pelo link. */
  can_withdraw?: boolean;
  notice?: ShopNotice | null;
}

// --- Barbeiro -------------------------------------------------------------

export interface AdminMe {
  barbershop: ShopInfo;
  role: 'owner' | 'barber';
}

export interface AdminTicket {
  id: string;
  number: number;
  /** Ordem na fila (quem perdeu a vez e voltou vai para o fim). */
  pos?: number;
  name: string;
  phone: string | null;
  source: TicketSource;
  status: TicketStatus;
  issued_at: string;
  called_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  cancel_reason: string | null;
  token: string;
  recalls?: number;
  service?: string | null;
}

export interface AdminCounts {
  issued: number;
  waiting: number;
  called: number;
  in_service: number;
  done: number;
  skipped: number;
  cancelled: number;
}

export interface AdminDashboard {
  barbershop: ShopInfo;
  timezone: string;
  weekday_allowed: boolean;
  queue: {
    id: string;
    date: string;
    status: QueueStatus;
    last_number: number;
    opened_at: string;
    paused_at: string | null;
    closed_at: string | null;
  } | null;
  counts: AdminCounts;
  current: AdminTicket | null;
  tickets: AdminTicket[];
  notice?: ShopNotice | null;
}

export interface HistoryEntry {
  id: number;
  action: string;
  actor_type: 'barber' | 'customer' | 'system';
  number: number | null;
  details: Record<string, unknown>;
  created_at: string;
}
