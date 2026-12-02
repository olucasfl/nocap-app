import { describe, expect, it } from 'vitest';
import { GP_LEAD_ACC, GP_LEAD_FREE_M, GP_LEAD_FULL_M, GP_LEAD_VMAX } from './constants';
import { GpWorld, type GpCar } from './world';

const infos = [
  { id: 'a', name: 'A', color: 0xff7d26 },
  { id: 'b', name: 'B', color: 0x2f5bff },
  { id: 'c', name: 'C', color: 0x33c27f },
];

/** Um mundo no meio da corrida com as posições escolhidas (prog em metros). */
function race(prog: Record<string, number>, mode: 'arcade' | 'real' = 'arcade') {
  const w = new GpWorld('seed', infos, undefined, mode, 3);
  const raw = w as unknown as { phase: string; cars: GpCar[] };
  raw.phase = 'race';
  for (const c of raw.cars) c.prog = prog[c.id] ?? 0;
  return { w, cars: raw.cars };
}
const settle = (w: GpWorld, seconds = 10) => {
  for (let i = 0; i < seconds * 60; i++) (w as unknown as { updateLead(dt: number): void }).updateLead(1 / 60);
};

describe('peso da liderança (Arcade)', () => {
  it('desligado por padrão: ninguém é afetado', () => {
    const { w, cars } = race({ a: 500, b: 100, c: 50 });
    const base = w.vmaxOf(cars[0]!);
    w.step(1 / 60, {});
    expect(cars.every((c) => c.lead === 0)).toBe(true);
    expect(w.vmaxOf(cars[0]!)).toBe(base);
  });

  it('abaixo da vantagem mínima não há peso; acima, cresce até o teto e só no 1º', () => {
    const near = race({ a: 100 + GP_LEAD_FREE_M - 1, b: 100, c: 60 });
    near.w.leadWeight = true;
    settle(near.w);
    expect(near.cars[0]!.lead).toBe(0);

    const far = race({ a: 100 + GP_LEAD_FULL_M + 50, b: 100, c: 60 });
    far.w.leadWeight = true;
    settle(far.w);
    expect(far.cars[0]!.lead).toBeGreaterThan(0.99);
    expect(far.cars[1]!.lead).toBe(0);
    expect(far.cars[2]!.lead).toBe(0);
    const clean = race({ a: 100 + GP_LEAD_FULL_M + 50, b: 100, c: 60 });
    const ratio = far.w.vmaxOf(far.cars[0]!) / clean.w.vmaxOf(clean.cars[0]!);
    expect(ratio).toBeCloseTo(1 - GP_LEAD_VMAX, 2);
    expect(ratio).toBeGreaterThan(0.9); // nunca vira "impossível"
    expect(GP_LEAD_ACC).toBeLessThanOrEqual(0.2);
  });

  it('cresce de forma suave (sem degrau) e some quando o 2º chega perto', () => {
    const r = race({ a: 300, b: 100, c: 60 });
    r.w.leadWeight = true;
    let prev = 0;
    let maxStep = 0;
    for (let i = 0; i < 600; i++) {
      (r.w as unknown as { updateLead(dt: number): void }).updateLead(1 / 60);
      maxStep = Math.max(maxStep, Math.abs(r.cars[0]!.lead - prev));
      prev = r.cars[0]!.lead;
    }
    expect(maxStep).toBeLessThan(0.03);
    expect(prev).toBeGreaterThan(0.95);
    r.cars[1]!.prog = 295; // o 2º chegou perto
    settle(r.w, 15);
    expect(r.cars[0]!.lead).toBe(0);
  });

  it('não vale no Realista nem fora da corrida', () => {
    const real = race({ a: 400, b: 100, c: 60 }, 'real');
    real.w.leadWeight = true;
    real.w.step(1 / 60, {});
    expect(real.cars.every((c) => c.lead === 0)).toBe(true);
    const quali = new GpWorld('seed', infos, undefined, 'arcade', 3);
    quali.leadWeight = true;
    quali.step(1 / 60, {});
    expect((quali as unknown as { cars: GpCar[] }).cars.every((c) => c.lead === 0)).toBe(true);
  });
});
