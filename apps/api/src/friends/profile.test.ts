import { describe, expect, it } from 'vitest';
import { friendProfileView, profileWithDefaults } from './profile';

const presence = { online: true, activity: { state: 'game', game: 'golf' }, lastSeenAt: '2026-11-30T10:00:00.000Z', lastPlayed: { game: 'golf' } };

describe('perfil (spec 090)', () => {
  it('quem nunca editou tem os padrões: tudo visível, sem frase', () => {
    expect(profileWithDefaults(undefined)).toEqual({ bio: '', avatarColor: null, favoriteGame: null, showOnline: true, showActivity: true, showRecords: true });
    const v = friendProfileView({ n: 1 }, presence, null, '2026-01-02T00:00:00.000Z');
    expect(v.online).toBe(true);
    expect(v.activity).toEqual(presence.activity);
    expect(v.stats).toEqual({ n: 1 });
    expect(v.profile.memberSince).toBe('2026-01-02T00:00:00.000Z');
  });
  it('a frase vem aparada e a cor e o jogo favorito passam como estão', () => {
    const v = friendProfileView({}, presence, { bio: '  oi!  ', avatarColor: 3, favoriteGame: 'minigolf' }, null);
    expect(v.profile).toEqual({ bio: 'oi!', avatarColor: 3, favoriteGame: 'minigolf', memberSince: null });
  });
  it('esconder "online" também esconde o visto por último e a atividade', () => {
    const v = friendProfileView({}, presence, { showOnline: false }, null);
    expect(v.online).toBe(false);
    expect(v.activity).toBeNull();
    expect(v.lastSeenAt).toBeNull();
  });
  it('esconder só a atividade mantém o online', () => {
    const v = friendProfileView({}, presence, { showActivity: false }, null);
    expect(v.online).toBe(true);
    expect(v.activity).toBeNull();
    expect(v.lastSeenAt).toBe(presence.lastSeenAt);
  });
  it('esconder os recordes tira as estatísticas e a última partida e avisa', () => {
    const v = friendProfileView({ secret: 1 }, presence, { showRecords: false }, null);
    expect(v.stats).toBeNull();
    expect(v.recordsHidden).toBe(true);
    expect(v.lastPlayed).toBeNull();
  });
});
