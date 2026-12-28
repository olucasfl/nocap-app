import { HaWorld, type HaInput, type HaPlayerState, type HaSnapshot, type HaVec } from './world';

/** Quantas entradas ficam na fila de um herói. Passar disso é aparelho adiantado ou tentando correr mais rápido. */
export const HA_QUEUE_MAX = 8;
/** Se a entrada atrasar, o servidor repete a última por até este tanto de ticks antes de parar o herói. */
export const HA_HOLD_TICKS = 5;

interface Slot {
  queue: HaInput[];
  last: HaInput | null;
  /** Última entrada de verdade aplicada (vai no ack). */
  ack: number;
  starved: number;
}

export interface HaFrame {
  snap: HaSnapshot;
  /** Última entrada processada de cada herói: o aparelho descarta o que já foi aplicado e refaz o resto. */
  acks: Record<number, number>;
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
    this.slots.set(id, { queue: [], last: null, ack: 0, starved: 0 });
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

  /** Um passo de 1/60 s para todos. */
  tick(): void {
    for (const [id, s] of this.slots) {
      const next = s.queue.shift();
      if (next) {
        s.last = next;
        s.ack = next.seq;
        s.starved = 0;
        this.world.movePlayer(id, next);
      } else if (s.last && s.starved < HA_HOLD_TICKS) {
        s.starved++;
        this.world.movePlayer(id, s.last);
      } else {
        const st = this.world.playerState(id);
        this.world.movePlayer(id, { seq: s.ack, mx: 0, mz: 0, yaw: st?.yaw ?? 0, jump: false });
      }
    }
    this.world.step();
  }

  frame(): HaFrame {
    const acks: Record<number, number> = {};
    for (const [id, s] of this.slots) acks[id] = s.ack;
    return { snap: this.world.snapshot(), acks };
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
