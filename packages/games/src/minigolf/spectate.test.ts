import { describe, expect, it } from 'vitest';
import { golfCycleWatch, golfPickWatch, golfWatchList } from './spectate';

const ids = ['ana', 'bia', 'caio', 'duda'];

describe('espectador do Mini Golf online', () => {
  it('só quem ainda joga, sem eu', () => {
    expect(golfWatchList(ids, { ana: 2, bia: 0, caio: 1, duda: 3 }, 'ana')).toEqual(['bia', 'caio']);
    expect(golfWatchList(ids, { ana: 2, bia: 2, caio: 3, duda: 3 }, 'ana')).toEqual([]);
    // sem estado ainda conta como jogando
    expect(golfWatchList(ids, {}, 'bia')).toEqual(['ana', 'caio', 'duda']);
  });
  it('mantém quem estava assistindo enquanto ele joga; quando ele termina, passa para o primeiro', () => {
    expect(golfPickWatch(['bia', 'caio'], 'caio')).toBe('caio');
    expect(golfPickWatch(['bia'], 'caio')).toBe('bia');
    expect(golfPickWatch([], 'caio')).toBeNull();
    expect(golfPickWatch(['bia', 'caio'], null)).toBe('bia');
  });
  it('os botões de trocar dão a volta e, com um só jogador, ficam nele', () => {
    const l = ['bia', 'caio', 'duda'];
    expect(golfCycleWatch(l, 'bia', 1)).toBe('caio');
    expect(golfCycleWatch(l, 'duda', 1)).toBe('bia');
    expect(golfCycleWatch(l, 'bia', -1)).toBe('duda');
    expect(golfCycleWatch(['bia'], 'bia', 1)).toBe('bia');
    expect(golfCycleWatch([], 'bia', 1)).toBeNull();
  });
});
