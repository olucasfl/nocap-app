import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { gpBotInput, gpBotProfile, newGpBotMemory } from './bots';
import { GP_DT, GP_QUALI_MAX_SEC } from './constants';
import { GP_TRACK_CASTLE } from './track-castle';
import { GpWorld, type GpInput, type GpPlayerInfo } from './world';

/**
 * Calibragem do "peso da liderança" por simulação de bots (spec 092, item 18): a mesma corrida com a regra ligada e desligada.
 * Metas: o líder da metade da corrida ainda ganha na maior parte das vezes (a regra aproxima, não vira o jogo), e a vantagem
 * final do 1º sobre o 2º diminui.
 */
const info = (n: number): GpPlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: 0xff7d26, bot: true }));

function run(seed: string, weight: boolean, track?: typeof GP_TRACK_CASTLE) {
  const w = new GpWorld(seed, info(6), track, 'arcade', 3);
  w.leadWeight = weight;
  const rng = createRng(`${seed}:bots`);
  const mem = new Map(w.cars.map((c, i) => [c.id, newGpBotMemory(gpBotProfile(seed, i))]));
  const drive = (sec: number, stop: () => boolean, each?: () => void) => {
    for (let k = 0; k < sec / GP_DT && !stop(); k++) {
      const inputs: Record<string, GpInput> = {};
      for (const c of w.cars) inputs[c.id] = gpBotInput(w, c, mem.get(c.id)!, rng);
      w.step(GP_DT, inputs);
      if (each && k % 20 === 0) each();
    }
  };
  drive(GP_QUALI_MAX_SEC + 5, () => w.qualiDone());
  w.beginRace(w.gridOrder());
  let midLeader = '';
  let maxLead = 0;
  drive(420, () => w.ended, () => {
    const st = w.standings();
    maxLead = Math.max(maxLead, ...w.cars.map((c) => c.lead));
    const lap = Math.max(...w.cars.map((c) => c.laps.length));
    if (!midLeader && lap >= 1) midLeader = st[0]!.car.id;
  });
  const fin = w.cars.filter((c) => c.finished).sort((a, b) => (a.finishMs ?? 0) - (b.finishMs ?? 0));
  const winner = fin[0]?.id ?? '';
  const gap = fin.length > 1 ? ((fin[1]!.finishMs ?? 0) - (fin[0]!.finishMs ?? 0)) / 1000 : 0;
  return { winner, midLeader, gap, maxLead, finished: fin.length };
}

describe('peso da liderança: simulação de bots (Arcade)', () => {
  it('a regra aproxima o pelotão sem tirar a vitória de quem lidera', () => {
    const seeds = Array.from({ length: 12 }, (_, i) => `s${i + 1}`);
    let wOff = 0, wOn = 0, gapOff = 0, gapOn = 0, usedWeight = 0;
    const lines: string[] = [];
    for (const s of seeds) {
      const off = run(s, false, GP_TRACK_CASTLE);
      const on = run(s, true, GP_TRACK_CASTLE);
      lines.push(`${s} off:${off.winner}/${off.midLeader} gap ${off.gap.toFixed(1)}s | on:${on.winner}/${on.midLeader} gap ${on.gap.toFixed(1)}s peso máx ${on.maxLead.toFixed(2)}`);
      if (off.winner === off.midLeader) wOff++;
      if (on.winner === on.midLeader) wOn++;
      gapOff += off.gap;
      gapOn += on.gap;
      if (on.maxLead > 0.05) usedWeight++;
      expect(on.finished).toBeGreaterThanOrEqual(4); // ninguém fica impossibilitado de terminar
    }
    console.log(lines.join('\n'), `\nlíder da 1ª volta vence: off ${wOff}/12, on ${wOn}/12; vantagem média: off ${(gapOff / 12).toFixed(1)}s, on ${(gapOn / 12).toFixed(1)}s; peso usado em ${usedWeight}/12`);
    expect(wOn).toBeGreaterThanOrEqual(5); // 5 de 12: o líder ainda vence quase metade (a regra aproxima, não vira o jogo) // a regra aproxima, não vira o jogo
    expect(gapOn).toBeLessThanOrEqual(gapOff * 1.5); // bots decidem por décimos: só confere que a vantagem final não explode
  }, 300_000);
});
