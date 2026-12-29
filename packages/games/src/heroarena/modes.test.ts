import { beforeAll, describe, expect, it } from 'vitest';
import {
  HA_KITS, HA_MAPS, HA_MAP_IDS, HA_ROUNDS, HA_ULT, HaNetSim, HaWorld, haFrameMsg, haInit, haLoadArena, haMode, haMap,
  type HaInput, type HaMode,
} from './index';

beforeAll(async () => { await haInit(); });

const inp = (o: Partial<HaInput> = {}): HaInput => ({ seq: 1, mx: 0, mz: 0, yaw: 0, jump: false, ...o });

/** Mundo com o mapa do modo e os heróis entrando pelo modo (como a sala faz). */
function match(modeId: string, players: Array<{ kit: number; team?: number; bot?: 0 | 1 | 2 }>) {
  const mode = haMode(modeId);
  const w = new HaWorld();
  haLoadArena(w, false, mode.map || undefined);
  const net = new HaNetSim(w);
  net.setMode(mode);
  players.forEach((p, i) => net.enter(i + 1, p.kit, p.team ?? i % 2, p.bot));
  return { w, net, mode };
}
const slotsOf = (s: HaNetSim) => (s as unknown as { slots: Map<number, Record<string, number> & { hp: number; ult: number; dead: number }> }).slots;
const view = (s: HaNetSim, id: number) => s.frame().combat[id]!;
const run = (s: HaNetSim, n: number) => { for (let i = 0; i < n; i++) s.tick(); };

describe('mapas (spec 094)', () => {
  it('há 5 mapas e cada modo aponta para um', () => {
    expect(HA_MAP_IDS.length).toBe(5);
    for (const id of ['duelo', 'dominacao', 'ffa', 'horda', 'treino']) expect(HA_MAPS[haMode(id).map as keyof typeof HA_MAPS]).toBeDefined();
  });

  for (const id of HA_MAP_IDS) {
    it(`${id}: todo ponto de nascimento pousa no chão e fica vivo`, () => {
      const m = haMap(id);
      const w = new HaWorld();
      haLoadArena(w, false, id);
      const pts = [...m.teamSpawns[0], ...m.teamSpawns[1], ...m.ffa];
      pts.forEach((p, i) => w.addPlayer(i + 1, p, 0));
      for (let i = 0; i < 90; i++) { pts.forEach((_, k) => w.movePlayer(k + 1, inp({ seq: i + 1 })));  w.step(); }
      pts.forEach((p, i) => {
        const st = w.playerState(i + 1)!;
        expect(st.grounded, `${id} spawn ${i} (${p.x},${p.y},${p.z})`).toBe(true);
        expect(st.y, `${id} spawn ${i}`).toBeGreaterThan(m.voidY);
        expect(Math.abs(st.y - p.y), `${id} spawn ${i} caiu muito`).toBeLessThan(4);
      });
      w.free();
    });
  }

  it('escada do Heliporto: dá para descer ao fosso e subir de novo andando', () => {
    const w = new HaWorld();
    haLoadArena(w, false, 'torre');
    // começa no piso do terraço ao norte do fosso e anda para o centro (+z)
    w.addPlayer(1, { x: 0, y: 0.1, z: -16 }, Math.PI); // yaw π olha para +Z
    let minY = 9;
    for (let i = 0; i < 160; i++) { w.movePlayer(1, inp({ seq: i + 1, mz: 1, yaw: Math.PI })); w.step(); minY = Math.min(minY, w.playerState(1)!.y); }
    expect(minY).toBeLessThan(-1.2);
    // e sobe de volta andando para -z
    for (let i = 0; i < 200; i++) { w.movePlayer(1, inp({ seq: 1000 + i, mz: 1, yaw: 0 })); w.step(); }
    expect(w.playerState(1)!.y).toBeGreaterThan(-0.2);
    w.free();
  });

  it('jump pad lança o herói para o alto no Cruzamento', () => {
    const { w, net } = match('ffa', [{ kit: 0 }, { kit: 1 }]);
    const pad = haMap('cruzamento').pads[0]!;
    w.setPlayerState(1, { x: pad.c.x, y: pad.c.y + 0.05, z: pad.c.z, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true });
    let top = 0;
    for (let i = 0; i < 80; i++) { net.pushInput(1, inp({ seq: i + 1 })); net.tick(); top = Math.max(top, w.playerState(1)!.y); }
    expect(top).toBeGreaterThan(5);
    w.free();
  });
});

describe('Ultimate', () => {
  it('carrega com dano causado e recebido e só dispara cheia', () => {
    const { w, net } = match('livre', [{ kit: 0, team: 0 }, { kit: 2, team: 1 }]);
    const s = slotsOf(net);
    expect(view(net, 1).ult).toBe(0);
    net.pushInput(1, inp({ seq: 1, ab: 4 }));
    run(net, 80);
    expect(view(net, 1).act).not.toBe(7); // sem carga não faz nada
    s.get(1)!.ult = HA_ULT.max;
    net.pushInput(1, inp({ seq: 2, ab: 4 }));
    run(net, 3);
    expect(view(net, 1).ult).toBe(0);
    expect(view(net, 1).act).toBe(7);
    w.free();
  });

  /** Dois heróis frente a frente no chão; o 2 é o alvo (Bastião) e o 1 solta a Ultimate. */
  function duel(kit: number, gap: number) {
    const net = new HaNetSim(new HaWorld());
    net.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
    net.join(1, { x: 0, y: 0.05, z: 0 }, 0, kit, 0);
    net.join(2, { x: 0, y: 0.05, z: -gap }, Math.PI, 2, 1);
    run(net, 30);
    slotsOf(net).get(1)!.ult = HA_ULT.max;
    return net;
  }

  it('Tempestade de teias (Tecelão): dano, prende e deixa lento num raio de 10 m, mas não fora dele', () => {
    const near = duel(1, 6);
    near.pushInput(1, inp({ seq: 1, ab: 4 }));
    run(near, HA_KITS[1]!.ult.windup + 4);
    expect(view(near, 2).hp).toBeLessThan(HA_KITS[2]!.hp);
    expect(view(near, 2).st & 2).toBe(2); // preso
    const far = duel(1, 16);
    far.pushInput(1, inp({ seq: 1, ab: 4 }));
    run(far, HA_KITS[1]!.ult.windup + 4);
    expect(view(far, 2).hp).toBe(HA_KITS[2]!.hp);
  });

  it('o preso não anda nem ataca até o efeito acabar', () => {
    const net = duel(1, 6);
    net.pushInput(1, inp({ seq: 1, ab: 4 }));
    run(net, HA_KITS[1]!.ult.windup + 4);
    const z0 = net.world.playerState(2)!.z;
    for (let i = 0; i < 30; i++) { net.pushInput(2, inp({ seq: i + 1, mz: 1, yaw: Math.PI })); net.tick(); }
    expect(Math.abs(net.world.playerState(2)!.z - z0)).toBeLessThan(3); // só o empurrão, não anda por conta própria
    run(net, HA_KITS[1]!.ult.stun + 5);
    expect(view(net, 2).st & 2).toBe(0);
  });

  it('Unibeam (Armadura): carrega 0,8 s, depois fere continuamente quem está na linha', () => {
    const net = duel(0, 10);
    net.pushInput(1, inp({ seq: 1, ab: 4 }));
    run(net, 30);
    expect(view(net, 2).hp).toBe(HA_KITS[2]!.hp); // ainda carregando
    run(net, 120);
    const lost = HA_KITS[2]!.hp - view(net, 2).hp;
    expect(lost).toBeGreaterThan(30);
    expect(net.frame().events.some((e) => e.kind === 7)).toBe(true);
  });

  it('Impacto da Bifrost (Estrondo): cai no ponto alvo, fere e atordoa em área', () => {
    const net = duel(3, 8);
    net.pushInput(1, inp({ seq: 1, ab: 4 }));
    run(net, HA_KITS[3]!.ult.windup + 6);
    expect(view(net, 2).hp).toBeLessThan(HA_KITS[2]!.hp);
    expect(view(net, 2).st & 2).toBe(2);
  });

  it('Onda de choque (Bastião): arremessa inimigos e dá escudo ao aliado perto', () => {
    const w = new HaWorld();
    w.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
    const net = new HaNetSim(w);
    net.setMode(haMode('livre'));
    net.join(1, { x: 0, y: 0.05, z: 0 }, 0, 2, 0);
    net.join(2, { x: 2, y: 0.05, z: 0 }, 0, 0, 0); // aliado
    net.join(3, { x: 0, y: 0.05, z: -5 }, Math.PI, 1, 1); // inimigo
    run(net, 30);
    slotsOf(net).get(1)!.ult = HA_ULT.max;
    net.pushInput(1, inp({ seq: 1, ab: 4 }));
    run(net, HA_KITS[2]!.ult.windup + 3);
    expect(view(net, 3).hp).toBeLessThan(HA_KITS[1]!.hp);
    expect(view(net, 2).shield).toBeGreaterThan(0);
    expect(view(net, 2).hp).toBe(HA_KITS[0]!.hp); // fogo amigo não existe
    w.free();
  });
});

describe('status, passivas e times', () => {
  function pair(kitA: number, kitB: number, gap = 5) {
    const net = new HaNetSim(new HaWorld());
    net.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
    net.setMode(haMode('livre'));
    net.join(1, { x: 0, y: 0.05, z: 0 }, 0, kitA, 0);
    net.join(2, { x: 0, y: 0.05, z: -gap }, Math.PI, kitB, 1);
    run(net, 30);
    return net;
  }

  it('mesmo time não se fere', () => {
    const net = new HaNetSim(new HaWorld());
    net.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
    net.join(1, { x: 0, y: 0.05, z: 0 }, 0, 0, 0);
    net.join(2, { x: 0, y: 0.05, z: -5 }, Math.PI, 3, 0);
    run(net, 30);
    net.pushInput(1, inp({ seq: 1, ab: 1, atk: true }));
    run(net, 60);
    expect(view(net, 2).hp).toBe(HA_KITS[3]!.hp);
  });

  it('Sobrecarga do reator (Armadura): cada acerto de poder aumenta o dano seguinte, até 3 vezes', () => {
    const net = pair(0, 2, 8);
    const hits: number[] = [];
    let prev = view(net, 2).hp;
    for (let n = 0; n < 5; n++) {
      net.pushInput(1, inp({ seq: n + 1, ab: 1 }));
      run(net, 160);
      const hp = view(net, 2).hp;
      hits.push(prev - hp);
      prev = hp;
      slotsOf(net).get(2)!.hp = HA_KITS[2]!.hp; prev = HA_KITS[2]!.hp;
      net.world.setPlayerState(2, { x: 0, y: 0.05, z: -8, vx: 0, vy: 0, vz: 0, yaw: Math.PI, grounded: true });
    }
    expect(hits[1]!).toBeGreaterThanOrEqual(hits[0]!);
    expect(hits[3]!).toBeGreaterThan(hits[0]!);
    expect(hits[4]!).toBe(hits[3]!); // trava em 3 acúmulos
  });

  it('Postura defensiva (Bastião): golpe na janela de 0,4 s volta para quem bateu', () => {
    const net = pair(2, 0, 1.2);
    net.pushInput(1, inp({ seq: 1, ab: 2 }));
    run(net, 6);
    const before = view(net, 2).hp;
    net.pushInput(2, inp({ seq: 1, atk: true, yaw: Math.PI }));
    run(net, 14);
    expect(view(net, 1).hp).toBe(HA_KITS[2]!.hp); // não levou nada
    expect(view(net, 2).hp).toBeLessThan(before); // quem bateu levou o golpe de volta
  });

  it('Fúria da tempestade (Estrondo): o 3º soco solta um arco que fere outro inimigo perto', () => {
    const net = new HaNetSim(new HaWorld());
    net.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
    net.join(1, { x: 0, y: 0.05, z: 0 }, 0, 3, 0);
    net.join(2, { x: 0, y: 0.05, z: -1 }, Math.PI, 2, 1);
    net.join(3, { x: 3, y: 0.05, z: -2 }, Math.PI, 2, 1);
    run(net, 30);
    for (let n = 0; n < 3; n++) { net.pushInput(1, inp({ seq: n + 1, atk: true })); run(net, 40); net.world.setPlayerState(2, { x: 0, y: 0.05, z: -1, vx: 0, vy: 0, vz: 0, yaw: Math.PI, grounded: true }); }
    expect(view(net, 3).hp).toBeLessThan(HA_KITS[2]!.hp);
    expect(net.frame().events.some((e) => e.kind === 11)).toBe(true);
  });

  it('Propulsão tática (Armadura): toque novo no pulo, já no ar, dispara o dash aéreo uma vez por voo', () => {
    const net = new HaNetSim(new HaWorld());
    net.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
    net.join(1, { x: 0, y: 3, z: 0 }, 0, 0, 0);
    run(net, 5); // ainda no ar
    const before = net.world.playerState(1)!;
    expect(before.grounded).toBe(false);
    net.pushInput(1, inp({ seq: 1, jump: false, mz: 1 }));
    run(net, 1);
    net.pushInput(1, inp({ seq: 2, jump: true, mz: 1 }));
    run(net, 4);
    const after = net.world.playerState(1)!;
    expect(Math.hypot(after.vx, after.vz)).toBeGreaterThan(8); // virou impulso horizontal para a frente (-Z)
    expect(after.vz).toBeLessThan(-8);
    // segundo toque no mesmo voo não faz nada
    net.pushInput(1, inp({ seq: 3, jump: false, mz: 1 }));
    run(net, 1);
    const vzMid = net.world.playerState(1)!.vz;
    net.pushInput(1, inp({ seq: 4, jump: true, mz: 1 }));
    run(net, 1);
    expect(net.world.playerState(1)!.vz).toBeGreaterThanOrEqual(vzMid - 1);
  });

  it('Propulsão tática: no ar a Armadura recarrega os poderes mais rápido do que no chão', () => {
    const cdAfter = (y: number) => {
      const net = new HaNetSim(new HaWorld());
      net.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
      net.join(1, { x: 0, y, z: 0 }, 0, 0, 0);
      net.join(2, { x: 0, y: 0.05, z: -6 }, 0, 2, 1);
      run(net, 3);
      net.pushInput(1, inp({ seq: 1, ab: 1 }));
      run(net, 20);
      const c0 = view(net, 1).cd[0];
      run(net, 30);
      return c0 - view(net, 1).cd[0];
    };
    expect(cdAfter(40)).toBeGreaterThan(cdAfter(0.05)); // caindo de 40 m: fica no ar os 30 ticks medidos
  });

  it('Salto duplo (Tecelão): um segundo toque no ar impulsiona para cima, uma vez por voo', () => {
    const net = new HaNetSim(new HaWorld());
    net.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
    net.join(1, { x: 0, y: 30, z: 0 }, 0, 1, 0);
    run(net, 40); // pegando velocidade de queda
    expect(net.world.playerState(1)!.vy).toBeLessThan(-5);
    net.pushInput(1, inp({ seq: 1, jump: false }));
    run(net, 1);
    net.pushInput(1, inp({ seq: 2, jump: true }));
    run(net, 2);
    expect(net.world.playerState(1)!.vy).toBeGreaterThan(5);
  });

  it('Sentido Aranha (Tecelão): alerta quando um inimigo ataca pelas costas', () => {
    const net = new HaNetSim(new HaWorld());
    net.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
    net.join(1, { x: 0, y: 0.05, z: 0 }, 0, 1, 0); // olha para -Z
    net.join(2, { x: 0, y: 0.05, z: 5 }, 0, 0, 1); // inimigo atrás (+Z), olhando para -Z
    run(net, 30);
    expect(view(net, 1).st & 128).toBe(0);
    net.pushInput(2, inp({ seq: 1, ab: 1, yaw: Math.PI }));
    let saw = false;
    for (let i = 0; i < 20; i++) { net.tick(); if (view(net, 1).st & 128) saw = true; }
    expect(saw).toBe(true);
  });

  it('Condutor de tempestade (Estrondo): a carga sobe a cada acerto, o 3º soco é eletrificado', () => {
    const net = new HaNetSim(new HaWorld());
    net.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
    net.join(1, { x: 0, y: 0.05, z: 0 }, 0, 3, 0);
    net.join(2, { x: 0, y: 0.05, z: -1 }, Math.PI, 2, 1);
    run(net, 30);
    const reset = () => net.world.setPlayerState(2, { x: 0, y: 0.05, z: -1, vx: 0, vy: 0, vz: 0, yaw: Math.PI, grounded: true });
    const dmg: number[] = [];
    for (let n = 0; n < 3; n++) {
      const hp0 = view(net, 2).hp + view(net, 2).shield;
      net.pushInput(1, inp({ seq: n + 1, atk: true })); run(net, 40);
      dmg.push(hp0 - (view(net, 2).hp + view(net, 2).shield));
      if (n < 2) expect((view(net, 1).st >> 8) & 3).toBe(n + 1);
      reset();
    }
    expect(dmg[2]!).toBeGreaterThan(dmg[0]!); // +30% no soco carregado
    expect((view(net, 1).st >> 8) & 3).toBe(0); // descarregou
  });

  it('Defesa inabalável (Bastião): aparar solta uma onda de choque que empurra quem está perto', () => {
    const net = pair(2, 0, 1.2);
    net.join(3, { x: 2.5, y: 0.05, z: 0 }, Math.PI, 0, 1);
    net.pushInput(1, inp({ seq: 1, ab: 2 }));
    run(net, 6);
    net.pushInput(2, inp({ seq: 1, atk: true, yaw: Math.PI }));
    run(net, 14);
    expect(net.frame().events.some((e) => e.kind === 9)).toBe(true); // choque
    expect(Math.hypot(net.world.playerState(3)!.vx, net.world.playerState(3)!.vz)).toBeGreaterThan(0.5);
  });

  it('Balanço de teia (Tecelão) prende no ponto alto do mapa e sobe', () => {
    const { w, net } = match('ffa', [{ kit: 1 }, { kit: 0 }]);
    const m = haMap('cruzamento');
    // perto de uma antena, olhando para ela
    const a = m.anchors[0]!;
    const px = a.x + 8, pz = a.z + 8;
    w.setPlayerState(1, { x: px, y: 0.05, z: pz, vx: 0, vy: 0, vz: 0, yaw: Math.atan2(-(a.x - px), -(a.z - pz)), grounded: true });
    let top = 0;
    net.pushInput(1, inp({ seq: 1, ab: 3, yaw: w.playerState(1)!.yaw }));
    let sawWeb = false;
    for (let i = 0; i < 90; i++) { net.tick(); top = Math.max(top, w.playerState(1)!.y); if (net.frame().events.some((e) => e.kind === 10)) sawWeb = true; }
    expect(top).toBeGreaterThan(4);
    expect(sawWeb).toBe(true);
    w.free();
  });
});

describe('modos', () => {
  it('Duelo: melhor de 5, a rodada fecha quando um time cai, e o 3º ponto encerra a partida', () => {
    const { w, net } = match('duelo', [{ kit: 0, team: 0 }, { kit: 2, team: 1 }]);
    const s = slotsOf(net);
    for (let round = 1; round <= 3; round++) {
      s.get(2)!.hp = 1;
      net.pushInput(1, { seq: round * 1000, mx: 0, mz: 0, yaw: 0, jump: false, atk: true });
      // teletransporta o alvo para a frente do atacante e solta o soco
      const a = net.world.playerState(1)!;
      net.world.setPlayerState(2, { x: a.x, y: a.y, z: a.z - 0.9, vx: 0, vy: 0, vz: 0, yaw: Math.PI, grounded: true });
      run(net, 40);
      const m = net.frame().mode!;
      expect(m.rd!.w[0]).toBe(round);
      if (round < 3) {
        expect(net.winner).toBeNull();
        run(net, HA_ROUNDS.between + 5); // intervalo e nova rodada
        expect(net.frame().mode!.rd!.ph).toBe(0);
        expect(view(net, 2).hp).toBe(HA_KITS[2]!.hp); // todos voltam com vida cheia
      }
    }
    expect(net.winner).toBe(1);
    expect(net.winningTeam).toBe(0);
    w.free();
  });

  it('Duelo: acabado o tempo da rodada a zona de morte súbita fecha e derruba quem fica fora', () => {
    const { w, net } = match('duelo', [{ kit: 0, team: 0 }, { kit: 2, team: 1 }]);
    run(net, HA_ROUNDS.seconds * 60 + 5);
    expect(net.frame().mode!.rd!.ph).toBe(2);
    const r0 = net.frame().mode!.rd!.zr;
    run(net, 600);
    const m = net.frame().mode!;
    expect(m.rd!.zr).toBeLessThan(r0);
    w.free();
  });

  it('Dominação: sozinho na zona sobe a barra; disputa trava; prorrogação só termina com a zona livre', () => {
    const { w, net } = match('dominacao', [{ kit: 0, team: 0 }, { kit: 2, team: 1 }, { kit: 3, team: 1 }]);
    const c = haMap('torre').point!.c;
    const put = (id: number, dx: number) => net.world.setPlayerState(id, { x: c.x + dx, y: c.y + 0.05, z: c.z, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true });
    const far = (id: number) => net.world.setPlayerState(id, { x: 30, y: 0.05, z: 30 + id, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true });
    put(1, 0); far(2); far(3);
    run(net, 600);
    const p0 = net.frame().mode!.hp!.p[0];
    expect(p0).toBeGreaterThan(5);
    // inimigo entra: disputa, a barra para
    put(2, 1.5);
    run(net, 300);
    const m = net.frame().mode!.hp!;
    expect(m.contested).toBe(true);
    expect(m.p[0]).toBeCloseTo(p0, 0);
    // vai a 100% com o inimigo dentro: fica em prorrogação e não vence
    const h = (net as unknown as { hill: { p: [number, number] } }).hill;
    h.p[0] = 100;
    run(net, 60);
    expect(net.winner).toBeNull();
    expect(net.frame().mode!.hp!.ot).toBe(true);
    // inimigo sai: o time 0 vence
    far(2);
    run(net, 30);
    expect(net.winner).toBe(1);
    expect(net.winningTeam).toBe(0);
    w.free();
  });

  it('Caos: orbs de cura e de Ultimate; quem chega a 15 abates vence', () => {
    const { w, net } = match('ffa', [{ kit: 0 }, { kit: 1 }, { kit: 2 }, { kit: 3 }]);
    const m = haMap('cruzamento');
    const s = slotsOf(net);
    expect(net.frame().mode!.orbs!.length).toBe(m.orbs.length);
    // cura: fere o herói e leva-o ao orb de tipo 0
    s.get(1)!.hp = 30;
    const heal = m.orbs.findIndex((_, i) => i % 2 === 0);
    const o = m.orbs[heal]!;
    w.setPlayerState(1, { x: o.x, y: o.y, z: o.z, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true });
    run(net, 3);
    expect(view(net, 1).hp).toBeGreaterThan(30);
    expect(net.frame().mode!.orbs![heal]![4]).toBe(0); // sumiu e volta depois
    // orb de Ultimate
    const ui = m.orbs.findIndex((_, i) => i % 2 === 1);
    const u = m.orbs[ui]!;
    const before = view(net, 2).ult;
    w.setPlayerState(2, { x: u.x, y: u.y, z: u.z, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true });
    run(net, 3);
    expect(view(net, 2).ult).toBeGreaterThan(before + 30);
    // 15 abates
    s.get(3)!.kills = 14;
    s.get(4)!.hp = 1;
    const a = net.world.playerState(3)!;
    net.world.setPlayerState(4, { x: a.x, y: a.y, z: a.z - 0.9, vx: 0, vy: 0, vz: 0, yaw: Math.PI, grounded: true });
    net.pushInput(3, inp({ seq: 1, atk: true }));
    run(net, 40);
    expect(net.winner).toBe(3);
    w.free();
  });

  it('Horda: ondas com mais inimigos, chefe na 3ª, pontuação com combo e fim quando todos caem', () => {
    const { w, net } = match('horda', [{ kit: 0, team: 0 }]);
    const horde = () => net.frame().mode!.wv!;
    run(net, 200);
    expect(horde().n).toBe(1);
    run(net, 300);
    const n1 = horde().alive;
    expect(n1).toBeGreaterThan(0);
    // mata todos os inimigos da onda 1 (vida zero direta) e confere pontuação com combo
    const kill = () => { for (const [, s] of slotsOf(net)) if (s.foe && s.dead === 0) { s.hp = 1; (net as unknown as { rawDamage(a: number, as: unknown, t: number, ts: unknown, d: number): void }).rawDamage(1, slotsOf(net).get(1), -1, s, 5); } };
    for (let i = 0; i < 20; i++) { kill(); run(net, 45); }
    expect(horde().score).toBeGreaterThan(100);
    expect(horde().best).toBeGreaterThan(1);
    // espera a onda 2 e a 3, que traz chefe
    for (let i = 0; i < 40 && horde().n < 3; i++) { kill(); run(net, 60); }
    expect(horde().n).toBeGreaterThanOrEqual(3);
    let boss = false;
    for (let i = 0; i < 20; i++) { run(net, 30); if (horde().boss) boss = true; }
    expect(boss).toBe(true);
    // jogador morre: fim
    slotsOf(net).get(1)!.hp = 1;
    (net as unknown as { kill(a: number, as: null, t: number, ts: unknown): void }).kill(-1, null, 1, slotsOf(net).get(1));
    run(net, 3);
    expect(net.winner).toBe(-1);
    w.free();
  });

  it('Treino: bonecos com medidor de DPS, recarga infinita e troca de herói na hora', () => {
    const { w, net } = match('treino', [{ kit: 0, team: 0 }]);
    const m = net.frame().mode!;
    expect(m.dm!.length).toBeGreaterThanOrEqual(4);
    // fere o boneco parado e confere o DPS
    const dummy = m.dm![0]![0]!;
    const d = net.world.playerState(dummy)!;
    net.world.setPlayerState(1, { x: d.x, y: d.y, z: d.z + 6, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true });
    run(net, 20);
    for (let i = 0; i < 4; i++) { net.pushInput(1, inp({ seq: i * 2 + 1, ab: 1 })); run(net, 20); }
    const after = net.frame().mode!.dm!.find((r) => r[0] === dummy)!;
    expect(after[2]!).toBeGreaterThan(0);
    expect(after[1]!).toBeGreaterThan(0);
    // recarga infinita: a Rajada sai de novo logo em seguida
    expect(view(net, 1).cd[0]).toBe(0);
    // Ultimate sempre cheia e troca de herói
    expect(view(net, 1).ult).toBe(HA_ULT.max);
    net.pushInput(1, inp({ seq: 50, kit: 3 }));
    run(net, 2);
    expect(view(net, 1).kit).toBe(3);
    expect(view(net, 1).hp).toBe(HA_KITS[3]!.hp);
    // o boneco morto volta
    const sl = slotsOf(net).get(dummy)!;
    sl.hp = 1;
    (net as unknown as { rawDamage(a: number, as: unknown, t: number, ts: unknown, d: number): void }).rawDamage(1, slotsOf(net).get(1), dummy, sl, 9);
    expect(view(net, dummy).hp).toBe(0);
    run(net, 90);
    expect(view(net, dummy).hp).toBeGreaterThan(0);
    w.free();
  });

  it('o quadro de rede leva o que o HUD precisa (ult, time, herói, modo)', () => {
    const { w, net } = match('duelo', [{ kit: 1, team: 0 }, { kit: 2, team: 1 }]);
    const f = haFrameMsg(net, 1);
    expect(f.p[0]!.length).toBeGreaterThanOrEqual(22);
    expect(f.p[0]![17]).toBe(0);
    expect(f.p[1]![17]).toBe(1);
    expect(f.p[0]![18]).toBe(1);
    expect(f.m?.k).toBe('rounds');
    w.free();
  });

  it('modos conhecidos são os cinco e ficam na lista da tela', () => {
    const shown = (['duelo', 'dominacao', 'ffa', 'horda', 'treino'] as const).map((id) => haMode(id) as HaMode);
    expect(shown.map((m) => m.kind)).toEqual(['rounds', 'hill', 'ffa', 'horde', 'training']);
  });
});

describe('poderes especiais (spec 094)', () => {
  /** Herói 1 olha para -z; o alvo (Bastião, vaga 2) fica `gap` metros à frente, no time contrário. */
  function arena(kit: number, gap: number) {
    const net = new HaNetSim(new HaWorld());
    net.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
    net.join(1, { x: 0, y: 0.05, z: 0 }, 0, kit, 0);
    net.join(2, { x: 0, y: 0.05, z: -gap }, Math.PI, 2, 1);
    run(net, 30);
    return net;
  }
  const fire = (net: HaNetSim, n: number) => { net.pushInput(1, inp({ seq: 1, ab: 5 })); run(net, n); };

  it('todo herói tem um especial e ele entra na linha do quadro', () => {
    HA_KITS.forEach((k) => expect(k.special.name.length).toBeGreaterThan(0));
    const net = arena(0, 8);
    fire(net, 3);
    expect(view(net, 1).cd[3]).toBeGreaterThan(0);
    const msg = haFrameMsg(net, 1);
    expect(msg.p.find((r) => r[0] === 1)!.length).toBe(23);
  });

  it('Micro-mísseis (Armadura): atingem o inimigo à frente, com atraso, e não atrás', () => {
    const net = arena(0, 10);
    fire(net, HA_KITS[0]!.special.windup + 50);
    expect(view(net, 2).hp).toBeLessThan(HA_KITS[2]!.hp);
    const behind = arena(0, -10);
    fire(behind, HA_KITS[0]!.special.windup + 50);
    expect(view(behind, 2).hp).toBe(HA_KITS[2]!.hp);
  });

  it('Martelo que volta (Estrondo): fere na ida e de novo na volta', () => {
    const net = arena(3, 8);
    fire(net, HA_KITS[3]!.special.windup + 14);
    const afterOut = view(net, 2).hp;
    expect(afterOut).toBeLessThan(HA_KITS[2]!.hp);
    run(net, 40);
    expect(view(net, 2).hp).toBeLessThan(afterOut);
  });

  it('Escudo ricochete (Bastião): salta para um segundo inimigo perto do primeiro', () => {
    const net = new HaNetSim(new HaWorld());
    net.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 80, y: 0.5, z: 80 });
    net.join(1, { x: 0, y: 0.05, z: 0 }, 0, 2, 0);
    net.join(2, { x: 0, y: 0.05, z: -9 }, Math.PI, 0, 1);
    net.join(3, { x: 5, y: 0.05, z: -12 }, Math.PI, 0, 1);
    run(net, 30);
    fire(net, HA_KITS[2]!.special.windup + 3);
    expect(view(net, 2).hp).toBeLessThan(HA_KITS[0]!.hp);
    expect(view(net, 3).hp).toBeLessThan(HA_KITS[0]!.hp);
  });

  it('Armadilha de teia (Tecelão): prende quem pisa e some depois de usada', () => {
    const net = arena(1, 3);
    fire(net, HA_KITS[1]!.special.windup + 2);
    // o alvo está exatamente onde a armadilha cai (3 m à frente)
    run(net, 3);
    expect(view(net, 2).st & 2).toBe(2);
    expect(view(net, 2).hp).toBeLessThan(HA_KITS[2]!.hp);
    const traps = (net as unknown as { traps: unknown[] }).traps;
    expect(traps.length).toBe(0);
  });
});
