import { beforeEach, describe, expect, it } from 'vitest';
import { RECENT_DAYS, readRecent, rememberPlayers } from './recent-players';
import type { RoomMember } from './rooms';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  } as Storage;
});
const m = (id: string, over: Partial<RoomMember> = {}): RoomMember => ({ id, username: id, connected: true, ready: false, isHost: false, ...over }) as RoomMember;

describe('jogaram com você (spec 091, item 7)', () => {
  it('guarda quem estava na sala, sem mim e sem visitantes', () => {
    const r = rememberPlayers({ game: 'golf', me: 'ana', members: [m('ana'), m('bia'), m('Visita', { guest: true }), m('caio')] }, 1000);
    expect(r.map((p) => p.username)).toEqual(['bia', 'caio']);
    expect(readRecent(1000)).toHaveLength(2);
  });
  it('quem joga de novo sobe para a frente e não repete', () => {
    rememberPlayers({ game: 'golf', me: 'ana', members: [m('ana'), m('bia'), m('caio')] }, 1000);
    const r = rememberPlayers({ game: 'foxgp', me: 'ana', members: [m('ana'), m('caio')] }, 2000);
    expect(r.map((p) => `${p.username}:${p.game}`)).toEqual(['caio:foxgp', 'bia:golf']);
  });
  it('some depois de 14 dias', () => {
    rememberPlayers({ game: 'golf', me: 'ana', members: [m('ana'), m('bia')] }, 0);
    expect(readRecent(RECENT_DAYS * 86_400_000 - 1)).toHaveLength(1);
    expect(readRecent(RECENT_DAYS * 86_400_000 + 1)).toHaveLength(0);
  });
});
