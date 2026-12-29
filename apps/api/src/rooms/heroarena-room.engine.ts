import {
  HA_DT,
  HA_KITS,
  HA_KIT_NAMES,
  HA_MODES,
  HaNetSim,
  HaWorld,
  haFrameMsg,
  haInit,
  haLoadArena,
  haMode,
  type HaBotLevel,
  type HaFrameMsg,
  type HaInput,
} from '@nocap/games/heroarena';
import { ColorRoomEngine, RoomError, type AnySettings, type EngineOptions, type FinalRow } from './color-room.engine';

const HA_KIT_COUNT = HA_KITS.length;
/** Quantos heróis cabem na arena, pessoas e bots juntos. */
export const HEROARENA_ROOM_MAX = 8;
/** Contagem antes de soltar os heróis (ms). */
export const HEROARENA_COUNTDOWN_MS = 3000;
/** No máximo estes passos por chamada: se a sala atrasou, anda um pouco mais rápido sem travar tudo. */
const MAX_CATCHUP = 6;
const STEP_MS = HA_DT * 1000;
/** Mais que isto de entradas por pacote é lixo (um aparelho manda 1 por tick). */
const MAX_BATCH = 8;
/** Placar do fim da partida na tela antes de a sala fechar a rodada (ms). */
const END_SHOW_MS = 9000;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Lê uma entrada que veio da rede: `[seq, mx, mz, yaw, jump, atk, ab, kit]` (`atk`, `ab` (1 Q, 2 E, 3 Shift, 4 R/Ultimate) e `kit` (troca de herói, só vale no treino) são opcionais). Qualquer coisa fora disto é descartada (nunca se
 * confia no aparelho; `HaWorld.movePlayer` ainda limita o tamanho do movimento).
 */
export function haParseInput(raw: unknown): HaInput | null {
  if (!Array.isArray(raw) || raw.length < 5) return null;
  const [seq, mx, mz, yaw, jump, atk, ab, kit] = raw as unknown[];
  if (!num(seq) || !Number.isInteger(seq) || seq < 1 || !num(mx) || !num(mz) || !num(yaw)) return null;
  return { seq, mx, mz, yaw, jump: jump === 1 || jump === true, atk: atk === 1 || atk === true, ab: ab === 1 || ab === 2 || ab === 3 || ab === 4 || ab === 5 ? ab : 0, ...(typeof kit === 'number' && Number.isInteger(kit) && kit >= 0 && kit <= 3 ? { kit } : {}) };
}

/**
 * A sala da Arena de Heróis (spec 093, fases 1 e 2): o servidor roda o `HaNetSim` a 60 Hz (uma entrada por herói por tick) e
 * transmite o quadro cerca de 30 vezes por segundo. Cada aparelho prevê só o próprio herói. Sem ranking e sem histórico; o líder
 * escolhe o modo, pode pôr bots (fase 5) e encerra quando quiser.
 */
export class HeroArenaRoomEngine extends ColorRoomEngine {
  override readonly game = 'heroarena' as const;
  override readonly persistable = false;
  protected override readonly answerPhase = 'play' as const;
  protected override readonly modes: readonly string[] = HA_MODES.map((m) => m.id);
  protected override readonly minPlayers = 1;

  private net: HaNetSim | null = null;
  /** Vaga numérica (1 a 8) de cada pessoa: o Rapier e o quadro usam número, a sala usa o id da conta. */
  private readonly slotOf = new Map<string, number>();
  /** Herói (0 a 3) que cada pessoa escolheu no lobby; sem escolha vale a ordem de entrada. */
  private readonly picks = new Map<string, number>();
  /** Heróis controlados pela IA (só o líder mexe, no lobby). A vaga vem depois da das pessoas. */
  private readonly botSlot = new Map<string, number>();
  private bots: Array<{ id: string; kit: number; level: HaBotLevel }> = [];
  private botSeq = 0;
  /** Resultado da última partida (para a tela do fim e do lobby). */
  private result: { winner: string; rows: Array<{ name: string; kit: number; kills: number; bot: boolean }>; team: number; wave: number; score: number } | null = null;
  /** Quando o fim da partida foi visto: a sala fica uns segundos mostrando o placar antes de fechar. */
  private overAt = 0;
  private startAt = 0;
  private dirty = false;

  constructor(opts: EngineOptions) {
    super({ ...opts, maxPlayers: HEROARENA_ROOM_MAX });
    this.mode = 'ffa';
    this.settings = { rounds: 1 } as unknown as AnySettings;
  }

  protected override validSettings(_merged: Record<string, unknown>, mode: string): boolean {
    return this.modes.includes(mode);
  }

  private humans() {
    return [...this.members.values()].filter((m) => m.connected);
  }

  /** Líder mexe nos bots no lobby: `add` (um), `remove` (um) ou `fill` (completa até `to` heróis). */
  botOp(id: string, raw: unknown): void {
    this.requireHost(id);
    this.requirePhase('lobby');
    const m = (raw ?? {}) as { op?: unknown; kit?: unknown; level?: unknown; id?: unknown; to?: unknown };
    const level = m.level === 0 || m.level === 1 || m.level === 2 ? (m.level as HaBotLevel) : 1;
    const room = () => HEROARENA_ROOM_MAX - this.humans().length - this.bots.length;
    const add = (kit?: number) => {
      if (room() <= 0) throw new RoomError('A arena está cheia');
      const k = kit !== undefined ? kit : (this.humans().length + this.bots.length + 1) % HA_KIT_COUNT;
      this.bots.push({ id: `bot${++this.botSeq}`, kit: k, level });
    };
    if (m.op === 'add') {
      if (m.kit !== undefined && (typeof m.kit !== 'number' || !Number.isInteger(m.kit) || m.kit < 0 || m.kit >= HA_KIT_COUNT)) throw new RoomError('Herói inválido');
      add(m.kit as number | undefined);
    } else if (m.op === 'remove') {
      const i = this.bots.findIndex((b) => b.id === m.id);
      if (i < 0) throw new RoomError('Esse bot não está na sala');
      this.bots.splice(i, 1);
    } else if (m.op === 'fill') {
      const to = typeof m.to === 'number' && Number.isInteger(m.to) ? Math.min(Math.max(m.to, 2), HEROARENA_ROOM_MAX) : 4;
      while (this.humans().length + this.bots.length < to && room() > 0) add();
    } else if (m.op === 'level') {
      const b = this.bots.find((x) => x.id === m.id);
      if (!b) throw new RoomError('Esse bot não está na sala');
      b.level = level;
    } else throw new RoomError('Pedido inválido');
  }

  /** O líder volta ao lobby depois do fim da partida. */
  backToLobby(id: string): void {
    this.requireHost(id);
    this.requirePhase('final');
    this.reset();
  }

  override start(id: string) {
    this.requireHost(id);
    this.requirePhase('lobby');
    if (this.humans().length < 1) throw new RoomError('Falta gente na sala');
    if (this.humans().length + this.bots.length < 2) throw new RoomError('Ponha pelo menos um bot ou chame alguém');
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
    const mode = haMode(this.mode);
    const world = new HaWorld();
    haLoadArena(world, !mode.map, mode.map || undefined);
    this.net = new HaNetSim(world);
    this.net.setMode(mode);
    this.slotOf.clear();
    this.result = null;
    this.overAt = 0;
    // times: cada entrada vai para o time com menos gente (1 pessoa + 3 bots fecha um 2v2)
    const count = [0, 0];
    const teamFor = () => { const t = count[0]! <= count[1]! ? 0 : 1; count[t]!++; return t; };
    let slot = 0;
    for (const m of [...this.members.values()].filter((x) => x.connected).sort((a, b) => a.joinedAt - b.joinedAt)) {
      slot++;
      this.slotOf.set(m.id, slot);
      this.net.enter(slot, this.kitOf(m.id), teamFor());
    }
    for (const b of this.bots) {
      slot++;
      if (slot > HEROARENA_ROOM_MAX) break;
      this.botSlot.set(b.id, slot);
      this.net.enter(slot, b.kit, teamFor(), b.level);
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
    this.botSlot.clear();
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
    if (this.net.winner !== null) {
      if (this.overAt === 0) this.overAt = t;
      // placar na tela por uns segundos e a sala fecha a partida
      else if (t - this.overAt > END_SHOW_MS) {
        this.saveResult();
        this.phase = 'final';
        this.phaseEndsAt = null;
        this.dropWorld();
        return true;
      }
    }
    const d = this.dirty;
    this.dirty = false;
    return d;
  }

  /** Guarda quem venceu e os abates de cada um antes de fechar o mundo. */
  private saveResult(): void {
    if (!this.net) return;
    const f = haFrameMsg(this.net, undefined);
    const nameOf = (slot: number) => {
      for (const [id, s] of this.slotOf) if (s === slot) return { name: this.members.get(id)?.username ?? 'Jogador', bot: false, kit: this.kitOf(id) };
      for (const [bid, s] of this.botSlot) if (s === slot) { const b = this.bots.find((x) => x.id === bid)!; return { name: `Bot ${HA_KIT_NAMES[b.kit]}`, bot: true, kit: b.kit }; }
      return { name: 'Herói', bot: false, kit: 0 };
    };
    const rows = f.p.map((r) => ({ ...nameOf(r[0]!), kills: r[11] ?? 0 })).sort((a, b) => b.kills - a.kills);
    const hs = this.net.hordeScore;
    this.result = { winner: f.w === undefined || f.w < 0 ? '' : nameOf(f.w).name, rows, team: this.net.winningTeam, wave: hs.wave, score: hs.score };
  }

  /** A sala está com a partida viva (o quadro `has` sai daqui). */
  get running(): boolean {
    return this.phase === 'play' && this.net !== null;
  }

  /** Mede quanto custa um tick (ms, média móvel): vai no snapshot para ver a carga com gente de verdade. */
  frameFor(id: string): HaFrameMsg | null {
    if (!this.net) return null;
    return haFrameMsg(this.net, this.slotOf.get(id));
  }

  override finalRows(): FinalRow[] {
    return [];
  }

  protected override extraSnapshot(): Record<string, unknown> {
    return {
      heroarena: {
        startAt: this.phase === 'lobby' ? null : this.startAt,
        roster: [
          ...[...this.slotOf.entries()].map(([id, slot]) => ({ slot, id, name: this.members.get(id)?.username ?? '', kit: this.kitOf(id) })),
          ...this.bots.filter((b) => this.botSlot.has(b.id)).map((b) => ({ slot: this.botSlot.get(b.id)!, id: b.id, name: `Bot ${HA_KIT_NAMES[b.kit]}`, kit: b.kit, bot: true })),
        ],
        bots: this.bots.map((b) => ({ id: b.id, kit: b.kit, level: b.level })),
        result: this.result,
        picks: [...this.members.values()].filter((m) => m.connected).map((m) => ({ id: m.id, kit: this.kitOf(m.id) })),
        hz: 1000 / STEP_MS,
      },
    };
  }
}

/** Inicia o WebAssembly do Rapier: chame uma vez ao subir o servidor, antes de aceitar salas. */
export const heroArenaReady = (): Promise<void> => haInit();

export type { HaFrameMsg };
export { RoomError };
