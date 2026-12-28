import {
  HA_ACT, HA_CAST_ANIM, HA_CHEST_Y, HA_COMBAT, HA_EVENT_TICKS, HA_FX, haKit, haForward, haPunchHits, haRayToPoint,
  type HaAct, type HaEvent, type HaFxKind,
} from './combat';
import { HaBot } from './bot';
import type { HaBotLevel, HaMode } from './modes';
import { HaWorld, type HaInput, type HaPlayerState, type HaSnapshot, type HaVec } from './world';

const HA_DT_S = 1 / 60;
/** Quantas entradas ficam na fila de um herói. Passar disso é aparelho adiantado ou tentando correr mais rápido. */
export const HA_QUEUE_MAX = 24;
/** Tempo parado (ticks sem andar) que o servidor devolve ao herói quando a rajada atrasada chega: sem isto uma pausa de rede vira teletransporte. */
export const HA_CREDIT_MAX = 24;
/** Se a entrada atrasar, o servidor repete a última por até este tanto de ticks antes de parar o herói. */
export const HA_HOLD_TICKS = 5;

interface Slot {
  queue: HaInput[];
  last: HaInput | null;
  /** Última entrada de verdade consumida (o ack soma os passos repetidos que a antecederam: ver `owed`). */
  ack: number;
  starved: number;
  /**
   * Passos em que o servidor repetiu a última entrada porque a próxima atrasou. Cada um já andou o lugar de uma
   * entrada que ainda vai chegar: quando ela chegar é só confirmada (ack), sem andar de novo. Sem isto o herói andava
   * um passo a mais a cada atraso de rede (~12 cm a 7 m/s) e a previsão do aparelho errava.
   */
  owed: number;
  /**
   * Ticks em que o herói ficou parado por falta de entrada (depois do limite de repetição). Cada um permite consumir
   * UMA entrada a mais num tick quando a rajada chega. A conta fecha: em média nunca anda mais de uma entrada por
   * tick, então mandar entradas demais não dá velocidade.
   */
  credit: number;
  // ---- combate (fase 2) ----
  spawn: HaVec;
  spawnYaw: number;
  hp: number;
  kills: number;
  /** Ticks até poder socar de novo. */
  cd: number;
  /** Ticks até o soco pedido acertar (0 = nenhum soco a caminho). */
  hitIn: number;
  /** Animação atual e quantos ticks faltam para ela acabar. */
  act: HaAct;
  actLeft: number;
  /** Ticks até nascer de novo (só morto). */
  dead: number;
  // ---- poderes (fase 2b) ----
  kit: number;
  /** Vida máxima e multiplicador de dano da classe. */
  maxHp: number;
  power: number;
  /** Recarga restante de cada poder (Q, E, Shift) e qual está sendo preparado (-1 nenhum) com os ticks que faltam. */
  cdA: [number, number, number];
  castSlot: number;
  castIn: number;
  /** Ticks de guarda que faltam (dano reduzido) e quanto do dano passa. */
  guard: number;
  guardTakes: number;
}

/** Estado de combate que vai no quadro. */
export interface HaCombatView { hp: number; act: HaAct; kills: number; guard: boolean; cd: [number, number, number] }

export interface HaFrame {
  /** Fim de partida: vaga de quem venceu (-1 = empate); `null` enquanto rola. */
  over: number | null;
  /** Ticks que faltam no modo com tempo (-1 = sem limite). */
  left: number;
  snap: HaSnapshot;
  /** Última entrada processada de cada herói: o aparelho descarta o que já foi aplicado e refaz o resto. */
  acks: Record<number, number>;
  combat: Record<number, HaCombatView>;
  /** Efeitos recentes (raios, anéis...): o aparelho desenha os que ainda não viu pelo número. */
  events: HaEvent[];
}

/**
 * Lado do servidor (spec 093): dono do mundo, uma entrada por herói por tick, ritmo fixo de 60 Hz.
 * Quem manda é o servidor; o aparelho só prevê o próprio herói e se corrige por `acks`.
 */
export class HaNetSim {
  private readonly slots = new Map<number, Slot>();
  private readonly events: HaEvent[] = [];
  private evId = 0;

  /** Bots: quem pensa e o número da próxima entrada. */
  private readonly bots = new Map<number, { brain: HaBot; seq: number }>();
  private rules: { killLimit: number; endTick: number } | null = null;
  private over: number | null = null;

  constructor(readonly world: HaWorld) {}

  /** Liga as regras do modo a partir de agora (abates para vencer e/ou tempo). Sem chamar, a partida não termina. */
  setMode(mode: HaMode): void {
    this.over = null;
    this.rules = mode.killLimit > 0 || mode.seconds > 0
      ? { killLimit: mode.killLimit, endTick: mode.seconds > 0 ? this.world.tick + Math.round(mode.seconds / HA_DT_S) : 0 }
      : null;
  }

  /** Quem venceu (vaga; -1 = empate) ou `null` se ainda rola. */
  get winner(): number | null {
    return this.over;
  }

  /** Entra um herói controlado pela IA: joga como qualquer outro, só que as entradas saem do cérebro. */
  addBot(id: number, feet: HaVec, yaw: number, kit: number, level: HaBotLevel): void {
    this.join(id, feet, yaw, kit);
    this.bots.set(id, { brain: new HaBot(level, id * 7919 + kit * 104729 + level), seq: 0 });
  }

  /** Um passo do cérebro de cada bot: sempre entra uma entrada (morto ou depois do fim, uma neutra). */
  private feedBots(): void {
    for (const [id, b] of this.bots) {
      const s = this.slots.get(id);
      const me = this.world.playerState(id);
      if (!s || !me) continue;
      if (s.dead > 0 || this.over !== null) {
        this.pushInput(id, { seq: ++b.seq, mx: 0, mz: 0, yaw: me.yaw, jump: false });
        continue;
      }
      const foes = this.others(id).map((o) => ({ id: o.tid, st: o.st }));
      const inp = b.brain.think({ me, kit: s.kit, hp: s.hp, maxHp: s.maxHp, cd: [s.cdA[0], s.cdA[1], s.cdA[2]], foes });
      this.pushInput(id, { seq: ++b.seq, ...inp });
    }
  }

  /** Confere se o modo acabou: abates no limite ou tempo esgotado. */
  private checkOver(): void {
    const r = this.rules;
    if (!r || this.over !== null) return;
    let top = -1, topKills = -1, tie = false;
    for (const [id, s] of this.slots) {
      if (s.kills > topKills) { top = id; topKills = s.kills; tie = false; }
      else if (s.kills === topKills) tie = true;
    }
    if (r.killLimit > 0 && topKills >= r.killLimit && !tie) this.over = top;
    else if (r.endTick > 0 && this.world.tick >= r.endTick) this.over = tie ? -1 : top;
  }

  /** `kit` (0 a 3) escolhe a classe e os poderes: ver `HA_KITS`. */
  join(id: number, feet: HaVec, yaw = 0, kit = id % 4): void {
    const k = haKit(kit);
    this.world.addPlayer(id, feet, yaw);
    this.world.setSpeed(id, k.speed);
    this.slots.set(id, {
      queue: [], last: null, ack: 0, starved: 0, owed: 0, credit: 0,
      spawn: { ...feet }, spawnYaw: yaw, hp: k.hp, kills: 0, cd: 0, hitIn: 0, act: HA_ACT.none, actLeft: 0, dead: 0,
      kit, maxHp: k.hp, power: k.power, cdA: [0, 0, 0], castSlot: -1, castIn: 0, guard: 0, guardTakes: 1,
    });
  }

  leave(id: number): void {
    this.bots.delete(id);
    this.world.removePlayer(id);
    this.slots.delete(id);
  }

  /** Aceita a entrada se for nova e o número crescer. Devolve se entrou na fila. */
  pushInput(id: number, input: HaInput): boolean {
    const s = this.slots.get(id);
    if (!s) return false;
    const top = s.queue.length ? s.queue[s.queue.length - 1]!.seq : s.ack;
    if (!Number.isInteger(input.seq) || input.seq <= top) return false;
    s.queue.push(input);
    if (s.queue.length > HA_QUEUE_MAX) s.queue.shift();
    return true;
  }

  /** Consome uma entrada de verdade de `id`: confirma o ack e anda (ou só confirma, se um passo repetido já andou por ela). */
  private consume(id: number, s: Slot, input: HaInput): void {
    s.last = input;
    s.ack = input.seq;
    s.starved = 0;
    // Morto não anda nem soca (a gravidade continua): a mesma entrada neutra em todo mundo, previsão ou não.
    const alive = s.dead === 0 && this.over === null;
    if (alive && input.atk && s.cd === 0 && s.castIn === 0) this.startPunch(s);
    if (alive && input.ab && s.castIn === 0 && s.hitIn === 0) this.startCast(s, input.ab - 1);
    if (s.owed > 0) { s.owed--; return; } // já andou no lugar desta (repetição), só confirma
    this.world.movePlayer(id, alive ? input : { ...input, mx: 0, mz: 0, jump: false });
  }

  private startPunch(s: Slot): void {
    s.cd = HA_COMBAT.punchCooldown;
    s.hitIn = HA_COMBAT.punchWindup;
    s.act = HA_ACT.punch;
    s.actLeft = HA_COMBAT.punchAnim;
  }

  /** Soco chegou ao ponto de acertar: o primeiro herói vivo na esfera (e sem parede no meio) leva o dano. */
  private resolvePunch(id: number, s: Slot): void {
    const att = this.world.playerState(id);
    if (!att || s.dead > 0) return;
    const f = haForward(att.yaw);
    for (const [tid, t] of this.slots) {
      if (tid === id || t.dead > 0) continue;
      const tgt = this.world.playerState(tid);
      if (!tgt || !haPunchHits(att, tgt)) continue;
      // linha de visão do peito do atacante ao do alvo: parede ou carro no meio segura o soco
      const from = { x: att.x, y: att.y + HA_CHEST_Y, z: att.z };
      const dx = tgt.x - from.x, dy = tgt.y + HA_CHEST_Y - from.y, dz = tgt.z - from.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 0.01) {
        const toi = this.world.rayCast(from, { x: dx / dist, y: dy / dist, z: dz / dist }, dist, id);
        if (toi !== null && toi < dist - 0.5) continue;
      }
      this.hurt(id, s, tid, t, HA_COMBAT.punchDamage, { x: f.x * HA_COMBAT.punchKnock, y: HA_COMBAT.punchKnockUp, z: f.z * HA_COMBAT.punchKnock });
      return;
    }
  }

  /** Dano e empurrão em `tid`: a guarda reduz o dano, zerar a vida mata e soma abate para quem acertou. */
  private hurt(_id: number, att: Slot, tid: number, t: Slot, dmg: number, push: HaVec): void {
    if (t.dead > 0) return;
    this.world.knock(tid, push);
    // a classe de quem bate multiplica o dano; a guarda de quem apanha deixa passar só uma parte
    const dealt = Math.round(dmg * att.power * (t.guard > 0 ? t.guardTakes : 1));
    t.hp = Math.max(0, t.hp - dealt);
    if (t.hp === 0) {
      t.dead = HA_COMBAT.respawn;
      t.act = HA_ACT.dead;
      t.actLeft = 0;
      t.hitIn = 0;
      t.castIn = 0;
      t.guard = 0;
      att.kills++;
    } else if (dealt > 0) {
      t.act = HA_ACT.hurt;
      t.actLeft = HA_COMBAT.hurtAnim;
    }
  }

  private emit(kind: HaFxKind, who: number, a: HaVec, b: HaVec): void {
    this.events.push({ id: ++this.evId, kind, who, tick: this.world.tick, a: { ...a }, b: { ...b } });
  }

  private startCast(s: Slot, idx: number): void {
    const def = haKit(s.kit).abilities[idx];
    if (!def || s.cdA[idx]! > 0) return;
    s.cdA[idx as 0 | 1 | 2] = def.cd;
    s.castSlot = idx;
    s.castIn = def.windup;
    s.act = idx === 1 ? HA_ACT.castDef : idx === 2 ? HA_ACT.castMove : HA_ACT.cast;
    s.actLeft = HA_CAST_ANIM;
  }

  /** Outros heróis vivos com seu estado, para os poderes escolherem alvo. */
  private others(id: number) {
    const out: Array<{ tid: number; t: Slot; st: HaPlayerState }> = [];
    for (const [tid, t] of this.slots) {
      if (tid === id || t.dead > 0) continue;
      const st = this.world.playerState(tid);
      if (st) out.push({ tid, t, st });
    }
    return out;
  }

  /** O poder pedido chegou ao fim da preparação: acontece agora. */
  private resolveCast(id: number, s: Slot): void {
    const att = this.world.playerState(id);
    const def = haKit(s.kit).abilities[s.castSlot];
    if (!att || !def || s.dead > 0) return;
    const f = haForward(att.yaw);
    const chest = { x: att.x, y: att.y + HA_CHEST_Y, z: att.z };
    const dir = { x: f.x, y: 0, z: f.z };
    const feet = { x: att.x, y: att.y, z: att.z };

    // qualquer poder com duração põe o herói em guarda (Guarda, Esquiva, Tempestade...)
    if (def.duration > 0) { s.guard = def.duration; s.guardTakes = def.takes; }

    if (def.kind === 'blast' || def.kind === 'pull') {
      // raio reto à frente: o primeiro herói dentro da largura, e sem parede no meio
      let best: { tid: number; t: Slot; st: HaPlayerState; along: number } | null = null;
      for (const o of this.others(id)) {
        const r = haRayToPoint(chest, dir, def.range, { x: o.st.x, y: o.st.y + HA_CHEST_Y, z: o.st.z });
        if (r.side > def.radius || (best && r.along >= best.along) || r.along < 0.3) continue;
        best = { ...o, along: r.along };
      }
      // o raio também bate no corpo do alvo: só conta como parede se parar antes dele (folga do raio do corpo)
      const wall = this.world.rayCast(chest, dir, def.range, id);
      const clear = best !== null && (wall === null || wall > best.along - 0.6);
      let end = wall ?? def.range;
      if (best && clear) {
        end = best.along;
        const to = def.kind === 'pull' ? { x: -f.x * def.knock, y: def.knockUp, z: -f.z * def.knock } : { x: f.x * def.knock, y: def.knockUp, z: f.z * def.knock };
        this.hurt(id, s, best.tid, best.t, def.damage, to);
      }
      this.emit(def.kind === 'pull' ? HA_FX.pull : HA_FX.beam, id, chest, { x: chest.x + dir.x * end, y: chest.y, z: chest.z + dir.z * end });
    } else if (def.kind === 'dash' || def.kind === 'leap') {
      this.world.knock(id, { x: f.x * def.knock, y: def.knockUp, z: f.z * def.knock });
      this.emit(HA_FX.ring, id, feet, feet);
    } else if (def.kind === 'guard') {
      this.emit(HA_FX.aura, id, feet, feet);
    } else if (def.kind === 'evade') {
      // pulo para trás enquanto fica intocável
      this.world.knock(id, { x: -f.x * def.knock, y: def.knockUp, z: -f.z * def.knock });
      this.emit(HA_FX.ring, id, feet, feet);
    } else if (def.kind === 'charge') {
      // arrancada e golpe no primeiro herói logo à frente
      this.world.knock(id, { x: f.x * def.knock, y: def.knockUp * 0.5, z: f.z * def.knock });
      let best: { tid: number; t: Slot; along: number } | null = null;
      for (const o of this.others(id)) {
        const r = haRayToPoint(chest, dir, def.range, { x: o.st.x, y: o.st.y + HA_CHEST_Y, z: o.st.z });
        if (r.side > def.radius + 0.35 || r.along < 0.1 || (best && r.along >= best.along)) continue;
        best = { tid: o.tid, t: o.t, along: r.along };
      }
      const wall = this.world.rayCast(chest, dir, def.range, id);
      if (best && (wall === null || wall > best.along - 0.6)) this.hurt(id, s, best.tid, best.t, def.damage, { x: f.x * def.knock, y: def.knockUp, z: f.z * def.knock });
      this.emit(HA_FX.ring, id, feet, feet);
    } else if (def.kind === 'slam' || def.kind === 'thunder') {
      const c = def.kind === 'thunder' ? { x: att.x + f.x * def.range, y: att.y, z: att.z + f.z * def.range } : feet;
      for (const o of this.others(id)) {
        const dx = o.st.x - c.x, dz = o.st.z - c.z;
        const d = Math.hypot(dx, dz);
        if (d > def.radius + 0.35 || Math.abs(o.st.y - c.y) > 2.2) continue;
        const nx = d > 0.01 ? dx / d : f.x, nz = d > 0.01 ? dz / d : f.z;
        this.hurt(id, s, o.tid, o.t, def.damage, { x: nx * def.knock, y: def.knockUp, z: nz * def.knock });
      }
      if (def.kind === 'thunder') this.emit(HA_FX.bolt, id, { x: c.x, y: c.y + 14, z: c.z }, c);
      else this.emit(HA_FX.ring, id, c, { x: def.radius, y: 0, z: 0 });
    }
  }

  private combatTick(id: number, s: Slot): void {
    if (s.cd > 0) s.cd--;
    if (s.cdA[0] > 0) s.cdA[0]--;
    if (s.cdA[1] > 0) s.cdA[1]--;
    if (s.cdA[2] > 0) s.cdA[2]--;
    if (s.guard > 0) s.guard--;
    if (s.hitIn > 0 && --s.hitIn === 0) this.resolvePunch(id, s);
    if (s.castIn > 0 && --s.castIn === 0) this.resolveCast(id, s);
    if (s.dead > 0) {
      if (--s.dead === 0) {
        this.world.setPlayerState(id, { x: s.spawn.x, y: s.spawn.y, z: s.spawn.z, vx: 0, vy: 0, vz: 0, yaw: s.spawnYaw, grounded: false });
        s.hp = s.maxHp;
        s.act = HA_ACT.none;
        s.cdA = [0, 0, 0];
      }
    } else if (s.actLeft > 0 && --s.actLeft === 0) s.act = HA_ACT.none;
  }

  /** Um passo de 1/60 s para todos. */
  tick(): void {
    this.feedBots();
    for (const [id, s] of this.slots) {
      const next = s.queue.shift();
      if (next) {
        this.consume(id, s, next);
        // recupera o tempo parado: uma entrada a mais por tick enquanto houver fila e crédito
        if (s.credit > 0 && s.queue.length > 0) {
          s.credit--;
          this.consume(id, s, s.queue.shift()!);
        }
      } else if (s.last && s.starved < HA_HOLD_TICKS) {
        s.starved++;
        s.owed++;
        // repetir a última entrada nunca repete o soco
        this.world.movePlayer(id, s.dead > 0 ? { ...s.last, mx: 0, mz: 0, jump: false, atk: false, ab: 0 } : { ...s.last, atk: false, ab: 0 });
      } else {
        const st = this.world.playerState(id);
        s.credit = Math.min(s.credit + 1, HA_CREDIT_MAX);
        this.world.movePlayer(id, { seq: s.ack, mx: 0, mz: 0, yaw: st?.yaw ?? 0, jump: false });
      }
    }
    for (const [id, s] of this.slots) this.combatTick(id, s);
    this.checkOver();
    // efeitos velhos saem da lista (o aparelho já viu ou perdeu o momento)
    while (this.events.length && this.world.tick - this.events[0]!.tick > HA_EVENT_TICKS) this.events.shift();
    this.world.step();
  }

  frame(): HaFrame {
    const acks: Record<number, number> = {};
    // O passo repetido já andou no lugar da próxima entrada: o ack conta esse passo, senão o aparelho refaz uma
    // entrada que o servidor já andou e o herói parece pular ~12 cm para trás e para a frente.
    for (const [id, s] of this.slots) acks[id] = s.ack + s.owed;
    const combat: Record<number, HaCombatView> = {};
    for (const [id, s] of this.slots) combat[id] = { hp: s.hp, act: s.act, kills: s.kills, guard: s.guard > 0, cd: [s.cdA[0], s.cdA[1], s.cdA[2]] };
    const left = this.rules && this.rules.endTick > 0 ? Math.max(0, this.rules.endTick - this.world.tick) : -1;
    return { over: this.over, left, snap: this.world.snapshot(), acks, combat, events: [...this.events] };
  }
}

/**
 * Lado do aparelho: roda o MESMO `movePlayer` no mundo de previsão (só o cenário fixo), guarda o que o servidor ainda
 * não confirmou e, ao receber um quadro, volta ao estado do servidor e refaz as entradas pendentes.
 */
export class HaPredictor {
  private pending: HaInput[] = [];

  constructor(private readonly world: HaWorld, private readonly meId: number) {}

  /** Aplica a entrada já neste tick (sem esperar a rede) e guarda para a conferência. */
  predict(input: HaInput): HaPlayerState {
    this.world.movePlayer(this.meId, input);
    this.pending.push(input);
    return this.world.playerState(this.meId)!;
  }

  /**
   * Confere com o servidor. Devolve o tamanho do erro (m) antes de corrigir: perto de 0 é previsão certa; o desenho
   * suaviza erros pequenos e só salta nos grandes.
   */
  reconcile(server: HaPlayerState, ack: number): number {
    this.pending = this.pending.filter((i) => i.seq > ack);
    const before = this.world.playerState(this.meId)!;
    this.world.setPlayerState(this.meId, server);
    for (const i of this.pending) this.world.movePlayer(this.meId, i);
    const after = this.world.playerState(this.meId)!;
    return Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z);
  }

  get pendingCount(): number {
    return this.pending.length;
  }
}


/** Quadro que cada aparelho recebe (~30 vezes por segundo). Números arredondados em milímetros. */
export interface HaFrameMsg {
  /** Tick do servidor. */
  t: number;
  /** Última entrada do próprio aparelho já aplicada. */
  ack: number;
  /** Heróis: [vaga, x, y, z, vx, vy, vz, yaw, noChão, vida, animação, abates, guarda, recargaQ, recargaE, recargaShift]. */
  p: number[][];
  /** Coisas: [id, x, y, z, qx, qy, qz, qw]. */
  r: number[][];
  /** Efeitos recentes: [id, tipo, quem, ax, ay, az, bx, by, bz]. O aparelho desenha os que ainda não viu. */
  e: number[][];
  /** Ticks que faltam no modo com tempo (ausente = sem limite). */
  tl?: number;
  /** Fim de partida: vaga de quem venceu (-1 = empate). Ausente enquanto rola. */
  w?: number;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Monta o quadro de `slot` (o servidor e o treino offline usam a mesma função, então a tela não distingue). */
export function haFrameMsg(net: HaNetSim, slot: number | undefined): HaFrameMsg {
  const f = net.frame();
  const msg: HaFrameMsg = {
    t: f.snap.tick,
    ack: slot === undefined ? 0 : (f.acks[slot] ?? 0),
    p: f.snap.players.map((p) => {
      const c = f.combat[p.id];
      return [p.id, r3(p.x), r3(p.y), r3(p.z), r3(p.vx), r3(p.vy), r3(p.vz), r3(p.yaw), p.grounded ? 1 : 0, c?.hp ?? 0, c?.act ?? 0, c?.kills ?? 0, c?.guard ? 1 : 0, c?.cd[0] ?? 0, c?.cd[1] ?? 0, c?.cd[2] ?? 0];
    }),
    e: f.events.map((v) => [v.id, v.kind, v.who, r3(v.a.x), r3(v.a.y), r3(v.a.z), r3(v.b.x), r3(v.b.y), r3(v.b.z)]),
    r: f.snap.props.map((q) => [q.id, r3(q.x), r3(q.y), r3(q.z), r3(q.qx), r3(q.qy), r3(q.qz), r3(q.qw)]),
  };
  if (f.left >= 0) msg.tl = f.left;
  if (f.over !== null) msg.w = f.over;
  return msg;
}
