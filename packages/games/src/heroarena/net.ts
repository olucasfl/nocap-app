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
    this.slots.set(id, { queue: [], last: null, ack: 0, starved: 0, owed: 0, credit: 0 });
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
    if (s.owed > 0) s.owed--; // já andou no lugar desta (repetição), só confirma
    else this.world.movePlayer(id, input);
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
        this.world.movePlayer(id, s.last);
      } else {
        const st = this.world.playerState(id);
        s.credit = Math.min(s.credit + 1, HA_CREDIT_MAX);
        this.world.movePlayer(id, { seq: s.ack, mx: 0, mz: 0, yaw: st?.yaw ?? 0, jump: false });
      }
    }
    this.world.step();
  }

  frame(): HaFrame {
    const acks: Record<number, number> = {};
    // O passo repetido já andou no lugar da próxima entrada: o ack conta esse passo, senão o aparelho refaz uma
    // entrada que o servidor já andou e o herói parece pular ~12 cm para trás e para a frente.
    for (const [id, s] of this.slots) acks[id] = s.ack + s.owed;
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
