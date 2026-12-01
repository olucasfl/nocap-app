import { describe, expect, it } from 'vitest';
import { GolfLevel, golfNewBall, type GolfLevelData } from './physics';
import { GolfNetWorld } from './predict';
import { golfCountedStrokes, golfFailStrokes, golfStrokeLimit } from './rules';
import { GolfHoleSim } from './online';
import { golfServerLevel } from './server-levels';

const lv = () => new GolfLevel(golfServerLevel(1) as GolfLevelData);

describe('GolfNetWorld: só mostra o que o servidor mandou', () => {
  it('interpola entre dois quadros sem passar de nenhum dos dois', () => {
    const w = new GolfNetWorld(lv());
    w.advance(0, 0);
    w.apply(0, { pos: [0, 0, 0], vel: [2, 0, 0], st: 1, age: 0 });
    w.advance(0.0334, 0);
    w.apply(0, { pos: [0.0668, 0, 0], vel: [2, 0, 0], st: 1, age: 0 });
    w.advance(0.0666, 0);
    for (let i = 0; i < 12; i++) {
      w.advance(0.01, 0);
      const x = w.pos(0)![0];
      expect(x).toBeGreaterThanOrEqual(-1e-9);
      expect(x).toBeLessThanOrEqual(0.0668 + 0.2 * 2 + 1e-6);
    }
  });
  it('quadro que volta ao ponto da tacada não vira corrida pelo campo', () => {
    const w = new GolfNetWorld(lv());
    w.apply(0, { pos: [0, 0, 0], vel: [5, 0, 0], st: 1, age: 0 });
    w.advance(0.05, 0);
    w.apply(0, { pos: [6, 0, 0], vel: [0, 0, 0], st: 0, age: 0 });
    let max = 0;
    for (let i = 0; i < 20; i++) {
      w.advance(0.01, 0);
      max = Math.max(max, Math.abs(w.pos(0)![0] - (w.pos(0)![0] > 3 ? 6 : 0)));
    }
    expect(max).toBeLessThan(0.5);
  });
  it('no buraco: fica na posição final e parada', () => {
    const w = new GolfNetWorld(lv());
    w.apply(0, { pos: [1, 0, 1], vel: [1, 0, 0], st: 2, age: 0 });
    w.advance(0.5, 0);
    expect(w.pos(0)).toEqual([1, 0, 1]);
    expect(w.vel(0)).toEqual([0, 0, 0]);
  });
});

describe('limite de tacadas por fase', () => {
  it('é bem menor que 16 e cresce com o par', () => {
    const lim = [1, 4, 8, 18, 25].map(golfStrokeLimit);
    expect(lim.every((n) => n <= 11)).toBe(true);
    expect(golfStrokeLimit(1)).toBe(5);
    expect(golfStrokeLimit(25)).toBe(11);
    expect(golfFailStrokes(1)).toBe(7);
    expect(golfCountedStrokes(9, false, 1)).toBe(7);
    expect(golfCountedStrokes(9, true, 1)).toBe(5);
  });
  it('o servidor recusa a tacada depois do limite da fase e fecha o buraco', () => {
    const data = golfServerLevel(1);
    const sim = new GolfHoleSim(data, ['a'], { collide: false, seconds: 600, limit: 2 });
    const p = sim.players.get('a')!;
    expect(golfNewBall(data).pos).toEqual(p.ball.pos);
    for (let i = 0; i < 2; i++) {
      expect(sim.shoot('a', [0, 1], 0.05)).toBe(true);
      for (let k = 0; k < 120 * 12 && p.status === 'roll'; k++) sim.step();
    }
    for (let k = 0; k < 60 && sim.players.get('a')!.status === 'aim'; k++) sim.step();
    expect(sim.shoot('a', [0, 1], 0.05)).toBe(false);
  });
  it('depois do primeiro encaçapar os outros têm pouco tempo', () => {
    const sim = new GolfHoleSim(golfServerLevel(1), ['a', 'b'], { collide: false, seconds: 600, limit: 9 });
    sim.players.get('a')!.status = 'holed';
    (sim as unknown as { firstHoledAt: number }).firstHoledAt = 0;
    while (!sim.finished && sim.t < 100) sim.step();
    expect(sim.finished).toBe(true);
    expect(sim.t).toBeLessThan(65);
  });
});
