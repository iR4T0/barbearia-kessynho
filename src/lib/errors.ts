// Tradução dos códigos de erro do banco (mensagens em MAIÚSCULAS) para português.

export const ERROR_MESSAGES: Record<string, string> = {
  NOT_CONFIGURED: 'O sistema ainda não foi configurado (faltam as variáveis do Supabase).',
  NETWORK: 'Sem conexão com o servidor. Verifique a internet e tente de novo.',
  UNKNOWN: 'Algo deu errado. Tente novamente em instantes.',
  INVALID_NAME: 'Informe um nome com 2 a 60 letras.',
  INVALID_PHONE: 'Telefone inválido. Use DDD + número, por exemplo (28) 99999-0000.',
  SHOP_NOT_FOUND: 'Barbearia não encontrada. Confira o endereço do link.',
  NOT_OPERATING_DAY: 'Hoje não tem senha. Confira os dias da fila na página inicial.',
  QUEUE_NOT_OPEN: 'A fila ainda não foi aberta.',
  ONLINE_CLOSED_TODAY: 'As senhas pelo celular de hoje já fecharam. Fale com o barbeiro aí na barbearia.',
  DAILY_LIMIT_REACHED: 'As senhas pelo celular de hoje acabaram. Fale com o barbeiro aí na barbearia.',
  NO_WEEKDAYS: 'Marque pelo menos um dia da semana.',
  INVALID_DAILY_LIMIT: 'Limite por dia: use um número de 1 a 500, ou deixe em branco.',
  INVALID_ONLINE_UNTIL: 'Horário inválido. Use o formato 17:00.',
  INVALID_SERVICE_MINUTES: 'Tempo de um corte: use de 5 a 180 minutos.',
  INVALID_ADDRESS: 'Endereço: use de 5 a 160 letras, ou deixe em branco.',
  INVALID_WHATSAPP: 'WhatsApp inválido. Use DDD + número, por exemplo (28) 99999-0000.',
  INVALID_INSTAGRAM: 'Instagram inválido. Use só o nome, sem espaços, por exemplo kessynho07.',
  INVALID_HOURS_NOTE: 'Horário de funcionamento: use de 2 a 120 letras, ou deixe em branco.',
  INVALID_YOUTUBE: 'Cole um link do YouTube (vídeo ou playlist), ou deixe em branco.',
  NO_CURRENT_TICKET: 'Não tem ninguém chamado agora.',
  INVALID_TV_CODE: 'Código errado. Confira no painel do barbeiro, em "Colocar na TV".',
  INVALID_CALL_SOUND: 'Som da chamada inválido. Escolha um dos sons e um volume de 0 a 100.',
  INVALID_REVIEW_URL: 'Esse link não é do Google. Cole o link de avaliação (g.page/r/...) ou o link da barbearia no Google Maps.',
  INVALID_YOUTUBE_KEY: 'Essa chave do YouTube não parece certa. Copie de novo (começa com AIza).',
  INVALID_VIDEO: 'Não deu para usar esse vídeo. Tente outro.',
  MUSIC_QUEUE_FULL: 'A fila de músicas está cheia (100). Tire algumas antes.',
  MUSIC_NOT_FOUND: 'Essa música não está mais na fila.',
  INVALID_SERVICE: 'Esse serviço não está mais disponível. Escolha outro.',
  INVALID_SERVICE_NAME: 'Cada serviço precisa de um nome (de 2 a 60 letras).',
  INVALID_SERVICE_PRICE: 'Preço inválido. Use só números, ex.: 35 ou 35,50.',
  INVALID_NOTICE: 'O recado precisa ter de 2 a 140 letras.',
  START_NUMBER_LOCKED: 'Já saiu senha hoje, então o número inicial não pode mais mudar.',
  NEXT_NUMBER_TOO_LOW: 'A próxima senha precisa ser maior que a última que saiu. Para trocar as que já saíram, marque "Renumerar".',
  INVALID_START_NUMBER: 'Use um número de 1 a 9999.',
  QUEUE_CLOSED: 'O expediente já foi encerrado.',
  QUEUE_PAUSED: 'A fila está pausada no momento.',
  QUEUE_FULL: 'A fila atingiu o limite de senhas aguardando. Fale com o barbeiro.',
  TOO_MANY_REQUESTS: 'Muita gente pegando senha agora. Espere uns segundos e tente de novo.',
  PHONE_ALREADY_HAS_TICKET: 'Essa pessoa já tem senha com este telefone (cada telefone pega até 4 senhas). As senhas deste celular aparecem no começo da página.',
  NOT_AUTHORIZED: 'Você não tem permissão para fazer isso.',
  ACTIVE_TICKET_IN_PROGRESS: 'Já existe um atendimento em andamento. Finalize ou cancele antes de continuar.',
  NO_WAITING_TICKETS: 'Não há ninguém aguardando na fila.',
  INVALID_TICKET_STATUS: 'Esta senha mudou de situação. A tela foi atualizada, confira e tente de novo.',
  INVALID_QUEUE_STATUS: 'A fila já mudou de situação. A tela foi atualizada.',
  TICKET_NOT_FOUND: 'Senha não encontrada.',
  INVALID_TIMEZONE: 'Fuso horário inválido.',
};

export class ApiError extends Error {
  readonly code: string;
  constructor(code: string, message?: string) {
    super(message ?? ERROR_MESSAGES[code] ?? ERROR_MESSAGES.UNKNOWN);
    this.name = 'ApiError';
    this.code = code;
  }
}

interface ErrorLike {
  message?: unknown;
  code?: unknown;
  details?: unknown;
}

/** Converte qualquer erro (supabase-js, fetch, etc.) em ApiError com código conhecido. */
export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;

  const e = (typeof err === 'object' && err !== null ? err : {}) as ErrorLike;
  const message = typeof e.message === 'string' ? e.message : '';
  const sqlCode = typeof e.code === 'string' ? e.code : '';

  // A mensagem do banco é exatamente o código (ex.: "QUEUE_PAUSED")
  const known = message.match(/[A-Z][A-Z_]{3,}/g)?.find((c) => c in ERROR_MESSAGES);
  if (known) return new ApiError(known);

  if (sqlCode === '42501' || /permission denied|not authorized|jwt/i.test(message)) {
    return new ApiError('NOT_AUTHORIZED');
  }
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
    return new ApiError('NETWORK');
  }
  return new ApiError('UNKNOWN');
}

export function friendlyMessage(err: unknown): string {
  return toApiError(err).message;
}
