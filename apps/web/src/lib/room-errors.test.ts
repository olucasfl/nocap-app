import { describe, expect, it } from 'vitest';
import { canWatch, isDeadRoom, parseCoded } from './room-errors';

describe('erros de sala por código', () => {
  it('separa o código do texto e aceita texto antigo sem código', () => {
    expect(parseCoded('ROOM_FULL|A sala está cheia')).toEqual({ code: 'ROOM_FULL', text: 'A sala está cheia' });
    expect(parseCoded('A sala está cheia')).toEqual({ text: 'A sala está cheia' });
    expect(parseCoded('FOO|texto')).toEqual({ text: 'FOO|texto' });
  });
  it('decide pelo código', () => {
    expect(canWatch('ROOM_FULL')).toBe(true);
    expect(canWatch('GAME_STARTED')).toBe(true);
    expect(canWatch('KICKED')).toBe(false);
    expect(isDeadRoom('ROOM_CLOSED')).toBe(true);
    expect(isDeadRoom('NEED_ACCOUNT')).toBe(false);
  });
});
