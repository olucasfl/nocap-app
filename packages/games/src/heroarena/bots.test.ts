import { beforeAll, describe, expect, it } from 'vitest';
import { HA_SPAWNS, HaNetSim, HaWorld, haFrameMsg, haInit, haLoadArena, haMode, type HaBotLevel } from './index';

beforeAll(async () => { await haInit(); });

/** Uma arena com `n` bots (kit e nível por vaga) e o modo pedido. */
function arena(bots: Array<[kit: number, level: HaBotLevel]>, mode = 'treino') {
  const w = new HaWorld();
  haLoadArena(w, true);
  const net = new HaNetSim(w);
  bots.forEach(([kit, lvl], i) => {
    const sp = HA_SPAWNS[i]!;
    net.addBot(i + 1, sp, Math.atan2(-sp.x, sp.z), kit, lvl);
  });
  net.setMode(haMode(mode));
  return { w, net };
}

const kills = (net: HaNetSim) => Object.fromEntries(haFrameMsg(net, 1).p.map((r) => [r[0]!, r[11]!]));

describe('bots da Arena de Heróis', () => {
  it('dois bots se enfrentam: alguém abate e ninguém sai da arena', () => {
    const { w, net } = arena([[0, 2], [2, 2]]);
    for (let i = 0; i < 60 * 60; i++) net.tick();
    const k = kills(net);
    expect(k[1]! + k[2]!).toBeGreaterThan(0);
    for (const p of haFrameMsg(net, 1).p) {
      expect(Math.abs(p[1]!)).toBeLessThan(41);
      expect(Math.abs(p[3]!)).toBeLessThan(41);
      expect(p[2]!).toBeGreaterThan(-5);
    }
    w.free();
  });

  it('cada herói em bot usa os próprios poderes (recarga sobe)', () => {
    for (const kit of [0, 1, 2, 3]) {
      const { w, net } = arena([[kit, 2], [(kit + 1) % 4, 1]]);
      let cast = false;
      for (let i = 0; i < 60 * 25 && !cast; i++) {
        net.tick();
        const r = haFrameMsg(net, 1).p.find((p) => p[0] === 1)!;
        if (r[13]! > 0 || r[14]! > 0 || r[15]! > 0) cast = true;
      }
      expect(cast, `kit ${kit} nunca usou poder`).toBe(true);
      w.free();
    }
  });

  it('modo Primeiro a 10 termina e diz quem venceu', () => {
    const { w, net } = arena([[3, 2], [3, 0]], 'abates');
    let n = 0;
    while (net.winner === null && n++ < 60 * 60 * 10) net.tick();
    expect(net.winner).not.toBeNull();
    const msg = haFrameMsg(net, 1);
    expect(msg.w).toBe(net.winner);
    if (net.winner! > 0) expect(msg.p.find((r) => r[0] === net.winner)![11]).toBeGreaterThanOrEqual(10);
    w.free();
  });

  it('modo de 3 minutos termina no tempo e o quadro conta os ticks que faltam', () => {
    const { w, net } = arena([[0, 1], [1, 1]], 'tempo');
    for (let i = 0; i < 60; i++) net.tick();
    expect(haFrameMsg(net, 1).tl).toBe(180 * 60 - 60);
    for (let i = 0; i < 180 * 60; i++) net.tick();
    expect(net.winner).not.toBeNull();
    w.free();
  });

  it('depois do fim ninguém mais abate', () => {
    const { w, net } = arena([[3, 2], [3, 2]], 'abates');
    let n = 0;
    while (net.winner === null && n++ < 60 * 60 * 10) net.tick();
    const before = JSON.stringify(kills(net));
    for (let i = 0; i < 600; i++) net.tick();
    expect(JSON.stringify(kills(net))).toBe(before);
    w.free();
  });

  it('os níveis fazem diferença: difícil vence fácil e médio vence fácil', () => {
    for (const [hi, lo] of [[2, 0], [1, 0]] as Array<[HaBotLevel, HaBotLevel]>) {
      let wins = 0;
      for (const kit of [0, 1, 2, 3]) {
        const { w, net } = arena([[kit, hi], [kit, lo]], 'tempo');
        for (let i = 0; i < 180 * 60 + 5; i++) net.tick();
        if (net.winner === 1) wins++;
        w.free();
      }
      expect(wins, `nível ${hi} contra ${lo}`).toBeGreaterThanOrEqual(3);
    }
  });
});
