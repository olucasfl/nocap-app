import { apiClient } from './api-client';
import { isDeadRoom } from './room-errors';

export interface RoomInvite {
  id: string;
  code: string;
  from: { username: string };
  createdAt: string;
  /** O jogo e a lotação da sala, quando o servidor informa (o aviso mostra a capa e "2 de 8 na sala"). */
  game?: string | null;
  /** A partida já começou: o convite entra assistindo. */
  playing?: boolean;
  members?: number | null;
  max?: number | null;
}

/** O app pergunta ao servidor a cada tanto (sem push): atraso de até este intervalo. */
export const INVITES_POLL_MS = 5_000;

export const fetchInvites = () => apiClient.get<RoomInvite[]>('/me/invites');

export const declineInvite = (id: string) =>
  apiClient.post<{ removed: boolean }>(`/me/invites/${encodeURIComponent(id)}/decline`, {});

/** Texto do aviso: diz quem chamou. */
export function inviteText(invite: RoomInvite): string {
  return `@${invite.from.username} te chamou para uma sala`;
}

/**
 * A fila de avisos: um por sala (várias pessoas chamando para a mesma sala viram um aviso só, o
 * mais novo), sem os que a pessoa já dispensou, do mais antigo para o mais novo. O aviso na tela
 * é sempre o primeiro; os outros esperam a vez.
 */
export function inviteQueue(invites: RoomInvite[], dismissed: Set<string>): RoomInvite[] {
  const byCode = new Map<string, RoomInvite>();
  for (const i of invites) {
    if (dismissed.has(i.id)) continue;
    const seen = byCode.get(i.code);
    if (!seen || i.createdAt > seen.createdAt) byCode.set(i.code, i);
  }
  return [...byCode.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** O aviso que está na tela continua nela enquanto valer; só então entra o próximo da fila. */
export function pickCurrent(queue: RoomInvite[], shownId: string | null): RoomInvite | null {
  return queue.find((i) => i.id === shownId) ?? queue[0] ?? null;
}

/** Erros em que o convite não tem mais como funcionar (sala fechou, lotou, começou). */
export const inviteIsDead = (message: string, code?: string) =>
  code !== undefined ? isDeadRoom(code) : /não achamos|lotada|cheia|já começou/i.test(message);

/** Nome de cada jogo de sala (o `game` que a sala informa no convite). */
export const ROOM_GAME_LABEL: Record<string, string> = {
  color: 'Mesmíssima',
  time: 'Já Deu?',
  eco: 'Ecooo',
  impostor: 'Impostor',
  atravessa: 'Atravessa!',
  desmorona: 'Desmorona!',
  foxgp: 'Fox GP',
  golf: 'Mini Golf',
  bola: 'Fut Fox',
  pingpong: 'Ping Fox!',
  foxshot: 'Counter Fox',
  foxcap: 'Fox Cap!',
};

/** A linha de baixo do convite: o jogo e quantas pessoas já estão ("Mini Golf · 2 de 8 na sala"). */
export function inviteDetail(invite: RoomInvite): string {
  const game = invite.game ? ROOM_GAME_LABEL[invite.game] : undefined;
  const crowd = invite.members != null && invite.max != null ? `${invite.members} de ${invite.max} na sala` : null;
  return [game, crowd].filter(Boolean).join(' · ') || `Sala ${invite.code}`;
}

const MUTE_KEY = 'nocap-invite-mute';
const HOUR_MS = 3_600_000;

function readMutes(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(MUTE_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

/** "Ignorar por 1 h": os convites desta pessoa somem do aparelho até o prazo (a pessoa não é avisada). */
export function muteInviter(username: string, hours = 1, now = Date.now()) {
  try {
    localStorage.setItem(MUTE_KEY, JSON.stringify({ ...readMutes(), [username]: now + hours * HOUR_MS }));
  } catch {
    // sem armazenamento: o aviso só some desta vez
  }
}

export function mutedInviters(now = Date.now()): Set<string> {
  return new Set(Object.entries(readMutes()).filter(([, until]) => until > now).map(([u]) => u));
}
