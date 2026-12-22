import type { HistoryEntry, TicketStatus, TicketView } from './types';
import { pluralize } from './format';

export type AlertLevel =
  | 'none'
  | 'soon' // faltam poucas senhas
  | 'next' // é o próximo
  | 'called' // é a vez
  | 'in_service'
  | 'done'
  | 'skipped'
  | 'cancelled'
  | 'ended'; // expediente encerrado

export interface TrackerAlert {
  level: AlertLevel;
  title: string;
  message: string;
}

export const STATUS_LABEL: Record<TicketStatus, string> = {
  waiting: 'Aguardando',
  called: 'Chamada',
  in_service: 'Em atendimento',
  done: 'Concluída',
  skipped: 'Perdeu a vez',
  cancelled: 'Cancelada',
};

export function aheadText(ahead: number | null): string {
  if (ahead === null) return '';
  if (ahead === 0) return 'Ninguém à sua frente.';
  return `Você tem ${ahead} ${pluralize(ahead, 'pessoa', 'pessoas')} à sua frente.`;
}

/** Decide qual aviso visual mostrar na página de acompanhamento. */
export function getTrackerAlert(view: TicketView): TrackerAlert {
  const { status, cancel_reason } = view.ticket;
  const ahead = view.people_ahead;
  const ended = view.queue.state === 'ended';

  switch (status) {
    case 'called':
      return {
        level: 'called',
        title: 'É sua vez!',
        message: 'Pode vir para a cadeira.',
      };
    case 'in_service':
      return {
        level: 'in_service',
        title: 'Atendimento em andamento',
        message: 'Você está na cadeira agora.',
      };
    case 'done':
      return {
        level: 'done',
        title: 'Atendimento concluído.',
        message: 'Valeu pela preferência! Volte sempre.',
      };
    case 'skipped':
      return {
        level: 'skipped',
        title: 'Você perdeu a vez',
        message: 'Você não estava aqui quando sua senha foi chamada. Esta senha não vale mais. Se ainda quiser cortar, pegue uma senha nova.',
      };
    case 'cancelled':
      return {
        level: 'cancelled',
        title: 'Senha cancelada',
        message: cancel_reason ? `Motivo: ${cancel_reason}.` : 'Fale com o barbeiro se precisar de ajuda.',
      };
    case 'waiting': {
      if (ended) {
        return {
          level: 'ended',
          title: 'Expediente encerrado',
          message: 'A fila de hoje fechou. Qualquer coisa, fale com o barbeiro.',
        };
      }
      if (ahead === 0) {
        return {
          level: 'next',
          title: 'Você é o próximo!',
          message: 'Já já é você. Fique por perto.',
        };
      }
      if (ahead !== null && ahead <= view.alert_threshold) {
        return {
          level: 'soon',
          title: 'Falta pouco para a sua vez!',
          message: 'Já pode vir para a barbearia.',
        };
      }
      return { level: 'none', title: '', message: '' };
    }
  }
}

/** A senha ainda está "viva" (ocupa lugar na fila ou em atendimento)? */
export function isActiveStatus(status: TicketStatus): boolean {
  return status === 'waiting' || status === 'called' || status === 'in_service' || status === 'skipped';
}

const HISTORY_LABEL: Record<string, string> = {
  queue_opened: 'Fila aberta',
  queue_reopened: 'Fila reaberta',
  queue_paused: 'Fila pausada',
  queue_resumed: 'Fila retomada',
  queue_closed: 'Expediente encerrado',
  queue_auto_closed: 'Fila encerrada automaticamente',
  ticket_issued: 'Senha emitida',
  ticket_called: 'Senha chamada',
  service_started: 'Atendimento iniciado',
  service_finished: 'Atendimento finalizado',
  ticket_skipped: 'Senha pulada',
  ticket_restored: 'Senha voltou para o fim da fila',
  start_number_set: 'Numeração alterada, próxima senha',
  settings_saved: 'Ajustes salvos',
  notice_set: 'Recado publicado',
  ticket_recalled: 'Senha chamada de novo',
  services_saved: 'Tabela de preços salva',
  notice_cleared: 'Recado apagado',
  tickets_renumbered: 'Senhas de hoje renumeradas, primeira',
  ticket_cancelled: 'Senha cancelada',
  ticket_withdrawn: 'Cliente desistiu',
};

/** Texto legível de uma linha do histórico administrativo. */
export function describeHistory(entry: HistoryEntry): string {
  const base = HISTORY_LABEL[entry.action] ?? entry.action;
  const num = entry.number !== null ? ` ${String(entry.number).padStart(3, '0')}` : '';
  const parts: string[] = [];
  if (entry.action === 'ticket_issued') {
    parts.push(entry.details['source'] === 'walk_in' ? 'presencial' : 'online');
  }
  if (entry.action === 'ticket_cancelled' && typeof entry.details['reason'] === 'string') {
    parts.push(entry.details['reason']);
  }
  if (entry.action === 'queue_closed' && typeof entry.details['cancelled'] === 'number' && entry.details['cancelled'] > 0) {
    parts.push(`${entry.details['cancelled']} ${entry.details['cancelled'] === 1 ? 'senha cancelada' : 'senhas canceladas'}`);
  }
  const extra = parts.length ? ` (${parts.join(', ')})` : '';
  return `${base}${num}${extra}`;
}
