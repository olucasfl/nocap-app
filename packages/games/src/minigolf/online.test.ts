import { describe, expect, it } from 'vitest';
import { GOLF_BALL_RADIUS, GOLF_DT, golfNewBall } from './physics';
import { GOLF_ROOM_DEFAULTS, GolfHoleSim, golfBallCollide, golfPickLevels } from './online';
import { GOLF_TIERS } from './rules';
import { golfServerLevel } from './server-levels';

describe('Mini Golf online', () => {
  it('sorteia as fases pela seed, sem repetir, proporcional às dificuldades e em ordem crescente', () => {
    const a = golfPickLevels('abc', 12);
    expect(a).toEqual(golfPickLevels('abc', 12));
    expect(new Set(a).size).toBe(12);
    expect(a).toEqual([...a].sort((x, y) => x - y));
    expect(golfPickLevels('outra', 12)).not.toEqual(a);
    // 12 buracos: 2 fáceis, 4 médias e 6 difíceis (as fáceis são sempre a minoria)
    const count = (t: 'easy' | 'medium' | 'hard') => a.filter((n) => (GOLF_TIERS[t] as readonly number[]).includes(n)).length;
    expect([count('easy'), count('medium'), count('hard')]).toEqual([2, 4, 6]);
    // em qualquer quantidade as fáceis nunca passam das médias, e as médias nunca passam das difíceis
    for (const n of [3, 6, 9, 12, 18]) {
      const l = golfPickLevels('x', n);
      const c = (t: 'easy' | 'medium' | 'hard') => l.filter((v) => (GOLF_TIERS[t] as readonly number[]).includes(v)).length;
      expect(c('easy')).toBeLessThanOrEqual(c('medium'));
      expect(c('medium')).toBeLessThanOrEqual(c('hard'));
      expect(c('easy')).toBeLessThan(c('hard'));
    }
    for (const n of [3, 6, 9, 18]) expect(golfPickLevels('abc', n)).toHaveLength(n);
    // 25 buracos: todas, na ordem do offline
    expect(golfPickLevels('abc', 25)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
  });

  it('duas bolas que se encontram trocam velocidade e se separam', () => {
    const lv = golfServerLevel(1);
    const a = golfNewBall(lv), b = golfNewBall(lv);
    a.pos = [0, 0.12, 0];
    b.pos = [GOLF_BALL_RADIUS * 1.8, 0.12, 0];
    a.vel = [4, 0, 0];
    a.moving = true;
    const f = golfBallCollide(a, b);
    expect(f).toBeGreaterThan(3);
    expect(b.vel[0]).toBeGreaterThan(3);
    expect(a.vel[0]).toBeLessThan(1);
    expect(b.moving).toBe(true);
    expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2])).toBeGreaterThanOrEqual(GOLF_BALL_RADIUS * 2 - 1e-9);
  });

  it('a tacada só vale com a bola parada, e conta tacadas', () => {
    const sim = new GolfHoleSim(golfServerLevel(1), ['a', 'b'], { collide: true, seconds: 60 });
    expect(sim.shoot('a', [0, -1], 0.3)).toBe(true);
    expect(sim.shoot('a', [0, -1], 0.3)).toBe(false); // ainda rolando
    expect(sim.shoot('x', [0, -1], 0.3)).toBe(false); // não está na partida
    expect(sim.shoot('b', [0, 0], 0.3)).toBe(false); // direção nula
    expect(sim.players.get('a')!.strokes).toBe(1);
    expect(sim.events.some((e) => e.type === 'hit' && e.id === 'a')).toBe(true);
  });

  it('a bola para, volta a mirar e o buraco fecha quando o tempo acaba (conta 18)', () => {
    const sim = new GolfHoleSim(golfServerLevel(1), ['a'], { collide: false, seconds: 5 });
    sim.shoot('a', [0, -1], 0.2);
    for (let i = 0; i < 120 * 4; i++) sim.step();
    expect(sim.players.get('a')!.status).toBe('aim');
    for (let i = 0; i < 120 * 2; i++) sim.step();
    expect(sim.players.get('a')!.status).toBe('failed');
    expect(sim.finished).toBe(true);
    expect(sim.counted('a')).toBe(18);
  });

  it('a bola que cai no copo vale o acerto e libera o buraco', () => {
    const data = golfServerLevel(3);
    const sim = new GolfHoleSim(data, ['a'], { collide: false, seconds: 60 });
    const h = data.holes[0]!.p;
    const p = sim.players.get('a')!;
    // põe a bola perto do buraco, rolando devagar para ele
    p.ball.pos = [h[0], h[1] + 0.12, h[2] + 1.0];
    p.start = [...p.ball.pos] as [number, number, number];
    expect(sim.shoot('a', [0, -1], 0.05)).toBe(true);
    for (let i = 0; i < 120 * 12 && !sim.finished; i++) sim.step();
    expect(sim.finished).toBe(true);
    expect(sim.counted('a')).toBeLessThanOrEqual(2);
    expect(GOLF_ROOM_DEFAULTS.holes).toBe(9);
  });
});

describe('estouro de tacadas nunca trava o buraco (spec 092)', () => {
  const data = golfServerLevel(1);
  const run = (sim: GolfHoleSim, seconds: number, stop: () => boolean) => {
    for (let i = 0; i < seconds / GOLF_DT && !stop(); i++) sim.step();
  };

  it('bola que volta ao ponto da tacada (fora do campo) sem tacadas sobrando estoura, não fica presa "pronta"', () => {
    const sim = new GolfHoleSim(data, ['a', 'b'], { collide: false, seconds: 600, limit: 3 });
    const p = sim.players.get('a')!;
    p.strokes = 3;
    p.status = 'roll';
    p.ball.pos = [0, -50, 0]; // caiu no limbo na última tacada
    p.ball.moving = true;
    run(sim, 2, () => p.status === 'failed');
    expect(p.status).toBe('failed');
  });

  it('jogador "pronto" com o limite já gasto estoura sozinho', () => {
    const sim = new GolfHoleSim(data, ['a'], { collide: false, seconds: 600, limit: 2 });
    const p = sim.players.get('a')!;
    p.strokes = 2;
    p.status = 'aim';
    sim.step();
    expect(p.status).toBe('failed');
    expect(sim.finished).toBe(true);
  });

  it('um acertou e os outros dois estouraram: o buraco fecha (último mapa)', () => {
    const sim = new GolfHoleSim(data, ['a', 'b', 'c'], { collide: true, seconds: 600, limit: 3 });
    sim.players.get('a')!.status = 'holed';
    for (const id of ['b', 'c']) {
      const p = sim.players.get(id)!;
      p.strokes = 3;
      p.status = 'roll';
      p.ball.pos = [0, -50, 0];
      p.ball.moving = true;
    }
    run(sim, 3, () => sim.finished);
    expect(sim.finished).toBe(true);
    expect(sim.counted('b')).toBe(sim.counted('c'));
    expect(sim.counted('a')).toBeLessThan(sim.counted('b'));
  });

  it('bola que não assenta é parada à força e o buraco segue', () => {
    const sim = new GolfHoleSim(data, ['a'], { collide: false, seconds: 600, limit: 1 });
    const p = sim.players.get('a')!;
    expect(sim.shoot('a', [0, 1], 0.01)).toBe(true);
    // finge uma bola que nunca assenta: mantém a velocidade acima do limite de "parada"
    for (let i = 0; i < 40 / GOLF_DT && p.status === 'roll'; i++) {
      p.ball.slowTime = 0;
      sim.step();
      if (p.ball.moving) p.ball.vel = [0.3, p.ball.vel[1], 0];
    }
    expect(p.status).toBe('failed'); // parada à força, sem tacadas: estourou
  });
});
