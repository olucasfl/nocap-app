import type { RoomSnapshot } from '@/lib/rooms';

/**
 * "Jogaram com você" (spec 091, item 7): quem esteve numa sala com a pessoa neste aparelho nos últimos 14 dias. Fica só no
 * aparelho (sem banco): é uma lista de atalhos para pedir amizade, não um histórico. Visitantes não entram (não têm conta).
 */
export interface RecentPlayer {
  username: string;
  game: string;
  at: number;
}

const KEY = 'nocap-recent-players';
export const RECENT_DAYS = 14;
const MAX = 30;
const DAY = 86_400_000;

export function readRecent(now = Date.now()): RecentPlayer[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as RecentPlayer[];
    return list.filter((p) => p && typeof p.username === 'string' && now - p.at < RECENT_DAYS * DAY);
  } catch {
    return [];
  }
}

/** Soma as pessoas da sala (menos eu e os visitantes) à lista: a mais recente de cada pessoa fica à frente. */
export function rememberPlayers(snapshot: Pick<RoomSnapshot, 'members' | 'game' | 'me'>, now = Date.now()): RecentPlayer[] {
  const others = snapshot.members.filter((m) => !m.guest && m.id !== snapshot.me).map((m) => m.username);
  const fresh = others.map((username) => ({ username, game: snapshot.game, at: now }));
  const kept = readRecent(now).filter((p) => !others.includes(p.username));
  const next = [...fresh, ...kept].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // sem armazenamento: a lista só não persiste
  }
  return next;
}
