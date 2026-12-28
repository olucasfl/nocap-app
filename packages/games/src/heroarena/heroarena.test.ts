import { beforeAll, describe, expect, it } from 'vitest';
import { HA_ACT, HA_BODY, HA_COMBAT, HA_DT, HA_FX, HA_GUARD_TAKES, HA_KITS, HaNetSim, HaPredictor, HaWorld, haAimDir, haCameraPose, haInit, haLoadArena, type HaInput } from './index';

beforeAll(async () => { await haInit(); });

let seq = 0;
const inp = (o: Partial<HaInput> = {}): HaInput => ({ seq: ++seq, mx: 0, mz: 0, yaw: 0, jump: false, ...o });

/** Mundo só com chão (e o que o teste quiser) e um herói parado no chão. */
function flat(opts: { direct?: boolean } = {}) {
  const w = new HaWorld(opts);
  w.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 50, y: 0.5, z: 50 });
  w.addPlayer(1, { x: 0, y: 0.05, z: 0 });
  return w;
}
function run(w: HaWorld, n: number, mk: () => HaInput, id = 1) {
  for (let i = 0; i < n; i++) { w.movePlayer(id, mk()); w.step(); }
}

describe('movimento do herói', () => {
  it('cai, pousa e fica no chão', () => {
    const w = flat();
    run(w, 60, () => inp());
    const s = w.playerState(1)!;
    expect(s.grounded).toBe(true);
    expect(s.y).toBeGreaterThan(-0.05);
    expect(s.y).toBeLessThan(0.1);
  });

  it('andar para a frente com yaw 0 vai para -Z e atinge a velocidade de corrida', () => {
    const w = flat();
    run(w, 30, () => inp());
    const z0 = w.playerState(1)!.z;
    run(w, 60, () => inp({ mz: 1 }));
    const s = w.playerState(1)!;
    expect(s.z).toBeLessThan(z0 - HA_BODY.run * 0.8);
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(HA_BODY.run, 1);
  });

  it('diagonal não é mais rápida que reta', () => {
    const w = flat();
    run(w, 90, () => inp({ mx: 1, mz: 1 }));
    const s = w.playerState(1)!;
    expect(Math.hypot(s.vx, s.vz)).toBeLessThanOrEqual(HA_BODY.run + 0.01);
  });

  it('entrada com lixo (NaN, valores enormes) não quebra nem acelera', () => {
    const w = flat();
    run(w, 60, () => inp({ mx: 1e9, mz: NaN }));
    const s = w.playerState(1)!;
    expect(Number.isFinite(s.x)).toBe(true);
    expect(Math.hypot(s.vx, s.vz)).toBeLessThanOrEqual(HA_BODY.run + 0.01);
  });

  it('pula e volta; no ar não pula de novo', () => {
    const w = flat();
    run(w, 30, () => inp());
    let top = 0;
    let airJumps = 0;
    let prev = w.playerState(1)!;
    for (let i = 0; i < 90; i++) {
      w.movePlayer(1, inp({ jump: true })); // segura o botão o tempo todo
      w.step();
      const s = w.playerState(1)!;
      top = Math.max(top, s.y);
      // Pulo no ar seria a velocidade vertical SUBIR sem ele ter estado no chão no tick anterior.
      if (!prev.grounded && !s.grounded && s.vy > prev.vy) airJumps++;
      prev = s;
    }
    expect(top).toBeGreaterThan(0.8);
    expect(top).toBeLessThan((HA_BODY.jump ** 2) / (2 * HA_BODY.gravity) + 0.2);
    expect(airJumps).toBe(0);
  });

  it('parede para o herói e ele não vaza', () => {
    const w = flat();
    w.addStaticBox({ x: 0, y: 2, z: -5 }, { x: 10, y: 2, z: 0.5 });
    run(w, 180, () => inp({ mz: 1 }));
    const s = w.playerState(1)!;
    expect(s.z).toBeGreaterThan(-4.5 + 0.3);
    expect(s.z).toBeLessThan(-3.9);
  });

  it('sobe degrau de 0,25 m e não sobe de 1 m', () => {
    const w = flat();
    w.addStaticBox({ x: 0, y: 0.125, z: -10 }, { x: 5, y: 0.125, z: 5 }); // degrau de 0,25 m, 10 m de fundo
    w.addStaticBox({ x: 0, y: 0.5, z: -25 }, { x: 5, y: 0.5, z: 1 }); // muro de 1 m
    run(w, 100, () => inp({ mz: 1 }));
    expect(w.playerState(1)!.y).toBeGreaterThan(0.2);
    run(w, 300, () => inp({ mz: 1 }));
    expect(w.playerState(1)!.z).toBeGreaterThan(-23.7);
  });

  it('empurra uma caixa leve para a frente', () => {
    const w = flat();
    w.addProp(1000, { x: 0, y: 0.5, z: -3 }, { x: 0.5, y: 0.5, z: 0.5 }, 0.3);
    run(w, 180, () => inp({ mz: 1 }));
    const crate = w.snapshot().props[0]!;
    expect(crate.z).toBeLessThan(-3.5);
  });

  it('dois mundos com as mesmas entradas dão exatamente o mesmo resultado', () => {
    const script = (n: number): HaInput => ({ seq: n, mx: Math.sin(n / 20), mz: n % 90 < 60 ? 1 : 0, yaw: n / 50, jump: n % 70 === 0 });
    const out = [0, 1].map(() => {
      const w = new HaWorld();
      haLoadArena(w, true);
      w.addPlayer(1, { x: 0, y: 0.1, z: 5 });
      for (let n = 1; n <= 600; n++) { w.movePlayer(1, script(n)); w.step(); }
      return JSON.stringify(w.snapshot());
    });
    expect(out[0]).toBe(out[1]);
  });
});

describe('câmera em terceira pessoa', () => {
  it('em campo aberto fica na distância cheia atrás do herói', () => {
    const w = flat();
    run(w, 30, () => inp());
    const s = w.playerState(1)!;
    const c = haCameraPose(w, s, 0, 0.2, 1);
    expect(Math.hypot(c.pos.x - c.look.x, c.pos.y - c.look.y, c.pos.z - c.look.z)).toBeGreaterThan(4);
    expect(c.pos.z).toBeGreaterThan(s.z); // atrás de quem olha para -Z
  });

  it('com parede atrás, a câmera encosta nela e não atravessa', () => {
    const w = flat();
    w.addStaticBox({ x: 0, y: 3, z: 2 }, { x: 10, y: 3, z: 0.2 });
    run(w, 30, () => inp());
    const s = w.playerState(1)!;
    const c = haCameraPose(w, s, 0, 0.2, 1);
    expect(c.pos.z).toBeLessThan(1.8);
    expect(c.pos.z).toBeGreaterThan(s.z);
  });

  it('haAimDir é unitário e yaw 0 olha para -Z', () => {
    const d = haAimDir(0, 0);
    expect(d.z).toBeCloseTo(-1);
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1);
    expect(haAimDir(0.7, 0.4).y).toBeGreaterThan(0);
  });
});

describe('rede: servidor autoritativo e previsão', () => {
  const setup = (props = true) => {
    const server = new HaNetSim(new HaWorld());
    haLoadArena(server.world, props);
    const spawn = { x: 0, y: 0.1, z: 20 };
    server.join(1, spawn);
    const cw = new HaWorld({ direct: true });
    haLoadArena(cw, false);
    cw.addPlayer(1, spawn);
    return { server, pred: new HaPredictor(cw, 1), cw };
  };
  const script = (n: number): HaInput => ({ seq: n, mx: n % 120 < 40 ? 1 : 0, mz: 1, yaw: Math.sin(n / 60), jump: n % 80 === 0 });

  it('com rede perfeita, a previsão e o servidor não divergem', () => {
    const { server, pred } = setup();
    let worst = 0;
    for (let n = 1; n <= 300; n++) {
      const i = script(n);
      pred.predict(i);
      server.pushInput(1, i);
      server.tick();
      const f = server.frame();
      worst = Math.max(worst, pred.reconcile(f.snap.players[0]!, f.acks[1]!));
    }
    expect(worst).toBeLessThan(0.02);
  });

  it('com 6 ticks de atraso (100 ms) a previsão corrige e termina no mesmo lugar do servidor', () => {
    const { server, pred, cw } = setup();
    const LAG = 6;
    const wire: Array<{ at: number; i: HaInput }> = [];
    let worst = 0;
    for (let n = 1; n <= 400; n++) {
      const i = script(n);
      pred.predict(i);
      wire.push({ at: n + LAG, i });
      while (wire.length && wire[0]!.at <= n) server.pushInput(1, wire.shift()!.i);
      server.tick();
      if (n > LAG * 2) {
        const f = server.frame();
        worst = Math.max(worst, pred.reconcile(f.snap.players[0]!, f.acks[1]!));
      }
    }
    // Depois de refazer as pendentes, o aparelho tem de estar perto de onde o servidor estará logo mais.
    const mine = cw.playerState(1)!;
    const theirs = server.world.playerState(1)!;
    expect(Math.hypot(mine.x - theirs.x, mine.z - theirs.z)).toBeLessThan(HA_BODY.run * (LAG + 2) * HA_DT);
    expect(worst).toBeLessThan(0.3);
  });

  it('rede com atraso irregular (entradas chegam em rajada) não faz o herói andar um passo a mais', () => {
    // sem coisas dinâmicas: aqui se isola o efeito do atraso (as coisas têm o teste delas, logo abaixo)
    const { server, pred } = setup(false);
    // chegadas: a cada 7 ticks uma rajada com as 7 entradas, no meio os ticks do servidor ficam sem entrada
    const wire: HaInput[] = [];
    let worst = 0;
    for (let n = 1; n <= 420; n++) {
      const i: HaInput = { seq: n, mx: 0, mz: 1, yaw: 0.3, jump: false };
      pred.predict(i);
      wire.push(i);
      if (n % 7 === 0) while (wire.length) server.pushInput(1, wire.shift()!);
      server.tick();
      // confere a cada tick (como o navegador, a cada quadro); a largada (o servidor ainda sem entradas) fica de fora
      const f = server.frame();
      const e = pred.reconcile(f.snap.players[0]!, f.acks[1]!);
      if (n > 40) worst = Math.max(worst, e);
    }
    // antes da correção cada rajada deixava ~12 cm de erro por tick repetido; agora só a diferença entre repetir e o real
    expect(worst).toBeLessThan(0.03);
  });

  it('depois de uma pausa de rede, a rajada atrasada é recuperada sem teletransporte', () => {
    const { server, pred } = setup(false);
    const wire: HaInput[] = [];
    let worst = 0;
    for (let n = 1; n <= 300; n++) {
      const i: HaInput = { seq: n, mx: 0, mz: 1, yaw: 0.2, jump: false };
      pred.predict(i);
      wire.push(i);
      // pausa: de 100 a 114 nada chega (15 ticks = 250 ms); no 115 chega tudo de uma vez
      if (n < 100 || n >= 115) while (wire.length) server.pushInput(1, wire.shift()!);
      server.tick();
      const f = server.frame();
      const e = pred.reconcile(f.snap.players[0]!, f.acks[1]!);
      if (n > 150) worst = Math.max(worst, e);
    }
    // 250 ms parado vira entradas pendentes, não perdidas: o servidor alcança o aparelho
    expect(worst).toBeLessThan(0.05);
    // a fila que sobra é atraso (alguns ticks a mais), não movimento perdido: o erro acima é o que importa
    expect(pred.pendingCount).toBeLessThan(10);
  });

  it('mandar entradas demais não dá velocidade: o crédito só devolve tempo que o servidor realmente parou', () => {
    const { server } = setup(false);
    for (let n = 1; n <= 600; n++) server.pushInput(1, { seq: n, mx: 0, mz: 1, yaw: 0, jump: false });
    const z0 = server.world.playerState(1)!.z;
    for (let k = 0; k < 120; k++) {
      server.tick();
      // enquanto a fila repõe, o atacante continua a mandar mais
      for (let n = 0; n < 5; n++) server.pushInput(1, { seq: 1000 + k * 5 + n, mx: 0, mz: 1, yaw: 0, jump: false });
    }
    // 120 ticks = 2 s: no máximo 2 s de corrida (14,4 m) mais a aceleração, nunca o dobro
    expect(z0 - server.world.playerState(1)!.z).toBeLessThan(HA_BODY.run * 2 + 0.5);
  });

  it('entrada repetida ou antiga é recusada; fila tem limite', () => {
    const { server } = setup();
    expect(server.pushInput(1, inp({ seq: 10 }))).toBe(true);
    expect(server.pushInput(1, inp({ seq: 10 }))).toBe(false);
    expect(server.pushInput(1, inp({ seq: 9 }))).toBe(false);
    expect(server.pushInput(1, inp({ seq: 1.5 }))).toBe(false);
    for (let n = 11; n < 60; n++) server.pushInput(1, inp({ seq: n }));
    server.tick();
    // Mesmo com 50 entradas enviadas de uma vez, só uma é consumida por tick: não dá para correr mais rápido.
    expect(server.frame().acks[1]).toBeLessThanOrEqual(60);
  });

  it('quem manda 50 entradas de uma vez não anda mais que 1 tick por tick', () => {
    const { server } = setup();
    for (let n = 1; n <= 50; n++) server.pushInput(1, { seq: n, mx: 0, mz: 1, yaw: 0, jump: false });
    const z0 = server.world.playerState(1)!.z;
    server.tick();
    expect(z0 - server.world.playerState(1)!.z).toBeLessThan(HA_BODY.run * HA_DT * 1.1);
  });
});

describe('custo de CPU (referência para o spec)', () => {
  it('8 heróis e 5 coisas a 60 Hz cabem folgados no tick de 16 ms', () => {
    const server = new HaNetSim(new HaWorld());
    haLoadArena(server.world, true);
    for (let id = 1; id <= 8; id++) server.join(id, { x: id * 2 - 8, y: 0.1, z: 20 });
    for (let n = 1; n <= 60; n++) {
      for (let id = 1; id <= 8; id++) server.pushInput(id, { seq: n, mx: Math.sin(n / 10 + id), mz: 1, yaw: id, jump: n % 50 === id });
      server.tick();
    }
    const t0 = performance.now();
    const N = 300;
    for (let n = 61; n < 61 + N; n++) {
      for (let id = 1; id <= 8; id++) server.pushInput(id, { seq: n, mx: Math.sin(n / 10 + id), mz: 1, yaw: id, jump: n % 50 === id });
      server.tick();
    }
    const ms = (performance.now() - t0) / N;
    console.log(`heroarena: ${ms.toFixed(3)} ms por tick (8 herois, 5 coisas)`);
    expect(ms).toBeLessThan(8);
  });
});

describe('combate (fase 2)', () => {
  /** Dois heróis no chão: o 1 em (0,0) olhando para -Z e o 2 a `gap` metros à frente. */
  function duel(gap = 1.2) {
    const server = new HaNetSim(new HaWorld());
    server.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 50, y: 0.5, z: 50 });
    server.join(1, { x: 0, y: 0.05, z: 0 }, 0);
    server.join(2, { x: 0, y: 0.05, z: -gap }, Math.PI);
    for (let i = 0; i < 30; i++) server.tick();
    return server;
  }
  const state = (s: HaNetSim, id: number) => s.frame().combat[id]!;
  const punch = (s: HaNetSim, id = 1) => {
    s.pushInput(id, inp({ atk: true }));
    for (let i = 0; i < HA_COMBAT.punchWindup + 3; i++) s.tick();
  };

  it('soco no alcance tira vida, empurra e anima quem levou', () => {
    const s = duel();
    const z0 = s.world.playerState(2)!.z;
    punch(s);
    expect(state(s, 2).hp).toBe(HA_COMBAT.maxHp - HA_COMBAT.punchDamage);
    expect(state(s, 2).act).toBe(HA_ACT.hurt);
    expect(state(s, 1).hp).toBe(HA_COMBAT.maxHp);
    expect(s.world.playerState(2)!.z).toBeLessThan(z0 - 0.1);
  });

  it('soco longe ou para trás não acerta', () => {
    const far = duel(4);
    punch(far);
    expect(state(far, 2).hp).toBe(HA_COMBAT.maxHp);
    const back = duel();
    back.pushInput(1, inp({ atk: true, yaw: Math.PI }));
    for (let i = 0; i < HA_COMBAT.punchWindup + 3; i++) back.tick();
    expect(state(back, 2).hp).toBe(HA_COMBAT.maxHp);
  });

  it('parede no meio segura o soco', () => {
    const s = new HaNetSim(new HaWorld());
    s.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 50, y: 0.5, z: 50 });
    s.world.addStaticBox({ x: 0, y: 1.5, z: -0.7 }, { x: 3, y: 1.5, z: 0.05 });
    s.join(1, { x: 0, y: 0.05, z: 0 }, 0);
    s.join(2, { x: 0, y: 0.05, z: -1.4 }, Math.PI);
    for (let i = 0; i < 30; i++) s.tick();
    punch(s);
    expect(state(s, 2).hp).toBe(HA_COMBAT.maxHp);
  });

  it('apertar de novo antes do fim do cooldown não soca duas vezes', () => {
    const s = duel();
    s.pushInput(1, inp({ atk: true }));
    s.pushInput(1, inp({ atk: true }));
    s.pushInput(1, inp({ atk: true }));
    for (let i = 0; i < HA_COMBAT.punchCooldown - 2; i++) s.tick();
    expect(state(s, 2).hp).toBe(HA_COMBAT.maxHp - HA_COMBAT.punchDamage);
  });

  it('segurar o botão com a rede atrasada (entrada repetida) não repete o soco', () => {
    const s = duel();
    s.pushInput(1, inp({ atk: true }));
    for (let i = 0; i < HA_COMBAT.punchCooldown + 5; i++) s.tick(); // sem entrada nova: o servidor repete a última
    expect(state(s, 2).hp).toBe(HA_COMBAT.maxHp - HA_COMBAT.punchDamage);
  });

  it('vida zerada: morre, não anda, soma abate para quem acertou e nasce de novo no ponto de partida', () => {
    const s = duel();
    const hits = Math.ceil(HA_COMBAT.maxHp / HA_COMBAT.punchDamage);
    for (let h = 0; h < hits; h++) {
      // o alvo é empurrado: aproxima de novo antes de cada soco
      s.world.setPlayerState(2, { ...s.world.playerState(2)!, x: 0, y: 0.05, z: -1.2, vx: 0, vy: 0, vz: 0 });
      s.tick();
      punch(s);
      for (let i = 0; i < HA_COMBAT.punchCooldown; i++) s.tick();
    }
    expect(state(s, 2).hp).toBe(0);
    expect(state(s, 2).act).toBe(HA_ACT.dead);
    expect(state(s, 1).kills).toBe(1);
    // morto não anda: manda correr e o corpo fica
    const x0 = s.world.playerState(2)!.x;
    for (let i = 0; i < 20; i++) { s.pushInput(2, inp({ mx: 1 })); s.tick(); }
    expect(Math.abs(s.world.playerState(2)!.x - x0)).toBeLessThan(0.5);
    for (let i = 0; i < HA_COMBAT.respawn; i++) s.tick();
    expect(state(s, 2).hp).toBe(HA_COMBAT.maxHp);
    expect(state(s, 2).act).toBe(HA_ACT.none);
    expect(Math.abs(s.world.playerState(2)!.z - -1.2)).toBeLessThan(0.3);
  });

  it('morto não soca', () => {
    const s = duel();
    const t = s as unknown as { slots: Map<number, { dead: number; hp: number }> };
    t.slots.get(1)!.dead = 100;
    t.slots.get(1)!.hp = 0;
    punch(s);
    expect(state(s, 2).hp).toBe(HA_COMBAT.maxHp);
  });
});

describe('poderes do kit', () => {
  /** Dois heróis no chão: o 1 (kit `kit`) em (0,0) olhando para -Z e o 2 a `gap` metros à frente, de frente para ele. */
  function arena(kit: number, gap = 6) {
    const server = new HaNetSim(new HaWorld());
    server.world.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 60, y: 0.5, z: 60 });
    server.join(1, { x: 0, y: 0.05, z: 0 }, 0, kit);
    server.join(2, { x: 0, y: 0.05, z: -gap }, Math.PI, 2);
    for (let i = 0; i < 30; i++) server.tick();
    return server;
  }
  const view = (s: HaNetSim, id: number) => s.frame().combat[id]!;
  const cast = (s: HaNetSim, q: 1 | 2, id = 1) => {
    s.pushInput(id, inp({ ab: q }));
    const def = HA_KITS[(s as unknown as { slots: Map<number, { kit: number }> }).slots.get(id)!.kit]![q - 1]!;
    for (let i = 0; i < def.windup + 2; i++) s.tick();
  };

  it('Rajada (Armadura Q): acerta o primeiro herói na linha, tira vida e empurra', () => {
    const s = arena(0);
    const z0 = s.world.playerState(2)!.z;
    cast(s, 1);
    expect(view(s, 2).hp).toBe(HA_COMBAT.maxHp - HA_KITS[0]![0]!.damage);
    expect(s.world.playerState(2)!.z).toBeLessThan(z0 - 0.1);
    expect(s.frame().events.some((e) => e.kind === HA_FX.beam)).toBe(true);
    expect(view(s, 1).act).toBe(HA_ACT.cast);
  });

  it('Rajada: fora do alcance, de lado ou com parede no meio não acerta', () => {
    const far = arena(0, 30);
    cast(far, 1);
    expect(view(far, 2).hp).toBe(HA_COMBAT.maxHp);
    const side = arena(0);
    side.world.setPlayerState(2, { ...side.world.playerState(2)!, x: 4 });
    cast(side, 1);
    expect(view(side, 2).hp).toBe(HA_COMBAT.maxHp);
    const wall = arena(0);
    wall.world.addStaticBox({ x: 0, y: 1.5, z: -3 }, { x: 3, y: 1.5, z: 0.1 });
    cast(wall, 1);
    expect(view(wall, 2).hp).toBe(HA_COMBAT.maxHp);
  });

  it('recarga: o mesmo poder só sai de novo depois do tempo, e o quadro mostra a recarga', () => {
    const s = arena(0);
    cast(s, 1);
    expect(view(s, 1).cd[0]).toBeGreaterThan(100);
    const hp = view(s, 2).hp;
    s.world.setPlayerState(2, { ...s.world.playerState(2)!, x: 0, z: -6, vx: 0, vz: 0 });
    cast(s, 1);
    expect(view(s, 2).hp).toBe(hp);
  });

  it('Impulso (Armadura E): joga o herói para a frente', () => {
    const s = arena(0, 40);
    const z0 = s.world.playerState(1)!.z;
    cast(s, 2);
    for (let i = 0; i < 20; i++) s.tick();
    expect(s.world.playerState(1)!.z).toBeLessThan(z0 - 3);
  });

  it('Fio (Tecelão Q): puxa o alvo para perto de quem lançou', () => {
    const s = arena(1, 10);
    const gap0 = Math.abs(s.world.playerState(2)!.z - s.world.playerState(1)!.z);
    cast(s, 1);
    for (let i = 0; i < 25; i++) s.tick();
    const gap1 = Math.abs(s.world.playerState(2)!.z - s.world.playerState(1)!.z);
    expect(gap1).toBeLessThan(gap0 - 2);
    expect(view(s, 2).hp).toBe(HA_COMBAT.maxHp - HA_KITS[1]![0]!.damage);
    expect(s.frame().events.some((e) => e.kind === HA_FX.pull)).toBe(true);
  });

  it('Salto (Tecelão E): sobe', () => {
    const s = arena(1);
    cast(s, 2);
    let top = 0;
    for (let i = 0; i < 40; i++) { s.tick(); top = Math.max(top, s.world.playerState(1)!.y); }
    expect(top).toBeGreaterThan(2);
  });

  it('Impacto (Bastião E): acerta quem está perto em volta, não quem está longe', () => {
    const near = arena(2, 2.5);
    cast(near, 2);
    expect(view(near, 2).hp).toBe(HA_COMBAT.maxHp - HA_KITS[2]![1]!.damage);
    const far = arena(2, 7);
    cast(far, 2);
    expect(view(far, 2).hp).toBe(HA_COMBAT.maxHp);
  });

  it('Guarda (Bastião Q): reduz o dano que chega por um tempo e depois acaba', () => {
    const s = arena(2, 1.2);
    cast(s, 1);
    expect(view(s, 1).guard).toBe(true);
    // o 2 soca o 1 (que está na guarda)
    s.pushInput(2, inp({ atk: true, yaw: Math.PI }));
    for (let i = 0; i < HA_COMBAT.punchWindup + 3; i++) s.tick();
    expect(view(s, 1).hp).toBe(HA_COMBAT.maxHp - Math.round(HA_COMBAT.punchDamage * HA_GUARD_TAKES));
    for (let i = 0; i < HA_KITS[2]![0]!.duration; i++) s.tick();
    expect(view(s, 1).guard).toBe(false);
  });

  it('Trovão (Estrondo Q): cai na frente e acerta quem está no ponto, mesmo atrás de uma parede baixa', () => {
    const s = arena(3, 7);
    cast(s, 1);
    expect(view(s, 2).hp).toBe(HA_COMBAT.maxHp - HA_KITS[3]![0]!.damage);
    expect(s.frame().events.some((e) => e.kind === HA_FX.bolt)).toBe(true);
    const miss = arena(3, 14);
    cast(miss, 1);
    expect(view(miss, 2).hp).toBe(HA_COMBAT.maxHp);
  });

  it('morto não lança poder; apertar o poder durante o soco ou outro poder não empilha', () => {
    const s = arena(0);
    const slots = (s as unknown as { slots: Map<number, { dead: number; hp: number }> }).slots;
    slots.get(1)!.dead = 100; slots.get(1)!.hp = 0;
    cast(s, 1);
    expect(view(s, 2).hp).toBe(HA_COMBAT.maxHp);
    const t = arena(0);
    t.pushInput(1, inp({ ab: 1 }));
    t.pushInput(1, inp({ ab: 2 }));
    for (let i = 0; i < 8; i++) t.tick();
    expect(view(t, 1).cd[1]).toBe(0); // o segundo pedido (E) foi ignorado: o Q ainda estava sendo preparado
  });

  it('rede atrasada (entrada repetida) não repete o poder', () => {
    const s = arena(0);
    s.pushInput(1, inp({ ab: 1 }));
    for (let i = 0; i < 60; i++) s.tick();
    expect(view(s, 2).hp).toBe(HA_COMBAT.maxHp - HA_KITS[0]![0]!.damage); // uma vez só
  });
});
