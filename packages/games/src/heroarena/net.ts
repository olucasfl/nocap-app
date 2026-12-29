import { HaNetSim, type HaCombatView, type HaFrame, type HaModeView } from './sim';
import type { HaPlayerState, HaInput, HaWorld } from './world';

export { HaNetSim, HA_QUEUE_MAX, HA_CREDIT_MAX, HA_HOLD_TICKS } from './sim';
export type { HaCombatView, HaFrame, HaModeView } from './sim';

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
  /**
   * Heróis: [vaga, x, y, z, vx, vy, vz, yaw, noChão, vida, animação, abates, guarda, recargaQ, recargaE, recargaShift,
   * ultimate (0 a 100), time (-1 nenhum), herói (0 a 3), vida máxima, escudo, status em bits (ver `HaCombatView.st`)].
   */
  p: number[][];
  /** Coisas: [id, x, y, z, qx, qy, qz, qw]. */
  r: number[][];
  /** Efeitos recentes: [id, tipo, quem, ax, ay, az, bx, by, bz]. O aparelho desenha os que ainda não viu. */
  e: number[][];
  /** Ticks que faltam no modo com tempo (ausente = sem limite). */
  tl?: number;
  /** Fim de partida: vaga de quem venceu (-1 = empate). Ausente enquanto rola. */
  w?: number;
  /** Estado do modo (rodadas, zona, orbs, horda, bonecos). */
  m?: HaModeView;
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
      return [p.id, r3(p.x), r3(p.y), r3(p.z), r3(p.vx), r3(p.vy), r3(p.vz), r3(p.yaw), p.grounded ? 1 : 0, c?.hp ?? 0, c?.act ?? 0, c?.kills ?? 0, c?.guard ? 1 : 0, c?.cd[0] ?? 0, c?.cd[1] ?? 0, c?.cd[2] ?? 0, c?.ult ?? 0, c?.team ?? -1, c?.kit ?? 0, c?.maxHp ?? 100, c?.shield ?? 0, c?.st ?? 0];
    }),
    e: f.events.map((v) => [v.id, v.kind, v.who, r3(v.a.x), r3(v.a.y), r3(v.a.z), r3(v.b.x), r3(v.b.y), r3(v.b.z)]),
    r: f.snap.props.map((q) => [q.id, r3(q.x), r3(q.y), r3(q.z), r3(q.qx), r3(q.qy), r3(q.qz), r3(q.qw)]),
  };
  if (f.left >= 0) msg.tl = f.left;
  if (f.over !== null) msg.w = f.over;
  if (f.mode) msg.m = f.mode;
  return msg;
}
