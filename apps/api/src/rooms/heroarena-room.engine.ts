import {
  HA_DT,
  HA_KITS,
  HA_SPAWNS,
  HaNetSim,
  HaWorld,
  haInit,
  haLoadArena,
  type HaInput,
} from '@nocap/games/heroarena';
import { ColorRoomEngine, RoomError, type AnySettings, type EngineOptions, type FinalRow } from './color-room.engine';

const HA_KIT_COUNT = HA_KITS.length;
/** Quantas pessoas cabem (jogam todas: sem bots nesta fase). */
export const HEROARENA_ROOM_MAX = 8;
/** Contagem antes de soltar os heróis (ms). */
export const HEROARENA_COUNTDOWN_MS = 3000;
/** No máximo estes passos por chamada: se a sala atrasou, anda um pouco mais rápido sem travar tudo. */
const MAX_CATCHUP = 6;
const STEP_MS = HA_DT * 1000;
/** Mais que isto de entradas por pacote é lixo (um aparelho manda 1 por tick). */
const MAX_BATCH = 8;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Lê uma entrada que veio da rede: `[seq, mx, mz, yaw, jump, atk, ab]` (`atk` e `ab`, o poder 1 (Q), 2 (E) ou 3 (Shift), são opcionais). Qualquer coisa fora disto é descartada (nunca se
 * confia no aparelho; `HaWorld.movePlayer` ainda limita o tamanho do movimento).
 */
export function haParseInput(raw: unknown): HaInput | null {
  if (!Array.isArray(raw) || raw.length < 5) return null;
  const [seq, mx, mz, yaw, jump, atk, ab] = raw as unknown[];
  if (!num(seq) || !Number.isInteger(seq) || seq < 1 || !num(mx) || !num(mz) || !num(yaw)) return null;
  return { seq, mx, mz, yaw, jump: jump === 1 || jump === true, atk: atk === 1 || atk === true, ab: ab === 1 || ab === 2 || ab === 3 ? ab : 0 };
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
}

/**
 * A sala da Arena de Heróis (spec 093, fases 1 e 2): o servidor roda o `HaNetSim` a 60 Hz (uma entrada por herói por tick) e
 * transmite o quadro cerca de 30 vezes por segundo. Cada aparelho prevê só o próprio herói. Sem ranking, sem bots e
 * sem histórico nesta fase; o líder encerra quando quiser.
 */
export class HeroArenaRoomEngine extends ColorRoomEngine {
  override readonly game = 'heroarena' as const;
  override readonly persistable = false;
  protected override readonly answerPhase = 'play' as const;
  protected override readonly modes: readonly string[] = ['livre'];
  protected override readonly minPlayers = 1;

  private net: HaNetSim | null = null;
  /** Vaga numérica (1 a 8) de cada pessoa: o Rapier e o quadro usam número, a sala usa o id da conta. */
  private readonly slotOf = new Map<string, number>();
  /** Herói (0 a 3) que cada pessoa escolheu no lobby; sem escolha vale a ordem de entrada. */
  private readonly picks = new Map<string, number>();
  private startAt = 0;
  private dirty = false;

  constructor(opts: EngineOptions) {
    super({ ...opts, maxPlayers: HEROARENA_ROOM_MAX });
    this.mode = 'livre';
    this.settings = { rounds: 1 } as unknown as AnySettings;
  }

  protected override validSettings(_merged: Record<string, unknown>, mode: string): boolean {
    return mode === 'livre';
  }

  override start(id: string) {
    this.requireHost(id);
    this.requirePhase('lobby');
    if ([...this.members.values()].filter((m) => m.connected).length < 1) throw new RoomError('Falta gente na sala');
    this.committed.clear();
    this.rematchVotes.clear();
    this.seed = this.newSeed();
    this.rounds = [];
    this.roundIndex = -1;
    this.beginRound();
  }

  protected override beginRound() {
    this.roundIndex = 0;
    this.rounds[0] = {};
    const world = new HaWorld();
    haLoadArena(world, true);
    this.net = new HaNetSim(world);
    this.slotOf.clear();
    let slot = 0;
    for (const m of [...this.members.values()].filter((x) => x.connected).sort((a, b) => a.joinedAt - b.joinedAt)) {
      slot++;
      this.slotOf.set(m.id, slot);
      const sp = HA_SPAWNS[(slot - 1) % HA_SPAWNS.length]!;
      this.net.join(slot, sp, Math.atan2(-sp.x, sp.z), this.kitOf(m.id));
    }
    this.startAt = this.gnow() + HEROARENA_COUNTDOWN_MS;
    this.phase = 'show';
    this.phaseEndsAt = this.startAt;
    this.dirty = true;
  }

  protected override maybeAdvanceFromPick() {}

  /** O herói de `id`: a escolha dele ou, sem escolha, a ordem de entrada (o primeiro é a Armadura, o segundo o Tecelão...). */
  kitOf(id: string): number {
    const p = this.picks.get(id);
    if (p !== undefined) return p;
    const order = [...this.members.values()].filter((m) => m.connected).sort((a, b) => a.joinedAt - b.joinedAt);
    return Math.max(0, order.findIndex((m) => m.id === id)) % HA_KIT_COUNT;
  }

  /** Escolhe o herói no lobby (0 Armadura, 1 Tecelão, 2 Bastião, 3 Estrondo). */
  pick(id: string, kit: unknown): void {
    this.requirePhase('lobby');
    if (!this.members.has(id)) throw new RoomError('Você não está na sala');
    if (typeof kit !== 'number' || !Number.isInteger(kit) || kit < 0 || kit >= HA_KIT_COUNT) throw new RoomError('Herói inválido');
    this.picks.set(id, kit);
  }

  protected override toReveal() {
    this.phase = 'final';
    this.phaseEndsAt = null;
  }

  protected override reset() {
    super.reset();
    this.dropWorld();
  }

  private dropWorld() {
    this.net?.world.free();
    this.net = null;
    this.slotOf.clear();
  }

  override leave(id: string) {
    this.picks.delete(id);
    const slot = this.slotOf.get(id);
    if (slot !== undefined && this.net) {
      this.net.leave(slot);
      this.slotOf.delete(id);
    }
    super.leave(id);
  }

  /** Entradas de uma pessoa (um pacote traz até 8). Só vale com a partida rolando. */
  receive(id: string, raw: unknown): void {
    const slot = this.slotOf.get(id);
    if (this.phase !== 'play' || !this.net || slot === undefined) return;
    const list = Array.isArray(raw) && Array.isArray(raw[0]) ? raw.slice(0, MAX_BATCH) : [raw];
    for (const r of list) {
      const inp = haParseInput(r);
      if (inp) this.net.pushInput(slot, inp);
    }
  }

  /** O líder encerra a sessão. */
  endMatch(id: string): void {
    this.requireHost(id);
    if (this.phase !== 'play' && this.phase !== 'show') throw new RoomError('A partida não está rolando');
    this.phase = 'final';
    this.phaseEndsAt = null;
    this.dropWorld();
    this.dirty = true;
  }

  override tick(): boolean {
    const t = this.gnow();
    if (this.phase === 'show') {
      if (t < this.startAt) return false;
      this.phase = 'play';
      this.phaseEndsAt = null;
      this.startAt = t;
      return true;
    }
    if (this.phase !== 'play' || !this.net) return false;
    const want = Math.floor((t - this.startAt) / STEP_MS);
    let n = 0;
    while (this.net.world.tick < want && n++ < MAX_CATCHUP) this.net.tick();
    // se atrasou demais, descarta o atraso (não corre atrás do tempo perdido)
    if (this.net.world.tick < want - 30) this.startAt = t - this.net.world.tick * STEP_MS;
    const d = this.dirty;
    this.dirty = false;
    return d;
  }

  /** A sala está com a partida viva (o quadro `has` sai daqui). */
  get running(): boolean {
    return this.phase === 'play' && this.net !== null;
  }

  /** Mede quanto custa um tick (ms, média móvel): vai no snapshot para ver a carga com gente de verdade. */
  frameFor(id: string): HaFrameMsg | null {
    if (!this.net) return null;
    const slot = this.slotOf.get(id);
    const f = this.net.frame();
    return {
      t: f.snap.tick,
      ack: slot === undefined ? 0 : (f.acks[slot] ?? 0),
      p: f.snap.players.map((p) => {
        const c = f.combat[p.id];
        return [p.id, r3(p.x), r3(p.y), r3(p.z), r3(p.vx), r3(p.vy), r3(p.vz), r3(p.yaw), p.grounded ? 1 : 0, c?.hp ?? 0, c?.act ?? 0, c?.kills ?? 0, c?.guard ? 1 : 0, c?.cd[0] ?? 0, c?.cd[1] ?? 0, c?.cd[2] ?? 0];
      }),
      e: f.events.map((v) => [v.id, v.kind, v.who, r3(v.a.x), r3(v.a.y), r3(v.a.z), r3(v.b.x), r3(v.b.y), r3(v.b.z)]),
      r: f.snap.props.map((q) => [q.id, r3(q.x), r3(q.y), r3(q.z), r3(q.qx), r3(q.qy), r3(q.qz), r3(q.qw)]),
    };
  }

  override finalRows(): FinalRow[] {
    return [];
  }

  protected override extraSnapshot(): Record<string, unknown> {
    return {
      heroarena: {
        startAt: this.phase === 'lobby' ? null : this.startAt,
        roster: [...this.slotOf.entries()].map(([id, slot]) => ({ slot, id, name: this.members.get(id)?.username ?? '', kit: this.kitOf(id) })),
        picks: [...this.members.values()].filter((m) => m.connected).map((m) => ({ id: m.id, kit: this.kitOf(m.id) })),
        hz: 1000 / STEP_MS,
      },
    };
  }
}

/** Inicia o WebAssembly do Rapier: chame uma vez ao subir o servidor, antes de aceitar salas. */
export const heroArenaReady = (): Promise<void> => haInit();

export { RoomError };
