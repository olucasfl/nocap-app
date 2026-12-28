import { beforeAll, describe, expect, it } from 'vitest';
import { RoomError } from './color-room.engine';
import { HEROARENA_COUNTDOWN_MS, HeroArenaRoomEngine, haParseInput, heroArenaReady } from './heroarena-room.engine';

const T0 = 1_000_000;

beforeAll(async () => {
  await heroArenaReady();
});

function started(names = ['ana', 'bia']) {
  let t = T0;
  const clock = { advance: (ms: number) => (t += ms), get now() { return t; } };
  const room = new HeroArenaRoomEngine({ code: 'ABCD', now: () => t, newSeed: () => 'seed-ha' });
  for (const n of names) room.join(n, n);
  for (const n of names.slice(1)) room.setReady(n, true);
  room.start(names[0]!);
  return { room, clock };
}
const toPlay = (room: HeroArenaRoomEngine, clock: { advance: (ms: number) => number }) => {
  clock.advance(HEROARENA_COUNTDOWN_MS + 5);
  room.tick();
};
describe('haParseInput', () => {
  it('aceita o formato certo e recusa lixo', () => {
    expect(haParseInput([5, 1, 0, 0.5, 1])).toEqual({ seq: 5, mx: 1, mz: 0, yaw: 0.5, jump: true, atk: false, ab: 0 });
    expect(haParseInput([5, 0, 0, 0, 0, 0, 2])?.ab).toBe(2);
    expect(haParseInput([5, 0, 0, 0, 0, 0, 3])?.ab).toBe(3);
    expect(haParseInput([5, 0, 0, 0, 0, 0, 9])?.ab).toBe(0);
    expect(haParseInput([5, 0, 0, 0, 0, 1])?.atk).toBe(true);
    expect(haParseInput([0, 1, 0, 0, 0])).toBeNull();
    expect(haParseInput([1.5, 1, 0, 0, 0])).toBeNull();
    expect(haParseInput([1, 'x', 0, 0, 0])).toBeNull();
    expect(haParseInput([1, NaN, 0, 0, 0])).toBeNull();
    expect(haParseInput([1, 1, 0])).toBeNull();
    expect(haParseInput(null)).toBeNull();
  });
});

describe('sala da Arena de Heróis', () => {
  it('só o líder começa; a contagem leva ao jogo e os heróis nascem separados', () => {
    const { room, clock } = started();
    expect(room.currentPhase).toBe('show');
    expect(room.running).toBe(false);
    toPlay(room, clock);
    expect(room.currentPhase).toBe('play');
    expect(room.running).toBe(true);
    const a = room.frameFor('ana')!;
    expect(a.p).toHaveLength(2);
    expect(a.p[0]![1]).not.toBe(a.p[1]![1]);
  });

  it('recusa quem não é o líder', () => {
    let t = T0;
    const room = new HeroArenaRoomEngine({ code: 'ABCD', now: () => t, newSeed: () => 's' });
    room.join('ana', 'ana');
    room.join('bia', 'bia');
    room.setReady('bia', true);
    expect(() => room.start('bia')).toThrow(RoomError);
    t += 1;
  });

  it('a entrada de uma pessoa move só o herói dela e volta no ack', () => {
    const { room, clock } = started();
    toPlay(room, clock);
    const before = room.frameFor('ana')!;
    const anaStart = before.p.find((p) => p[0] === 1)!;
    const biaStart = before.p.find((p) => p[0] === 2)!;
    for (let n = 1; n <= 30; n++) {
      room.receive('ana', [n, 0, 1, 0, 0]);
      clock.advance(1000 / 60 + 0.5);
      room.tick();
    }
    const after = room.frameFor('ana')!;
    const anaNow = after.p.find((p) => p[0] === 1)!;
    const biaNow = after.p.find((p) => p[0] === 2)!;
    expect(after.ack).toBeGreaterThan(20);
    expect(room.frameFor('bia')!.ack).toBe(0);
    expect(Math.hypot(anaNow[1]! - anaStart[1]!, anaNow[3]! - anaStart[3]!)).toBeGreaterThan(1);
    expect(biaNow[1]).toBeCloseTo(biaStart[1]!, 1);
  });

  it('pacote com muitas entradas é cortado e entrada ruim não derruba a sala', () => {
    const { room, clock } = started();
    toPlay(room, clock);
    const lote = Array.from({ length: 200 }, (_, i) => [i + 1, 0, 1, 0, 0]);
    expect(() => room.receive('ana', lote)).not.toThrow();
    expect(() => room.receive('ana', 'lixo')).not.toThrow();
    expect(() => room.receive('ana', { seq: 1 })).not.toThrow();
    clock.advance(20);
    room.tick();
    expect(room.frameFor('ana')!.ack).toBeLessThanOrEqual(8);
  });

  it('quem sai some do quadro; o líder encerra e a sala solta o mundo', () => {
    const { room, clock } = started();
    toPlay(room, clock);
    room.leave('bia');
    expect(room.frameFor('ana')!.p).toHaveLength(1);
    room.endMatch('ana');
    expect(room.currentPhase).toBe('final');
    expect(room.running).toBe(false);
    expect(room.frameFor('ana')).toBeNull();
  });

  it('o quadro cabe folgado: 8 heróis e 5 coisas em poucos KB', () => {
    const names = Array.from({ length: 8 }, (_, i) => `p${i}`);
    const { room, clock } = started(names);
    toPlay(room, clock);
    for (let n = 1; n <= 30; n++) {
      for (const id of names) room.receive(id, [n, 1, 1, 0, 0]);
      clock.advance(1000 / 60 + 0.5);
      room.tick();
    }
    const bytes = JSON.stringify(room.frameFor('p0')).length;
    console.log(`heroarena: quadro de ${bytes} bytes (8 heróis, 5 coisas)`);
    expect(bytes).toBeLessThan(2500);
  });
});

describe('poderes pela sala', () => {
  it('o poder pedido pela rede aparece no quadro: efeito, recarga e animação', () => {
    const { room, clock } = started();
    toPlay(room, clock);
    // ana é a vaga 1 (kit do Tecelão): Q é o Fio. O quadro mostra a recarga e a animação de lançar, e traz o efeito
    room.receive('ana', [1, 0, 0, 0, 0, 0, 1]);
    for (let i = 0; i < 20; i++) { clock.advance(17); room.tick(); }
    const f = room.frameFor('ana')!;
    const me = f.p.find((p) => p[0] === 1)!;
    expect(me[13]).toBeGreaterThan(0); // recarga do Q
    expect(f.e.length).toBeGreaterThan(0);
    expect(f.e[0]!.length).toBe(9);
  });
});

describe('escolha de herói', () => {
  it('sem escolha vale a ordem de entrada; a escolha vale na largada e só no lobby', () => {
    const room = new HeroArenaRoomEngine({ code: 'ABCD', now: () => T0, newSeed: () => 's' });
    room.join('ana', 'ana');
    room.join('bia', 'bia');
    expect(room.kitOf('ana')).toBe(0);
    expect(room.kitOf('bia')).toBe(1);
    room.pick('bia', 3);
    expect(room.kitOf('bia')).toBe(3);
    expect(() => room.pick('bia', 4)).toThrow();
    expect(() => room.pick('bia', 'x')).toThrow();
    expect(() => room.pick('zed', 1)).toThrow();
    room.setReady('bia', true);
    room.start('ana');
    const snap = (room as unknown as { extraSnapshot(): { heroarena: { roster: { id: string; kit: number }[] } } }).extraSnapshot();
    expect(snap.heroarena.roster.find((r) => r.id === 'bia')!.kit).toBe(3);
    expect(() => room.pick('bia', 0)).toThrow(); // fora do lobby
  });
});

