/**
 * Erros de regra da sala por CÓDIGO estável (spec 092, item 7). O servidor manda o código junto do texto (pt-BR, que pode
 * mudar); as telas decidem o que fazer pelo código e só caem no texto quando ele é `GENERIC`. Espelha `RoomErrorCode` da API.
 */
export type RoomErrorCode =
  | 'NEED_PLAYERS'
  | 'NOT_READY'
  | 'NOT_HOST'
  | 'ROOM_FULL'
  | 'GAME_STARTED'
  | 'ROOM_CLOSED'
  | 'NEED_ACCOUNT'
  | 'KICKED'
  | 'NOT_IN_ROOM'
  | 'SPECTATORS_FULL'
  | 'OFFLINE_TARGET'
  | 'INVALID'
  | 'GENERIC';

const CODES = new Set<string>([
  'NEED_PLAYERS', 'NOT_READY', 'NOT_HOST', 'ROOM_FULL', 'GAME_STARTED', 'ROOM_CLOSED', 'NEED_ACCOUNT', 'KICKED',
  'NOT_IN_ROOM', 'SPECTATORS_FULL', 'OFFLINE_TARGET', 'INVALID', 'GENERIC',
]);

/** Texto da tela para cada código na hora de entrar numa sala (quando o código é conhecido, vale este texto). */
export const JOIN_TEXT: Partial<Record<RoomErrorCode, string>> = {
  ROOM_FULL: 'A sala está cheia.',
  GAME_STARTED: 'A partida dessa sala já começou.',
  ROOM_CLOSED: 'Essa sala já acabou.',
  NEED_ACCOUNT: 'Entre na sua conta para jogar em sala.',
  KICKED: 'O líder tirou você desta sala.',
};

/** O que fazer com o erro de entrada: dá para assistir em vez de jogar? A sala acabou de vez? */
export const canWatch = (code?: string): boolean => code === 'ROOM_FULL' || code === 'GAME_STARTED';
export const isDeadRoom = (code?: string): boolean => code === 'ROOM_FULL' || code === 'GAME_STARTED' || code === 'ROOM_CLOSED';

/**
 * O servidor responde à entrada recusada com `CODIGO|mensagem`. Texto sem esse formato (servidor antigo, erro de rede)
 * volta sem código e as telas usam a regra por texto de sempre.
 */
export function parseCoded(message: string): { code?: RoomErrorCode; text: string } {
  const m = /^([A-Z_]+)\|(.*)$/s.exec(message);
  if (!m || !CODES.has(m[1]!)) return { text: message };
  return { code: m[1] as RoomErrorCode, text: m[2]! };
}
