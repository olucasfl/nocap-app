import { describe, expect, it } from 'vitest';
import { cronSecretOk } from './push.controller';
import { pushKeysFromEnv, saoPauloNow, streakSituation } from './push.service';

describe('sequência de dias: quando avisar', () => {
  it('lembra quem tem 2 dias ou mais e ainda não entrou hoje', () => {
    expect(streakSituation(['2026-12-01', '2026-12-02'], '2026-12-03')).toEqual({ kind: 'remind', length: 2 });
    expect(streakSituation(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01'], '2026-12-02')).toEqual({ kind: 'remind', length: 4 });
  });
  it('quem já entrou hoje não é lembrado, nem quem tem só 1 dia', () => {
    expect(streakSituation(['2026-12-02', '2026-12-03'], '2026-12-03').kind).toBe('none');
    expect(streakSituation(['2026-12-02'], '2026-12-03').kind).toBe('none');
  });
  it('avisa que perdeu uma sequência de 2 dias ou mais, uma vez, no dia seguinte', () => {
    expect(streakSituation(['2026-11-29', '2026-11-30'], '2026-12-02')).toEqual({ kind: 'lost', length: 2 });
    expect(streakSituation(['2026-11-30'], '2026-12-02').kind).toBe('none'); // era só 1 dia
    expect(streakSituation(['2026-11-29', '2026-11-30'], '2026-12-04').kind).toBe('none'); // faz muito tempo
  });
  it('datas repetidas ou fora de ordem não atrapalham; sem visitas, nada', () => {
    expect(streakSituation(['2026-12-02', '2026-12-01', '2026-12-01'], '2026-12-03')).toEqual({ kind: 'remind', length: 2 });
    expect(streakSituation([], '2026-12-03').kind).toBe('none');
  });
});

describe('dia e hora de São Paulo', () => {
  it('23h de São Paulo ainda é o mesmo dia; meia-noite vira o dia', () => {
    expect(saoPauloNow(new Date('2026-12-03T01:59:00Z'))).toEqual({ day: '2026-12-02', hour: 22 });
    expect(saoPauloNow(new Date('2026-12-03T03:00:00Z'))).toEqual({ day: '2026-12-03', hour: 0 });
    expect(saoPauloNow(new Date('2026-12-03T22:30:00Z'))).toEqual({ day: '2026-12-03', hour: 19 });
  });
});

describe('segredos', () => {
  it('o segredo do agendador: sem configurar ninguém entra; curto demais não vale; confere igual', () => {
    expect(cronSecretOk('x', undefined)).toBe(false);
    expect(cronSecretOk('curto', 'curto')).toBe(false);
    const s = 'um-segredo-bem-comprido-123';
    expect(cronSecretOk(s, s)).toBe(true);
    expect(cronSecretOk('outro-segredo-bem-comprido', s)).toBe(false);
    expect(cronSecretOk(undefined, s)).toBe(false);
  });
  it('as chaves VAPID só existem quando as duas estão no ambiente', () => {
    expect(pushKeysFromEnv({} as NodeJS.ProcessEnv)).toBeNull();
    expect(pushKeysFromEnv({ VAPID_PUBLIC_KEY: 'a' } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(pushKeysFromEnv({ VAPID_PUBLIC_KEY: 'a', VAPID_PRIVATE_KEY: 'b' } as unknown as NodeJS.ProcessEnv)).toEqual({ publicKey: 'a', privateKey: 'b', subject: 'mailto:contato@nocap.app' });
  });
});
