import { HA_KITS, type HaAbility } from './combat';
import type { HaBotLevel } from './modes';
import type { HaInput, HaPlayerState } from './world';

/** O que o bot enxerga: ele mesmo, os outros heróis vivos e a recarga dos próprios poderes. */
export interface HaBotView {
  me: HaPlayerState;
  kit: number;
  hp: number;
  maxHp: number;
  cd: [number, number, number];
  foes: Array<{ id: number; st: HaPlayerState }>;
}

/** Por dificuldade: de quantos em quantos ticks decide, quanto vira por tick (rad), erro de mira (rad) e agressividade. */
const LEVEL = [
  { every: 26, turn: 0.035, aim: 0.5, power: 0.25, dodge: 0, speed: 0.65, punch: 0.35 },
  { every: 10, turn: 0.075, aim: 0.18, power: 0.65, dodge: 0.5, speed: 0.88, punch: 0.7 },
  { every: 3, turn: 0.14, aim: 0.04, power: 1, dodge: 1, speed: 1, punch: 1 },
] as const;

const angleTo = (from: HaPlayerState, x: number, z: number) => Math.atan2(-(x - from.x), -(z - from.z));
const wrap = (a: number) => {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** Números do poder para a IA decidir: quanto alcança. */
const reach = (a: HaAbility) => Math.max(a.range, a.radius + 1.2);
const isOffense = (a: HaAbility) => a.kind === 'blast' || a.kind === 'thunder' || a.kind === 'pull' || a.kind === 'slam';
const isGuard = (a: HaAbility) => a.kind === 'guard' || a.kind === 'evade';

/**
 * Cérebro de um bot (spec 093, fase 5). Puro e determinístico: a mesma semente e os mesmos quadros dão as mesmas
 * entradas, então serve no servidor, no treino offline e nos testes. Escolhe o alvo mais perto, encara com erro de
 * mira, aproxima ou mantém distância pelo alcance do próprio herói, circula de lado, soca de perto e usa os poderes.
 */
export class HaBot {
  private rng: number;
  private target = -1;
  private strafe = 1;
  private strafeLeft = 0;
  private plan: { mx: number; mz: number; jump: boolean; atk: boolean; ab: number } = { mx: 0, mz: 0, jump: false, atk: false, ab: 0 };
  private yaw = 0;
  private yawGoal = 0;
  private lastPos = { x: 0, z: 0 };
  private stuck = 0;
  private lastHp = -1;
  private tick = 0;

  constructor(readonly level: HaBotLevel, seed: number) {
    this.rng = (seed * 2654435761) >>> 0 || 1;
  }

  private rand(): number {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }

  /** Entrada para este tick (sem `seq`: quem chama numera). */
  think(v: HaBotView): Omit<HaInput, 'seq'> {
    const L = LEVEL[this.level];
    this.tick++;
    if (this.tick === 1) { this.yaw = v.me.yaw; this.yawGoal = v.me.yaw; }
    const hurt = this.lastHp >= 0 && v.hp < this.lastHp;
    this.lastHp = v.hp;

    // sem pista de que anda: pula e troca o lado
    const moved = Math.hypot(v.me.x - this.lastPos.x, v.me.z - this.lastPos.z);
    this.lastPos = { x: v.me.x, z: v.me.z };
    this.stuck = moved < 0.02 && this.plan.mz !== 0 ? this.stuck + 1 : 0;

    if (this.tick % L.every === 1 || hurt) this.decide(v, hurt);

    // vira em direção ao objetivo com velocidade limitada
    const d = wrap(this.yawGoal - this.yaw);
    this.yaw += Math.max(-L.turn, Math.min(L.turn, d));
    const out = { ...this.plan, yaw: this.yaw };
    // os botões valem um tick só
    this.plan = { ...this.plan, jump: false, atk: false, ab: 0 };
    if (this.stuck > 25) { out.jump = true; this.strafe = -this.strafe; this.stuck = 0; }
    return out;
  }

  private decide(v: HaBotView, hurt: boolean): void {
    const L = LEVEL[this.level];
    const kit = HA_KITS[v.kit]!;
    // alvo: o mais perto (troca se o atual morreu ou ficou muito mais longe)
    let best: { id: number; st: HaPlayerState; d: number } | null = null;
    for (const f of v.foes) {
      const d = Math.hypot(f.st.x - v.me.x, f.st.z - v.me.z);
      if (!best || d < best.d) best = { ...f, d };
    }
    const cur = v.foes.find((f) => f.id === this.target);
    if (cur && best && Math.hypot(cur.st.x - v.me.x, cur.st.z - v.me.z) < best.d + 6) {
      best = { ...cur, d: Math.hypot(cur.st.x - v.me.x, cur.st.z - v.me.z) };
    }
    if (!best) {
      // sem ninguém vivo: anda devagar pelo meio da arena
      this.target = -1;
      const toCenter = angleTo(v.me, 0, 0);
      this.yawGoal = toCenter;
      const far = Math.hypot(v.me.x, v.me.z) > 8;
      this.plan = { mx: 0, mz: far ? 1 : 0, jump: false, atk: false, ab: 0 };
      return;
    }
    this.target = best.id;
    const dist = best.d;
    const aimErr = (this.rand() - 0.5) * 2 * L.aim;
    this.yawGoal = angleTo(v.me, best.st.x, best.st.z) + aimErr;
    const facing = Math.abs(wrap(this.yawGoal - this.yaw)) < 0.4;

    // distância preferida: quem tem poder de longe fica a meio caminho do alcance; os outros colam
    const off0 = kit.abilities[0]!;
    const ranged = off0.kind === 'blast' || off0.kind === 'thunder' || off0.kind === 'pull';
    // com o poder de longe pronto ele mantém distância; sem ele (recarregando) cola e soca, senão só enrola
    const shooting = ranged && (v.cd[0] === 0 || (isOffense(kit.abilities[1]!) && v.cd[1] === 0));
    const want = shooting ? Math.min(9, Math.max(4, off0.range * 0.55)) : 1.4;
    let mz = dist > want + 1 ? 1 : dist < want - 1.5 ? -1 : 0;
    if (!shooting && dist > 1.5) mz = 1;
    // perto de um muro não recua (ficava preso no canto)
    if (mz < 0 && (Math.abs(v.me.x) > 32 || Math.abs(v.me.z) > 32)) mz = 0;
    if (--this.strafeLeft <= 0) {
      this.strafeLeft = 4 + Math.floor(this.rand() * 6);
      this.strafe = this.rand() < 0.5 ? -1 : 1;
    }
    // quem circula de lado é mais difícil de acertar: só nos níveis acima do fácil
    const mx = this.level === 0 ? 0 : dist < 14 ? this.strafe * (0.5 + 0.5 * L.dodge) : 0;
    const jump = this.rand() < 0.04 * (0.3 + L.dodge);

    // soco de perto
    const atk = facing && dist < 1.7 && this.rand() < L.punch;

    // poderes: ofensivo (Q), defesa (E) e movimento (Shift), cada um pela sua função e recarga
    let ab = 0;
    const [q, e, m] = kit.abilities as [HaAbility, HaAbility, HaAbility];
    const lowHp = v.hp < v.maxHp * 0.45;
    if (v.cd[1] === 0 && isGuard(e) && (hurt || lowHp) && dist < 7 && this.rand() < L.dodge) ab = 2;
    else if (v.cd[0] === 0 && isOffense(q) && facing && dist <= reach(q) && dist >= (q.kind === 'slam' ? 0 : 1.5) && this.rand() < L.power) ab = 1;
    else if (v.cd[1] === 0 && isOffense(e) && facing && dist <= reach(e) && this.rand() < L.power * 0.8) ab = 2;
    else if (v.cd[2] === 0) {
      const closing = m.kind === 'dash' || m.kind === 'leap' || m.kind === 'charge';
      if (closing && facing && dist > 6 && dist < (m.kind === 'charge' ? 14 : 24) && this.rand() < 0.3 * L.power) ab = 3;
      else if (m.kind === 'evade' && (hurt || lowHp) && dist < 5 && this.rand() < L.dodge) ab = 3;
    }
    this.plan = { mx: mx * L.speed, mz: mz * L.speed, jump, atk, ab };
  }
}
