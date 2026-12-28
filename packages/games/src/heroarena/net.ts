import { HA_ACT, HA_COMBAT, HA_CHEST_Y, haForward, haPunchHits, type HaAct } from './combat';
import { HaWorld, type HaInput, type HaPlayerState, type HaSnapshot, type HaVec } from './world';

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
}

/** Estado de combate que vai no quadro. */
export interface HaCombatView { hp: number; act: HaAct; kills: number }

export interface HaFrame {
  snap: HaSnapshot;
  /** Última entrada processada de cada herói: o aparelho descarta o que já foi aplicado e refaz o resto. */
  acks: Record<number, number>;
  combat: Record<number, HaCombatView>;
}

/**
 * Lado do servidor (spec 093): dono do mundo, uma entrada por herói por tick, ritmo fixo de 60 Hz.
 * Quem manda é o servidor; o aparelho só prevê o próprio herói e se corrige por `acks`.
 */
export class HaNetSim {
  private readonly slots = new Map<number, Slot>();

  constructor(readonly world: HaWorld) {}

  join(id: number, feet: HaVec, yaw = 0): void {
    this.world.addPlayer(id, feet, yaw);
    this.slots.set(id, {
      queue: [], last: null, ack: 0, starved: 0, owed: 0, credit: 0,
      spawn: { ...feet }, spawnYaw: yaw, hp: HA_COMBAT.maxHp, kills: 0, cd: 0, hitIn: 0, act: HA_ACT.none, actLeft: 0, dead: 0,
    });
  }

  leave(id: number): void {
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
    const alive = s.dead === 0;
    if (alive && input.atk && s.cd === 0) this.startPunch(s);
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
      this.world.knock(tid, { x: f.x * HA_COMBAT.punchKnock, y: HA_COMBAT.punchKnockUp, z: f.z * HA_COMBAT.punchKnock });
      t.hp = Math.max(0, t.hp - HA_COMBAT.punchDamage);
      if (t.hp === 0) {
        t.dead = HA_COMBAT.respawn;
        t.act = HA_ACT.dead;
        t.actLeft = 0;
        t.hitIn = 0;
        s.kills++;
      } else {
        t.act = HA_ACT.hurt;
        t.actLeft = HA_COMBAT.hurtAnim;
      }
      return;
    }
  }

  private combatTick(id: number, s: Slot): void {
    if (s.cd > 0) s.cd--;
    if (s.hitIn > 0 && --s.hitIn === 0) this.resolvePunch(id, s);
    if (s.dead > 0) {
      if (--s.dead === 0) {
        this.world.setPlayerState(id, { x: s.spawn.x, y: s.spawn.y, z: s.spawn.z, vx: 0, vy: 0, vz: 0, yaw: s.spawnYaw, grounded: false });
        s.hp = HA_COMBAT.maxHp;
        s.act = HA_ACT.none;
      }
    } else if (s.actLeft > 0 && --s.actLeft === 0) s.act = HA_ACT.none;
  }

  /** Um passo de 1/60 s para todos. */
  tick(): void {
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
        this.world.movePlayer(id, s.dead > 0 ? { ...s.last, mx: 0, mz: 0, jump: false, atk: false } : { ...s.last, atk: false });
      } else {
        const st = this.world.playerState(id);
        s.credit = Math.min(s.credit + 1, HA_CREDIT_MAX);
        this.world.movePlayer(id, { seq: s.ack, mx: 0, mz: 0, yaw: st?.yaw ?? 0, jump: false });
      }
    }
    for (const [id, s] of this.slots) this.combatTick(id, s);
    this.world.step();
  }

  frame(): HaFrame {
    const acks: Record<number, number> = {};
    // O passo repetido já andou no lugar da próxima entrada: o ack conta esse passo, senão o aparelho refaz uma
    // entrada que o servidor já andou e o herói parece pular ~12 cm para trás e para a frente.
    for (const [id, s] of this.slots) acks[id] = s.ack + s.owed;
    const combat: Record<number, HaCombatView> = {};
    for (const [id, s] of this.slots) combat[id] = { hp: s.hp, act: s.act, kills: s.kills };
    return { snap: this.world.snapshot(), acks, combat };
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
