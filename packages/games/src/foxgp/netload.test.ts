import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { gpBotInput, gpBotProfile, newGpBotMemory } from './bots';
import { GP_DT } from './constants';
import { GP_SNAP_EVERY, GpHost, gpSnapshotFor } from './net';
import { GpWorld, type GpInput, type GpPlayerInfo } from './world';

/**
 * Carga de rede do líder (spec 092, item 18): quanto o celular do líder precisa ENVIAR por segundo com 12 e 20 carros. Cada
 * pessoa recebe o estado completo só do próprio carro e o resumo dos outros; o custo é por pessoa (bots não são clientes).
 * Mede o JSON do estado, que é o que o servidor da sala repassa, a 60/GP_SNAP_EVERY estados por segundo.
 */
function upload(cars: number, humans: number) {
  const infos: GpPlayerInfo[] = Array.from({ length: cars }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: 0xff7d26, bot: i >= humans }));
  const w = new GpWorld('load', infos, undefined, 'arcade', 3);
  w.autoEnd = false;
  w.beginRace(infos.map((p) => p.id));
  const host = new GpHost(w, 'p0');
  const rng = createRng('load:bots');
  const mem = new Map(w.cars.map((c, i) => [c.id, newGpBotMemory(gpBotProfile('load', i))]));
  let bytes = 0;
  let snaps = 0;
  const steps = 20 * 60; // 20 s de corrida
  for (let k = 0; k < steps; k++) {
    const inputs: Record<string, GpInput> = {};
    for (const c of w.cars) inputs[c.id] = gpBotInput(w, c, mem.get(c.id)!, rng);
    w.step(GP_DT, inputs);
    if (k % GP_SNAP_EVERY === 0) {
      const s = host.snapshot();
      // uma cópia para cada pessoa (menos o líder), com o estado completo só do carro dela
      for (let h = 1; h < humans; h++) bytes += JSON.stringify(gpSnapshotFor(s, [h])).length;
      snaps++;
    }
  }
  return { kbps: bytes / 1024 / (steps / 60), perSnap: bytes / Math.max(1, snaps) / Math.max(1, humans - 1) };
}

describe('carga de rede do líder (Fox GP)', () => {
  it('12 pessoas e 20 carros (8 bots) cabem no que um celular consegue enviar', () => {
    const a = upload(12, 12);
    const b = upload(20, 12);
    const c = upload(20, 4);
    console.log(`12 carros/12 pessoas: ${a.kbps.toFixed(0)} KB/s (${a.perSnap.toFixed(0)} B por estado por pessoa)\n20 carros/12 pessoas: ${b.kbps.toFixed(0)} KB/s\n20 carros/4 pessoas: ${c.kbps.toFixed(0)} KB/s`);
    // teto de projeto: um celular em 4G aguenta ~1 MB/s de subida com folga; passar de 700 KB/s é o limite que o HANDOFF citava
    expect(a.kbps).toBeLessThan(700);
    expect(b.kbps).toBeLessThan(700);
    expect(c.kbps).toBeLessThan(b.kbps);
  }, 120_000);
});
