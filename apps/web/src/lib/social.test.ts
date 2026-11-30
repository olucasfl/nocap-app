import { describe, expect, it } from 'vitest';
import { startBlockers } from './social';
import type { RoomMember } from './rooms';

const m = (id: string, over: Partial<RoomMember> = {}): RoomMember =>
  ({ id, username: id, connected: true, ready: false, isHost: false, committed: false, ...over }) as RoomMember;

describe('motivos para não começar (spec 091, item 25)', () => {
  it('sozinho: falta gente e o aviso manda convidar', () => {
    const r = startBlockers({ game: 'golf', flex: false, members: [m('ana', { isHost: true })] });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ code: 'NEED_PLAYERS', fix: 'invite' });
    expect(r[0]!.title).toMatch(/Falta 1 pessoa/);
  });
  it('lista quem ainda não deu pronto, pelo nome', () => {
    const r = startBlockers({
      game: 'golf',
      flex: false,
      members: [m('ana', { isHost: true }), m('bia'), m('caio', { ready: true }), m('dani')],
    });
    expect(r).toHaveLength(1);
    expect(r[0]!.code).toBe('NOT_READY');
    expect(r[0]!.names).toEqual(['@bia', '@dani']);
    expect(r[0]!.text).toContain('@bia e @dani precisam');
  });
  it('visitante aparece sem @ e quem caiu não conta', () => {
    const r = startBlockers({
      game: 'golf',
      flex: false,
      members: [m('ana', { isHost: true }), m('Visita 7', { guest: true }), m('bia', { connected: false })],
    });
    expect(r.map((x) => x.code)).toEqual(['NOT_READY']);
    expect(r[0]!.names).toEqual(['Visita 7']);
  });
  it('tudo pronto: nenhum motivo', () => {
    expect(startBlockers({ game: 'golf', flex: false, members: [m('ana', { isHost: true }), m('bia', { ready: true })] })).toEqual([]);
  });
  it('sala do Fox Cap! sem jogo escolhido pede o jogo antes de tudo', () => {
    const r = startBlockers({ game: 'foxcap', flex: true, members: [m('ana', { isHost: true })] });
    expect(r.map((x) => x.code)).toEqual(['NEED_GAME']);
  });
});
