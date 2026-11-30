import { describe, expect, it } from 'vitest';
import { GolfLevel, GOLF_BALL_RADIUS, GOLF_DT, GolfHoleSim, golfServerLevel, type V3 } from './index';
import { GolfPredictWorld } from './predict';

/** Uma fase com chão plano perto da largada; duas bolas na mesma linha. */
const data = golfServerLevel(1);
const start = data.ballStart;
const FAR: V3 = [start[0], start[1] + GOLF_BALL_RADIUS, start[2]];

function net(pos: V3, vel: V3 = [0, 0, 0], st = 0, age = 0) {
  return { pos, vel, st, age };
}

describe('mundo previsto no aparelho (Mini Golf online)', () => {
  it('a minha tacada bate na bola parada no ponto certo: nunca uma entra na outra e a outra reage na hora', () => {
    const w = new GolfPredictWorld(new GolfLevel(data), true);
    const target: V3 = [FAR[0] + 0.6, FAR[1], FAR[2]];
    w.apply(0, net(FAR));
    w.apply(1, net(target));
    expect(w.shoot(0, [1, 0], 0.35)).toBe(true);
    let minGap = Infinity;
    let moved = false;
    for (let i = 0; i < 120 * 2; i++) {
      w.advance(GOLF_DT, i * GOLF_DT);
      minGap = Math.min(minGap, w.minGap());
      if (Math.abs(w.pos(1)![0] - target[0]) > 0.05) moved = true;
    }
    expect(moved).toBe(true);
    // as bolas se encostam, mas a sobreposição fica abaixo de 1 cm (a correção de posição do passo)
    expect(minGap).toBeGreaterThan(-0.01);
  });

  it('o quadro do servidor, que ainda não sabe da batida, não desfaz a batida local', () => {
    const w = new GolfPredictWorld(new GolfLevel(data), true);
    const target: V3 = [FAR[0] + 0.6, FAR[1], FAR[2]];
    w.apply(0, net(FAR));
    w.apply(1, net(target));
    w.shoot(0, [1, 0], 0.4);
    for (let i = 0; i < 40; i++) w.advance(GOLF_DT, i * GOLF_DT);
    const x1 = w.pos(1)![0];
    expect(x1).toBeGreaterThan(target[0] + 0.01);
    // o servidor ainda diz "parada no lugar de antes" (quadro velho): a bola atingida não volta
    w.apply(1, net(target));
    expect(w.pos(1)![0]).toBeGreaterThanOrEqual(x1 - 1e-6);
  });

  it('bola de outra pessoa segue o servidor sem pulos e sem ficar para trás', () => {
    const w = new GolfPredictWorld(new GolfLevel(data), false);
    const server = new GolfHoleSim(data, ['a'], { collide: false, seconds: 60 });
    server.shoot('a', [1, 0], 0.3);
    const p = server.players.get('a')!;
    w.apply(0, net([...p.ball.pos] as V3, [...p.ball.vel] as V3, 1));
    let worst = 0;
    let last = w.pos(0)![0];
    let maxJump = 0;
    // o servidor manda um quadro a cada 4 passos (30 por segundo); o aparelho anda a cada passo, com atraso de 2 passos
    for (let i = 1; i <= 120; i++) {
      server.step();
      w.advance(GOLF_DT, i * GOLF_DT);
      if (i % 4 === 0) w.apply(0, net([...p.ball.pos] as V3, [...p.ball.vel] as V3, p.status === 'roll' ? 1 : 0, 0.0));
      const x = w.pos(0)![0];
      maxJump = Math.max(maxJump, Math.abs(x - last));
      last = x;
      worst = Math.max(worst, Math.abs(x - p.ball.pos[0]));
    }
    expect(worst).toBeLessThan(0.12);
    expect(maxJump).toBeLessThan(0.1);
  });

  it('erro grande (volta ao ponto da tacada) salta para o servidor', () => {
    const w = new GolfPredictWorld(new GolfLevel(data), true);
    w.apply(0, net(FAR));
    w.shoot(0, [1, 0], 0.5);
    for (let i = 0; i < 20; i++) w.advance(GOLF_DT, i * GOLF_DT);
    w.apply(0, net([FAR[0] + 9, FAR[1], FAR[2]], [0, 0, 0], 0));
    // dentro do tempo de confiança a previsão mantém; depois dele o servidor vale
    for (let i = 0; i < 120 * 2; i++) w.advance(GOLF_DT, i * GOLF_DT);
    w.apply(0, net([FAR[0] + 9, FAR[1], FAR[2]], [0, 0, 0], 0));
    expect(w.pos(0)![0]).toBeGreaterThan(FAR[0] + 7);
  });

  it('quem está no buraco fica parado onde o servidor diz', () => {
    const w = new GolfPredictWorld(new GolfLevel(data), true);
    w.apply(0, net(FAR, [0, 0, 0], 2));
    for (let i = 0; i < 60; i++) w.advance(GOLF_DT, i * GOLF_DT);
    expect(w.pos(0)).toEqual(FAR);
    expect(w.shoot(0, [1, 0], 1)).toBe(false);
  });
});

/** Sala inteira: servidor a 120 Hz, quadros a 30 Hz com atraso de rede, tacadas que chegam atrasadas e aparelhos a 60 Hz. */
function room(latencyMs: number, shots: { at: number; slot: number; dir: [number, number]; p: number }[], seconds: number) {
  const ids = ['a', 'b', 'c'];
  const server = new GolfHoleSim(data, ids, { collide: true, seconds: 999 });
  // as três bolas lado a lado, perto, para a batida acontecer
  const base = server.players.get('a')!.ball.pos;
  ids.forEach((id, i) => {
    const b = server.players.get(id)!;
    b.ball.pos = [base[0] + i * 0.5, base[1], base[2]];
    b.start = [...b.ball.pos] as V3;
  });
  const lat = Math.round((latencyMs / 1000) / GOLF_DT);
  const clients = ids.map(() => new GolfPredictWorld(new GolfLevel(data), true));
  type Frame = { due: number; balls: { slot: number; pos: V3; vel: V3; st: number }[] };
  const inbox: Frame[] = [];
  const shotQ: { due: number; slot: number; dir: [number, number]; p: number }[] = [];
  const ST = { aim: 0, roll: 1, holed: 2, failed: 3 } as const;
  let overlap = 0;
  let maxJump = 0;
  let srvJump = 0;
  const srvLast = new Map<string, V3>();
  const last = clients.map(() => new Map<number, V3>());
  const total = Math.round(seconds / GOLF_DT);
  for (let step = 1; step <= total; step++) {
    // tacadas do aparelho: saem na hora no próprio aparelho e chegam ao servidor depois da latência
    for (const s of shots) {
      if (s.at === step) {
        if (clients[s.slot]!.shoot(s.slot, s.dir, s.p)) shotQ.push({ due: step + lat, slot: s.slot, dir: s.dir, p: s.p });
      }
    }
    for (let i = shotQ.length - 1; i >= 0; i--) {
      if (shotQ[i]!.due <= step) {
        const q = shotQ.splice(i, 1)[0]!;
        server.shoot(ids[q.slot]!, q.dir, q.p);
      }
    }
    server.step();
    if (step % 4 === 0) {
      inbox.push({
        due: step + lat,
        balls: ids.map((id, slot) => {
          const p = server.players.get(id)!;
          return { slot, pos: [...p.ball.pos] as V3, vel: [...p.ball.vel] as V3, st: ST[p.status] };
        }),
      });
    }
    while (inbox.length > 0 && inbox[0]!.due <= step) {
      const f = inbox.shift()!;
      clients.forEach((w) => f.balls.forEach((b) => w.apply(b.slot, { pos: b.pos, vel: b.vel, st: b.st, age: latencyMs / 1000 })));
    }
    if (step % 2 === 0) {
      for (const id of ids) {
        const p = server.players.get(id)!.ball.pos;
        const pv = srvLast.get(id);
        if (pv) srvJump = Math.max(srvJump, Math.hypot(p[0] - pv[0], p[2] - pv[2]));
        srvLast.set(id, [...p] as V3);
      }
      clients.forEach((w, ci) => {
        w.advance(2 * GOLF_DT, step * GOLF_DT);
        overlap = Math.min(overlap, w.minGap());
        for (const slot of w.slots()) {
          const p = w.pos(slot)!;
          const prev = last[ci]!.get(slot);
          if (prev) {
            const j = Math.hypot(p[0] - prev[0], p[2] - prev[2]);
            if (j > 0.3 && process.env.GOLF_DEBUG) console.log('jump', step, ci, slot, j.toFixed(2), 'srv', server.events.map((e) => e.type).join(','), server.players.get(ids[slot]!)!.status);
            maxJump = Math.max(maxJump, j);
          }
          if (process.env.GOLF_DEBUG && ci === 0 && slot === 0 && step >= 60 && step <= 82) console.log(step, 'cli', p.map((x) => +x.toFixed(2)).join(','), 'srv', server.players.get(ids[0]!)!.ball.pos.map((x) => +x.toFixed(2)).join(','), 'pred', w.predicting(0), 'st', w.status(0));
          last[ci]!.set(slot, [...p] as V3);
        }
      });
    }
  }
  return { server, clients, ids, overlap, maxJump, srvJump };
}

describe('Mini Golf online: aparelhos acompanham o servidor com atraso de rede', () => {
  for (const latency of [40, 120, 250]) {
    it(`latência ${latency} ms: bolas nunca se atravessam, nada salta e todo mundo termina onde o servidor termina`, () => {
      const shots = [
        { at: 20, slot: 0, dir: [1, 0] as [number, number], p: 0.3 },
        { at: 30, slot: 2, dir: [-1, 0.1] as [number, number], p: 0.25 },
      ];
      const r = room(latency, shots, 12);
      // sobreposição só de poucos mm (a correção de posição de um passo)
      expect(r.overlap).toBeGreaterThan(-0.02);
      // um salto de verdade (volta ao ponto) acontece no máximo uma vez; fora isso o maior passo de um quadro é só a velocidade
      // (o servidor também anda isto por quadro: o aparelho não pode andar bem mais que ele, a não ser numa volta ao ponto)
      expect(r.maxJump).toBeLessThan(r.srvJump * 1.6 + 0.05);
      // depois de parar, cada aparelho mostra cada bola onde o servidor a deixou
      r.ids.forEach((id, slot) => {
        const truth = r.server.players.get(id)!.ball.pos;
        for (const w of r.clients) {
          const p = w.pos(slot)!;
          expect(Math.hypot(p[0] - truth[0], p[2] - truth[2])).toBeLessThan(0.06);
        }
      });
    });
  }
});

describe('Mini Golf online: tacadas aleatórias', () => {
  it('muitas tacadas de várias pessoas, com atraso: sem sobreposição e todos terminam onde o servidor termina', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let run = 0; run < 6; run++) {
      const shots = Array.from({ length: 7 }, (_, i) => ({
        at: 20 + i * 90 + Math.floor(rnd() * 40),
        slot: Math.floor(rnd() * 3),
        dir: [rnd() * 2 - 1, rnd() * 2 - 1] as [number, number],
        p: 0.1 + rnd() * 0.3,
      }));
      const r = room(60 + Math.floor(rnd() * 100), shots, 25);
      expect(r.overlap).toBeGreaterThan(-0.03);
      r.ids.forEach((id, slot) => {
        const p = r.server.players.get(id)!;
        // quem ainda rola no fim não entra na conta; quem parou tem de estar igual nos três aparelhos
        if (p.ball.moving || p.status !== 'aim') return;
        for (const w of r.clients) {
          const q = w.pos(slot)!;
          expect(Math.hypot(q[0] - p.ball.pos[0], q[2] - p.ball.pos[2])).toBeLessThan(0.12);
        }
      });
    }
  });
});
