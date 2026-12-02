import { describe, expect, it } from 'vitest';
import { featureState } from './server-meta';

describe('featureState', () => {
  const meta = { commit: 'abc', features: ['profile'] };
  it('carregando e API fora do ar não bloqueiam (unknown)', () => {
    expect(featureState(undefined, 'profile', false)).toBe('unknown');
    expect(featureState(null, 'profile', false)).toBe('unknown');
  });
  it('API que respondeu: vale o que ela diz', () => {
    expect(featureState(meta, 'profile', true)).toBe(true);
    expect(featureState(meta, 'push', true)).toBe(false);
  });
  it('API que respondeu mas sem /meta conta como sem o recurso', () => {
    expect(featureState(null, 'profile', true)).toBe(false);
  });
});
