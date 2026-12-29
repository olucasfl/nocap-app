import {
  HA_ACT, HA_CAST_ANIM, HA_CHEST_Y, HA_COMBAT, HA_EVENT_TICKS, HA_FX, HA_ULT, haKit, haForward, haPunchHits, haRayToPoint,
  type HaAct, type HaEvent, type HaFxKind,
} from './combat';
import { HaBot } from './bot';
import { HA_BODY } from './constants';
import { HA_DUMMIES, haMap, type HaMap } from './maps';
import { HA_HILL, HA_HORDE, HA_ORB, HA_ROUNDS, type HaBotLevel, type HaMode } from './modes';
import { HaWorld, type HaInput, type HaPlayerState, type HaSnapshot, type HaVec } from './world';

const HA_DT_S = 1 / 60;
/** Quantas entradas ficam na fila de um herói. Passar disso é aparelho adiantado ou tentando correr mais rápido. */
export const HA_QUEUE_MAX = 24;
/** Tempo parado (ticks sem andar) que o servidor devolve ao herói quando a rajada atrasada chega: sem isto uma pausa de rede vira teletransporte. */
export const HA_CREDIT_MAX = 24;
/** Se a entrada atrasar, o servidor repete a última por até este tanto de ticks antes de parar o herói. */
export const HA_HOLD_TICKS = 5;

/** Morto "para sempre" (até a rodada recomeçar). */
const HA_DEAD_FOR_NOW = 1_000_000;
/** Ids de inimigos da horda e dos bonecos de treino ficam acima dos das pessoas e bots da sala (1 a 8). */
const FOE_BASE = 100;
const DUMMY_BASE = 200;

interface Slot {
  queue: HaInput[];
  last: HaInput | null;
  /** Última entrada de verdade consumida (o ack soma os passos repetidos que a antecederam: ver `owed`). */
  ack: number;
  starved: number;
  /** Passos em que o servidor repetiu a última entrada porque a próxima atrasou: quando ela chegar é só confirmada. */
  owed: number;
  /** Ticks parados por falta de entrada: cada um permite consumir UMA entrada a mais num tick quando a rajada chega. */
  credit: number;
  // ---- combate ----
  spawn: HaVec;
  spawnYaw: number;
  hp: number;
  kills: number;
  deaths: number;
  cd: number;
  hitIn: number;
  act: HaAct;
  actLeft: number;
  dead: number;
  // ---- poderes ----
  kit: number;
  maxHp: number;
  power: number;
  cdA: [number, number, number];
  /** Recarga do poder especial. */
  cdS: number;
  /** Qual poder está sendo preparado (-1 nenhum; 0 a 2 = Q, E, Shift; 3 = Ultimate). */
  castSlot: number;
  castIn: number;
  guard: number;
  guardTakes: number;
  // ---- spec 094 ----
  /** Time (0 ou 1); -1 = cada um por si. */
  team: number;
  /** Carga da Ultimate (0 a 100). */
  ult: number;
  /** Escudo extra (absorve antes da vida). */
  shield: number;
  /** Lentidão: ticks e fator da velocidade. */
  slowT: number;
  slowK: number;
  /** Preso/atordoado: não anda nem ataca. */
  stunT: number;
  /** Bônus de velocidade (Sentido de perigo). */
  boostT: number;
  /** Janela de aparar da Postura defensiva. */
  parryT: number;
  /** Acúmulos da Sobrecarga do reator (Armadura) e quanto falta para zerar. */
  stacks: number;
  stackT: number;
  /** Socos dados (para o arco da Fúria da tempestade). */
  punches: number;
  /** Carga estática do Estrondo (0 a 2): no 3º acerto o soco é eletrificado e solta o arco. */
  charge: number;
  /** Já usou o impulso aéreo (Armadura: dash aéreo; Tecelão: salto duplo) neste voo. */
  airUsed: boolean;
  /** Pulo estava apertado no tick anterior (para pegar só o toque novo). */
  jumpHeld: boolean;
  /** Sentido Aranha: ticks que o alerta fica ligado depois de perceber um ataque pelas costas. */
  sense: number;
  /** Ticks até a carga estática se dissipar. */
  chargeT: number;
  /** Ticks do Unibeam que faltam e quando é o próximo pulso. */
  beamT: number;
  lastHurt: number;
  lastAtt: number;
  /** Velocidade que o mundo está usando (evita regravar todo tick). */
  speedNow: number;
  // ---- inimigos da horda e bonecos ----
  foe: boolean;
  boss: boolean;
  dummy: { kind: 'still' | 'moving' | 'tank' | 'group'; name: string } | null;
  /** Dano recebido: [tick, valor] para o medidor de DPS e o total. */
  log: Array<[number, number]>;
  dmgTotal: number;
  /** Quanto falta para sumir do mundo (inimigo morto). */
  gone: number;
}

/** Estado de combate que vai no quadro. */
export interface HaCombatView {
  hp: number; act: HaAct; kills: number; guard: boolean; cd: [number, number, number, number];
  ult: number; team: number; kit: number; shield: number; maxHp: number;
  /** bit 0 lento, bit 1 preso, bit 2 acelerado, bit 3 Unibeam ligado, bit 4 boneco, bit 5 inimigo da horda, bit 6 chefe, bit 7 Sentido Aranha (alerta), bits 8-9 carga estática do Estrondo. */
  st: number;
}

/** O que o modo mostra na tela (só os campos do modo ativo vêm preenchidos). */
export interface HaModeView {
  k: string;
  /** Rodadas: vitórias [0, 1], rodada atual, fase (0 luta, 1 intervalo, 2 morte súbita), ticks que faltam e raio da zona. */
  rd?: { w: [number, number]; n: number; ph: 0 | 1 | 2; left: number; zr: number };
  /** Dominação: progresso [0, 1], dono (-1 ninguém), disputa, prorrogação e quantos de cada time na zona; centro e raio. */
  hp?: { p: [number, number]; owner: number; contested: boolean; ot: boolean; n: [number, number]; c: HaVec; r: number };
  /** Orbs: [x, y, z, tipo (0 cura, 1 ult), ativo]. */
  orbs?: number[][];
  /** Horda: onda, inimigos vivos, pontuação, combo, melhor combo, chefe, ticks até a próxima onda. */
  wv?: { n: number; alive: number; score: number; combo: number; best: number; boss: boolean; gap: number; left: number };
  /** Bonecos: [vaga, DPS (últimos 5 s), dano total, vida máxima]. */
  dm?: number[][];
  /** Time vencedor (0 ou 1) quando acaba. */
  wt?: number;
}

export interface HaFrame {
  /** Fim de partida: vaga de quem venceu (-1 = empate); `null` enquanto rola. */
  over: number | null;
  /** Ticks que faltam no modo com tempo (-1 = sem limite). */
  left: number;
  snap: HaSnapshot;
  acks: Record<number, number>;
  combat: Record<number, HaCombatView>;
  events: HaEvent[];
  mode: HaModeView | null;
}

/** Quem pode ser acertado por `att`: não é do mesmo time (ou ninguém tem time). */
const foesOf = (a: Slot, b: Slot) => a.team < 0 || b.team < 0 || a.team !== b.team;

/**
 * Lado do servidor (spec 093): dono do mundo, uma entrada por herói por tick, ritmo fixo de 60 Hz.
 * Quem manda é o servidor; o aparelho só prevê o próprio herói e se corrige por `acks`. Na spec 094 também aplica as
 * regras do modo (rodadas, dominação, caos, horda e treino).
 */
export class HaNetSim {
  private readonly slots = new Map<number, Slot>();
  private readonly events: HaEvent[] = [];
  private readonly delayed: Array<{ at: number; fn: () => void }> = [];
  private readonly traps: Array<{ x: number; y: number; z: number; owner: number; until: number }> = [];
  private evId = 0;

  private readonly bots = new Map<number, { brain: HaBot | null; seq: number }>();
  private rules: { killLimit: number; endTick: number } | null = null;
  private over: number | null = null;

  // ---- modo (spec 094) ----
  private mode: HaMode | null = null;
  private map: HaMap | null = null;
  private winTeam = -1;
  private rd = { w: [0, 0] as [number, number], n: 1, ph: 0 as 0 | 1 | 2, left: 0, zr: 0, zoneAt: 0 };
  private hill = { p: [0, 0] as [number, number], owner: -1, contested: false, ot: false, n: [0, 0] as [number, number], endTick: 0 };
  private orbs: Array<{ c: HaVec; type: 0 | 1; back: number }> = [];
  private horde = { wave: 0, gap: 180, toSpawn: 0, spawnIn: 0, score: 0, combo: 0, comboT: 0, best: 0, boss: false, portal: 0 };
  private foeSeq = 0;

  constructor(readonly world: HaWorld) {}

  /**
   * Liga as regras do modo a partir de agora. Chame ANTES de pôr os heróis (o mapa define onde nascem). Sem chamar, a
   * partida não termina.
   */
  setMode(mode: HaMode): void {
    this.over = null;
    this.winTeam = -1;
    this.mode = mode;
    this.map = mode.map ? haMap(mode.map) : null;
    this.rules = mode.killLimit > 0 || mode.seconds > 0 || mode.kind === 'hill'
      ? { killLimit: mode.killLimit, endTick: mode.seconds > 0 ? this.world.tick + Math.round(mode.seconds / HA_DT_S) : 0 }
      : null;
    if (mode.kind === 'rounds') {
      this.rd = { w: [0, 0], n: 1, ph: 0, left: HA_ROUNDS.seconds * 60, zr: this.map?.radius ?? 30, zoneAt: 0 };
      this.rules = null;
    }
    if (mode.kind === 'hill') this.hill = { p: [0, 0], owner: -1, contested: false, ot: false, n: [0, 0], endTick: this.rules?.endTick ?? 0 };
    if (mode.kind === 'ffa' || mode.kind === 'horde') {
      this.orbs = (this.map?.orbs ?? []).map((c, i) => ({ c: { ...c }, type: (i % 2) as 0 | 1, back: 0 }));
    } else this.orbs = [];
    if (mode.kind === 'horde') this.horde = { wave: 0, gap: 180, toSpawn: 0, spawnIn: 0, score: 0, combo: 0, comboT: 0, best: 0, boss: false, portal: 0 };
    if (mode.kind === 'training') {
      HA_DUMMIES.forEach((d, i) => {
        const kit = d.kind === 'tank' ? 2 : d.kind === 'moving' ? 1 : 0;
        this.enterRaw(DUMMY_BASE + i, d.c, Math.PI, kit, 1, { dummy: { kind: d.kind, name: d.name }, hp: d.hp });
        const s = this.slots.get(DUMMY_BASE + i)!;
        if (d.kind === 'tank') s.shield = 800;
        this.bots.set(DUMMY_BASE + i, { brain: null, seq: 0 });
      });
    }
  }

  /** Quem venceu (vaga; -1 = empate) ou `null` se ainda rola. */
  get winner(): number | null {
    return this.over;
  }

  /** Time que venceu (0 ou 1; -1 = nenhum). */
  get winningTeam(): number {
    return this.winTeam;
  }

  get activeMode(): HaMode | null {
    return this.mode;
  }

  get activeMap(): HaMap | null {
    return this.map;
  }

  /** Placar da horda (para a tela final). */
  get hordeScore(): { wave: number; score: number; best: number } {
    return { wave: this.horde.wave, score: this.horde.score, best: this.horde.best };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // entrar e sair
  // ---------------------------------------------------------------------------------------------------------------

  /** Entra um herói pelo modo: o mapa e o time escolhem o ponto de nascimento. `level` põe um bot no comando. */
  enter(id: number, kit: number, team: number, level?: HaBotLevel): void {
    const t = this.mode?.teams ? team : -1;
    const sp = this.spawnPoint(t, id);
    this.enterRaw(id, sp, Math.atan2(-sp.x, sp.z), kit, t, {});
    if (level !== undefined) this.bots.set(id, { brain: new HaBot(level, id * 7919 + kit * 104729 + level), seq: 0 });
  }

  /** Entra um herói da IA num ponto dado (treino antigo e testes). */
  addBot(id: number, feet: HaVec, yaw: number, kit: number, level: HaBotLevel, team = -1): void {
    this.enterRaw(id, feet, yaw, kit, team, {});
    this.bots.set(id, { brain: new HaBot(level, id * 7919 + kit * 104729 + level), seq: 0 });
  }

  /** `kit` (0 a 3) escolhe a classe e os poderes: ver `HA_KITS`. */
  join(id: number, feet: HaVec, yaw = 0, kit = id % 4, team = -1): void {
    this.enterRaw(id, feet, yaw, kit, team, {});
  }

  private enterRaw(id: number, feet: HaVec, yaw: number, kit: number, team: number, o: { dummy?: Slot['dummy']; hp?: number; foe?: boolean; boss?: boolean; hpMul?: number; powMul?: number }): void {
    const k = haKit(kit);
    this.world.addPlayer(id, feet, yaw);
    this.world.setSpeed(id, k.speed);
    const maxHp = Math.round((o.hp ?? k.hp) * (o.hpMul ?? 1));
    const train = this.mode?.kind === 'training';
    this.slots.set(id, {
      queue: [], last: null, ack: 0, starved: 0, owed: 0, credit: 0,
      spawn: { ...feet }, spawnYaw: yaw, hp: maxHp, kills: 0, deaths: 0, cd: 0, hitIn: 0, act: HA_ACT.none, actLeft: 0, dead: 0,
      kit, maxHp, power: k.power * (o.powMul ?? 1), cdA: [0, 0, 0], cdS: 0, castSlot: -1, castIn: 0, guard: 0, guardTakes: 1,
      team, ult: train && !o.dummy ? HA_ULT.max : 0, shield: 0, slowT: 0, slowK: 1, stunT: 0, boostT: 0, parryT: 0, stacks: 0, stackT: 0,
      punches: 0, charge: 0, airUsed: false, jumpHeld: false, sense: 0, chargeT: 0, beamT: 0, lastHurt: this.world.tick, lastAtt: -1, speedNow: k.speed,
      foe: !!o.foe, boss: !!o.boss, dummy: o.dummy ?? null, log: [], dmgTotal: 0, gone: 0,
    });
  }

  /** Ponto de nascimento (pés) para o time; sem time escolhe o mais longe dos inimigos vivos. */
  private spawnPoint(team: number, id: number): HaVec {
    const m = this.map;
    if (!m) return { x: 0, y: 0.1, z: 0 };
    if (team >= 0 && this.mode?.teams) {
      const list = m.teamSpawns[team === 0 ? 0 : 1];
      let idx = 0;
      for (const [oid, s] of this.slots) if (oid !== id && s.team === team && !s.foe && !s.dummy) idx++;
      return list[idx % list.length]!;
    }
    if (this.mode?.kind === 'horde' || this.mode?.kind === 'training') {
      const list = m.teamSpawns[0];
      let idx = 0;
      for (const [oid, s] of this.slots) if (oid !== id && !s.foe && !s.dummy) idx++;
      return list[idx % list.length]!;
    }
    // todos contra todos: o ponto mais longe de quem está vivo
    let best = m.ffa[0]!, bestD = -1;
    for (const p of m.ffa) {
      let d = 1e9;
      for (const [oid, s] of this.slots) {
        if (oid === id || s.dead > 0) continue;
        const st = this.world.playerState(oid);
        if (st) d = Math.min(d, Math.hypot(st.x - p.x, st.z - p.z));
      }
      if (d > bestD) { bestD = d; best = p; }
    }
    return best;
  }

  leave(id: number): void {
    this.bots.delete(id);
    this.world.removePlayer(id);
    this.slots.delete(id);
  }

  /** Troca o herói na hora (só no treino). Volta com vida cheia e recarga zerada. */
  setKit(id: number, kit: number): void {
    const s = this.slots.get(id);
    if (!s || !Number.isInteger(kit) || kit < 0 || kit > 3 || kit === s.kit) return;
    const k = haKit(kit);
    s.kit = kit; s.maxHp = k.hp; s.hp = k.hp; s.power = k.power; s.cdA = [0, 0, 0]; s.cdS = 0;
    s.castIn = 0; s.castSlot = -1; s.beamT = 0; s.stunT = 0; s.slowT = 0; s.shield = 0; s.stacks = 0; s.charge = 0; s.chargeT = 0; s.airUsed = false; s.sense = 0;
    this.world.setSpeed(id, k.speed);
    s.speedNow = k.speed;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // bots
  // ---------------------------------------------------------------------------------------------------------------

  /** Um passo do cérebro de cada bot: sempre entra uma entrada (morto ou depois do fim, uma neutra). */
  private feedBots(): void {
    for (const [id, b] of this.bots) {
      const s = this.slots.get(id);
      const me = this.world.playerState(id);
      if (!s || !me) continue;
      if (s.dead > 0 || this.over !== null || this.rd.ph === 1 || !b.brain) {
        // boneco: parado ou andando de lado; os outros só esperam
        const d = s.dummy;
        const mx = d && d.kind === 'moving' && s.dead === 0 ? (Math.sin(this.world.tick / 70) > 0 ? 1 : -1) : 0;
        this.pushInput(id, { seq: ++b.seq, mx, mz: 0, yaw: d ? s.spawnYaw : me.yaw, jump: false });
        continue;
      }
      const foes = this.others(id).map((o) => ({ id: o.tid, st: o.st }));
      const inp = b.brain.think({ me, kit: s.kit, hp: s.hp, maxHp: s.maxHp, cd: [s.cdA[0], s.cdA[1], s.cdA[2]], foes });
      this.pushInput(id, { seq: ++b.seq, ...inp });
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // fim de partida
  // ---------------------------------------------------------------------------------------------------------------

  /** Confere se o modo acabou: abates no limite ou tempo esgotado (modos livres e caos). */
  private checkOver(): void {
    const r = this.rules;
    if (!r || this.over !== null || this.mode?.kind === 'hill') return;
    let top = -1, topKills = -1, tie = false;
    for (const [id, s] of this.slots) {
      if (s.foe || s.dummy) continue;
      if (s.kills > topKills) { top = id; topKills = s.kills; tie = false; }
      else if (s.kills === topKills) tie = true;
    }
    if (r.killLimit > 0 && topKills >= r.killLimit && !tie) this.over = top;
    else if (r.endTick > 0 && this.world.tick >= r.endTick) this.over = tie ? -1 : top;
  }

  /** Fecha a partida pelo time vencedor: a vaga devolvida é a do primeiro herói dele. */
  private endByTeam(team: number): void {
    this.winTeam = team;
    let first = -1;
    for (const [id, s] of [...this.slots].sort((a, b) => a[0] - b[0])) if (s.team === team && !s.foe && !s.dummy) { first = id; break; }
    this.over = team < 0 ? -1 : first;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // entradas
  // ---------------------------------------------------------------------------------------------------------------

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

  private alive(s: Slot): boolean {
    return s.dead === 0 && this.over === null && this.rd.ph !== 1;
  }

  /** Consome uma entrada de verdade de `id`: confirma o ack e anda (ou só confirma, se um passo repetido já andou por ela). */
  private consume(id: number, s: Slot, input: HaInput): void {
    s.last = input;
    s.ack = input.seq;
    s.starved = 0;
    const alive = this.alive(s);
    const free = alive && s.stunT === 0;
    if (free && this.mode?.kind === 'training' && input.kit !== undefined && !s.dummy) this.setKit(id, input.kit);
    if (free && input.atk && s.cd === 0 && s.castIn === 0 && s.beamT === 0) this.startPunch(s);
    if (free && input.ab && s.castIn === 0 && s.hitIn === 0 && s.beamT === 0) this.startCast(s, input.ab - 1);
    if (free) this.airMove(id, s, input);
    s.jumpHeld = input.jump;
    if (s.owed > 0) { s.owed--; return; }
    // morto, preso e (durante o Unibeam) mirando: não anda; o aparelho prevê igual pelo bit de status do quadro
    this.world.movePlayer(id, free ? input : { ...input, mx: 0, mz: 0, jump: false });
  }

  /**
   * Passivas de mobilidade: um toque novo no pulso, já no ar, vira o dash aéreo direcional da Armadura (Propulsão tática)
   * ou o salto duplo acrobático do Tecelão. Uma vez por voo; tocar o chão recarrega.
   */
  private airMove(id: number, s: Slot, input: HaInput): void {
    const st = this.world.playerState(id);
    if (!st) return;
    if (st.grounded) { s.airUsed = false; return; }
    if (!input.jump || s.jumpHeld || s.airUsed || s.stunT > 0 || (s.kit !== 0 && s.kit !== 1)) return;
    s.airUsed = true;
    const at = { x: st.x, y: st.y + 0.2, z: st.z };
    if (s.kit === 0) {
      const sin = Math.sin(input.yaw), cos = Math.cos(input.yaw);
      let mx = input.mx, mz = input.mz;
      if (Math.hypot(mx, mz) < 0.1) { mx = 0; mz = 1; }
      const n = Math.hypot(mx, mz);
      mx /= n; mz /= n;
      const wx = (mx * cos - mz * sin) * 12, wz = (-mx * sin - mz * cos) * 12;
      this.world.knock(id, { x: wx - st.vx, y: Math.max(0, 1.5 - st.vy), z: wz - st.vz });
      this.emit(HA_FX.ring, id, at, { x: 1.6, y: 0, z: 0 });
    } else {
      this.world.knock(id, { x: 0, y: HA_BODY.jump * 0.95 - st.vy, z: 0 });
      this.emit(HA_FX.ring, id, at, { x: 1.2, y: 0, z: 0 });
    }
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
      if (tid === id || t.dead > 0 || !foesOf(s, t)) continue;
      const tgt = this.world.playerState(tid);
      if (!tgt || !haPunchHits(att, tgt)) continue;
      const from = { x: att.x, y: att.y + HA_CHEST_Y, z: att.z };
      const dx = tgt.x - from.x, dy = tgt.y + HA_CHEST_Y - from.y, dz = tgt.z - from.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 0.01) {
        const toi = this.world.rayCast(from, { x: dx / dist, y: dy / dist, z: dz / dist }, dist, id);
        if (toi !== null && toi < dist - 0.5) continue;
      }
      // Condutor de tempestade (Estrondo): cada acerto carrega o martelo; no 3º o soco vem eletrificado (+30%) e solta o arco
      const charged = s.kit === 3 && s.charge >= 2;
      const dmg = charged ? Math.round(HA_COMBAT.punchDamage * 1.3) : HA_COMBAT.punchDamage;
      this.hurt(id, s, tid, t, dmg, { x: f.x * HA_COMBAT.punchKnock, y: HA_COMBAT.punchKnockUp, z: f.z * HA_COMBAT.punchKnock });
      if (s.kit === 3) {
        s.punches++;
        if (charged) { s.charge = 0; this.arc(id, s, tid, t, tgt, 3); } else s.charge++;
        s.chargeT = 360;
      }
      return;
    }
  }

  /** Arco elétrico: do alvo para até 2 inimigos a 6 m dele. */
  private arc(id: number, s: Slot, fromId: number, from: Slot, at: HaPlayerState, jumps = 2): void {
    void from;
    let prev = { x: at.x, y: at.y + HA_CHEST_Y, z: at.z };
    const hit = new Set<number>([fromId]);
    for (let n = 0; n < jumps; n++) {
      let best: { tid: number; t: Slot; st: HaPlayerState; d: number } | null = null;
      for (const o of this.others(id)) {
        if (hit.has(o.tid)) continue;
        const d = Math.hypot(o.st.x - prev.x, o.st.y + HA_CHEST_Y - prev.y, o.st.z - prev.z);
        if (d <= 6 && (!best || d < best.d)) best = { ...o, d };
      }
      if (!best) break;
      hit.add(best.tid);
      const to = { x: best.st.x, y: best.st.y + HA_CHEST_Y, z: best.st.z };
      this.hurt(id, s, best.tid, best.t, 10, { x: 0, y: 2, z: 0 }, { noReflect: true });
      this.emit(HA_FX.arc, id, prev, to);
      prev = to;
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // dano
  // ---------------------------------------------------------------------------------------------------------------

  /**
   * Dano e empurrão em `tid`. Fogo amigo não existe. A Postura defensiva reflete o golpe se for aparada; a guarda e o
   * escudo reduzem; zerar a vida mata e soma abate para quem acertou.
   */
  private hurt(attId: number, att: Slot, tid: number, t: Slot, dmg: number, push: HaVec, fx: { slow?: number; stun?: number; ability?: boolean; noReflect?: boolean } = {}): void {
    if (t.dead > 0 || !foesOf(att, t) || this.over !== null) return;
    if (t.parryT > 0 && !fx.noReflect) {
      t.parryT = 0;
      const back = Math.round(dmg * att.power * 0.6);
      const tp = this.world.playerState(tid);
      if (tp) this.emit(HA_FX.parry, tid, { x: tp.x, y: tp.y + HA_CHEST_Y, z: tp.z }, { x: tp.x, y: tp.y + HA_CHEST_Y, z: tp.z });
      this.rawDamage(tid, t, attId, att, back);
      // Defesa inabalável (Bastião): o aparo solta uma onda de choque que empurra quem está perto
      if (tp) {
        this.emit(HA_FX.shock, tid, { x: tp.x, y: tp.y + 0.1, z: tp.z }, { x: 5, y: 0, z: 0 });
        for (const o of this.others(tid)) {
          const dx = o.st.x - tp.x, dz = o.st.z - tp.z, d = Math.hypot(dx, dz);
          if (d < 5 && d > 0.01) this.world.knock(o.tid, { x: (dx / d) * 9, y: 3, z: (dz / d) * 9 });
        }
      }
      return;
    }
    this.world.knock(tid, push);
    let mult = att.power;
    // Sobrecarga do reator (Armadura): até 3 acúmulos, cada um +8% no dano
    if (att.kit === 0 && fx.ability) mult *= 1 + 0.08 * att.stacks;
    if (t.guard > 0) mult *= t.guardTakes;
    // Liderança inabalável (Bastião): 15% menos dano vindo da frente
    if (t.kit === 2) {
      const a = this.world.playerState(attId), b = this.world.playerState(tid);
      if (a && b) {
        const f = haForward(b.yaw);
        const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz) || 1;
        if ((f.x * dx + f.z * dz) / d > 0.3) mult *= 0.85;
      }
    }
    const dealt = Math.round(dmg * mult);
    if (fx.ability && att.kit === 0 && dealt > 0) { att.stacks = Math.min(3, att.stacks + 1); att.stackT = 300; }
    if (dealt > 0 && t.dead === 0) {
      if (fx.slow) { t.slowT = Math.max(t.slowT, fx.slow); t.slowK = 0.5; }
      if (fx.stun) { t.stunT = Math.max(t.stunT, fx.stun); }
    }
    this.rawDamage(attId, att, tid, t, dealt);
  }

  /** Tira `dealt` do escudo e depois da vida de `t`; cuida de carga de Ultimate, medidor de DPS e morte. */
  private rawDamage(attId: number, att: Slot, tid: number, t: Slot, dealt: number): void {
    if (dealt <= 0 || t.dead > 0) return;
    let left = dealt;
    if (t.shield >= 1) { const a = Math.min(Math.floor(t.shield), left); t.shield -= a; left -= a; }
    t.hp = Math.max(0, t.hp - left);
    t.lastHurt = this.world.tick;
    t.lastAtt = attId;
    if (!att.dummy && !att.foe) att.ult = Math.min(HA_ULT.max, att.ult + dealt * HA_ULT.perDealt);
    if (!t.dummy && !t.foe) t.ult = Math.min(HA_ULT.max, t.ult + dealt * HA_ULT.perTaken);
    if (t.dummy) { t.log.push([this.world.tick, dealt]); t.dmgTotal += dealt; }
    if (t.hp === 0) this.kill(attId, att, tid, t);
    else if (t.stunT === 0 && left > 0) {
      t.act = HA_ACT.hurt;
      t.actLeft = HA_COMBAT.hurtAnim;
    }
  }

  /** Mata `t`: abate para quem acertou, tempo até nascer de novo pelo modo e pontuação da horda. */
  private kill(attId: number, att: Slot | null, tid: number, t: Slot): void {
    if (t.dead > 0) return;
    const k = this.mode?.kind;
    t.dead = t.dummy ? 70
      : t.foe ? HA_DEAD_FOR_NOW
      : k === 'rounds' ? HA_DEAD_FOR_NOW
      : k === 'hill' ? 300
      : k === 'ffa' ? 150
      : k === 'horde' ? (this.humansAlive(tid) ? 600 : HA_DEAD_FOR_NOW)
      : HA_COMBAT.respawn;
    t.act = HA_ACT.dead;
    t.actLeft = 0;
    t.hitIn = 0; t.castIn = 0; t.guard = 0; t.beamT = 0; t.stunT = 0; t.slowT = 0; t.parryT = 0;
    t.deaths++;
    if (t.foe) t.gone = 80;
    if (att && attId !== tid) {
      att.kills++;
      if (!att.foe && !att.dummy) att.ult = Math.min(HA_ULT.max, att.ult + HA_ULT.kill);
      if (k === 'horde' && t.foe && !att.foe) this.hordeKill(t.boss);
    }
  }

  private humansAlive(except: number): boolean {
    for (const [id, s] of this.slots) if (id !== except && !s.foe && !s.dummy && s.dead === 0) return true;
    return false;
  }

  private emit(kind: HaFxKind, who: number, a: HaVec, b: HaVec): void {
    this.events.push({ id: ++this.evId, kind, who, tick: this.world.tick, a: { ...a }, b: { ...b } });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // poderes
  // ---------------------------------------------------------------------------------------------------------------

  private startCast(s: Slot, idx: number): void {
    if (idx === 3) {
      const ult = haKit(s.kit).ult;
      if (s.ult < HA_ULT.max) return;
      s.ult = this.mode?.kind === 'training' ? HA_ULT.max : 0;
      s.castSlot = 3;
      s.castIn = ult.windup;
      s.act = HA_ACT.ult;
      s.actLeft = ult.windup + 24;
      // Bifrost: sobe aos céus durante a preparação
      if (ult.kind === 'bifrost' || ult.kind === 'web360') {
        const id = this.idOf(s);
        if (id !== null) this.world.knock(id, { x: 0, y: ult.kind === 'bifrost' ? 15 : 9, z: 0 });
      }
      return;
    }
    if (idx === 4) {
      const sp = haKit(s.kit).special;
      if (s.cdS > 0) return;
      s.cdS = this.mode?.kind === 'training' ? 0 : sp.cd;
      s.castSlot = 4;
      s.castIn = sp.windup;
      s.act = HA_ACT.cast;
      s.actLeft = HA_CAST_ANIM;
      return;
    }
    const def = haKit(s.kit).abilities[idx];
    if (!def || s.cdA[idx]! > 0) return;
    s.cdA[idx as 0 | 1 | 2] = this.mode?.kind === 'training' ? 0 : def.cd;
    s.castSlot = idx;
    s.castIn = def.windup;
    s.act = idx === 1 ? HA_ACT.castDef : idx === 2 ? HA_ACT.castMove : HA_ACT.cast;
    s.actLeft = HA_CAST_ANIM;
  }

  private idOf(s: Slot): number | null {
    for (const [id, x] of this.slots) if (x === s) return id;
    return null;
  }

  /** Inimigos vivos de `id` com o estado, para os poderes escolherem alvo. */
  private others(id: number) {
    const me = this.slots.get(id);
    const out: Array<{ tid: number; t: Slot; st: HaPlayerState }> = [];
    for (const [tid, t] of this.slots) {
      if (tid === id || t.dead > 0 || (me && !foesOf(me, t))) continue;
      const st = this.world.playerState(tid);
      if (st) out.push({ tid, t, st });
    }
    return out;
  }

  /** Raio reto em `dir` do peito: o primeiro inimigo dentro da largura, sem parede no meio. */
  private firstOnLine(id: number, chest: HaVec, dir: HaVec, range: number, radius: number) {
    let best: { tid: number; t: Slot; st: HaPlayerState; along: number } | null = null;
    for (const o of this.others(id)) {
      const r = haRayToPoint(chest, dir, range, { x: o.st.x, y: o.st.y + HA_CHEST_Y, z: o.st.z });
      if (r.side > radius || (best && r.along >= best.along) || r.along < 0.3) continue;
      best = { ...o, along: r.along };
    }
    const wall = this.world.rayCast(chest, dir, range, id);
    return { best, wall };
  }

  /** O poder pedido chegou ao fim da preparação: acontece agora. */
  private resolveCast(id: number, s: Slot): void {
    const att = this.world.playerState(id);
    const kit = haKit(s.kit);
    const def = s.castSlot === 3 ? kit.ult : s.castSlot === 4 ? kit.special : kit.abilities[s.castSlot];
    if (!att || !def || s.dead > 0) return;
    const f = haForward(att.yaw);
    const chest = { x: att.x, y: att.y + HA_CHEST_Y, z: att.z };
    const dir = { x: f.x, y: 0, z: f.z };
    const feet = { x: att.x, y: att.y, z: att.z };
    const fx = { slow: def.slow, stun: def.stun, ability: true };

    // qualquer poder com duração põe o herói em guarda (Guarda, Esquiva, Tempestade...)
    if (def.duration > 0 && def.kind !== 'unibeam') { s.guard = def.duration; s.guardTakes = def.takes; }
    if (def.parry > 0) s.parryT = def.parry;

    if (def.kind === 'blast' || def.kind === 'pull') {
      // Tecelão no ar: a teia vira um chute mergulhado em área
      if (def.kind === 'pull' && !att.grounded) {
        this.world.knock(id, { x: f.x * 9, y: -17, z: f.z * 9 });
        const c = { x: att.x + f.x * 2, y: att.y, z: att.z + f.z * 2 };
        for (const o of this.others(id)) {
          const d = Math.hypot(o.st.x - c.x, o.st.z - c.z);
          if (d > 3.4 || Math.abs(o.st.y - c.y) > 3.5) continue;
          this.hurt(id, s, o.tid, o.t, 18, { x: f.x * 6, y: 5, z: f.z * 6 }, fx);
        }
        this.emit(HA_FX.ring, id, c, { x: 3.4, y: 0, z: 0 });
        return;
      }
      const { best, wall } = this.firstOnLine(id, chest, dir, def.range, def.radius);
      const clear = best !== null && (wall === null || wall > best.along - 0.6);
      let end = wall ?? def.range;
      if (best && clear) {
        end = best.along;
        const to = def.kind === 'pull' ? { x: -f.x * def.knock, y: def.knockUp, z: -f.z * def.knock } : { x: f.x * def.knock, y: def.knockUp, z: f.z * def.knock };
        this.hurt(id, s, best.tid, best.t, def.damage, to, fx);
      }
      this.emit(def.kind === 'pull' ? HA_FX.pull : HA_FX.beam, id, chest, { x: chest.x + dir.x * end, y: chest.y, z: chest.z + dir.z * end });
    } else if (def.kind === 'leap' && s.kit === 1 && this.swing(id, s, att, chest)) {
      // balanço de teia feito em swing()
    } else if (def.kind === 'dash' || def.kind === 'leap') {
      this.world.knock(id, { x: f.x * def.knock, y: def.knockUp, z: f.z * def.knock });
      this.emit(HA_FX.ring, id, feet, feet);
      if (s.kit === 1) s.boostT = 120;
    } else if (def.kind === 'guard') {
      this.emit(HA_FX.aura, id, feet, feet);
    } else if (def.kind === 'evade') {
      this.world.knock(id, { x: -f.x * def.knock, y: def.knockUp, z: -f.z * def.knock });
      this.emit(HA_FX.ring, id, feet, feet);
    } else if (def.kind === 'charge') {
      this.world.knock(id, { x: f.x * def.knock, y: def.knockUp * 0.5, z: f.z * def.knock });
      let best: { tid: number; t: Slot; along: number } | null = null;
      for (const o of this.others(id)) {
        const r = haRayToPoint(chest, dir, def.range, { x: o.st.x, y: o.st.y + HA_CHEST_Y, z: o.st.z });
        if (r.side > def.radius + 0.35 || r.along < 0.1 || (best && r.along >= best.along)) continue;
        best = { tid: o.tid, t: o.t, along: r.along };
      }
      const wall = this.world.rayCast(chest, dir, def.range, id);
      if (best && (wall === null || wall > best.along - 0.6)) this.hurt(id, s, best.tid, best.t, def.damage, { x: f.x * def.knock, y: def.knockUp, z: f.z * def.knock }, fx);
      this.emit(HA_FX.ring, id, feet, feet);
    } else if (def.kind === 'slam' || def.kind === 'thunder') {
      const c = def.kind === 'thunder' ? { x: att.x + f.x * def.range, y: att.y, z: att.z + f.z * def.range } : feet;
      for (const o of this.others(id)) {
        const dx = o.st.x - c.x, dz = o.st.z - c.z;
        const d = Math.hypot(dx, dz);
        if (d > def.radius + 0.35 || Math.abs(o.st.y - c.y) > 2.2) continue;
        const nx = d > 0.01 ? dx / d : f.x, nz = d > 0.01 ? dz / d : f.z;
        this.hurt(id, s, o.tid, o.t, def.damage, { x: nx * def.knock, y: def.knockUp, z: nz * def.knock }, fx);
      }
      if (def.kind === 'thunder') this.emit(HA_FX.bolt, id, { x: c.x, y: c.y + 14, z: c.z }, c);
      else this.emit(HA_FX.ring, id, c, { x: def.radius, y: 0, z: 0 });
    } else if (def.kind === 'web360') {
      for (const o of this.others(id)) {
        const d = Math.hypot(o.st.x - att.x, o.st.z - att.z);
        if (d > def.radius + 0.35 || Math.abs(o.st.y - att.y) > 6) continue;
        const nx = d > 0.01 ? (o.st.x - att.x) / d : 0, nz = d > 0.01 ? (o.st.z - att.z) / d : 0;
        this.hurt(id, s, o.tid, o.t, def.damage, { x: -nx * def.knock, y: 1, z: -nz * def.knock }, { slow: def.slow, stun: def.stun });
        this.emit(HA_FX.web, id, chest, { x: o.st.x, y: o.st.y + HA_CHEST_Y, z: o.st.z });
      }
      this.emit(HA_FX.web, id, chest, { x: chest.x, y: chest.y, z: chest.z });
    } else if (def.kind === 'unibeam') {
      s.beamT = def.duration;
      this.beamPulse(id, s);
    } else if (def.kind === 'bifrost') {
      // desaba no ponto alvo: confere parede no caminho e usa o ponto livre
      const wall = this.world.rayCast(chest, dir, def.range, id);
      const dist = wall === null ? def.range : Math.max(0, wall - 0.9);
      const c = { x: att.x + f.x * dist, y: att.y, z: att.z + f.z * dist };
      for (const o of this.others(id)) {
        const dx = o.st.x - c.x, dz = o.st.z - c.z;
        const d = Math.hypot(dx, dz);
        if (d > def.radius + 0.35 || Math.abs(o.st.y - c.y) > 6) continue;
        const nx = d > 0.01 ? dx / d : f.x, nz = d > 0.01 ? dz / d : f.z;
        this.hurt(id, s, o.tid, o.t, def.damage, { x: nx * def.knock, y: def.knockUp, z: nz * def.knock }, { stun: def.stun });
      }
      this.world.setPlayerState(id, { x: c.x, y: att.y, z: c.z, vx: 0, vy: -20, vz: 0, yaw: att.yaw, grounded: false });
      this.emit(HA_FX.bifrost, id, { x: c.x, y: c.y + 26, z: c.z }, c);
    } else if (def.kind === 'missiles') {
      // 4 mísseis: cada um persegue um inimigo diferente à frente (ou voa reto se não houver)
      const foes = this.others(id)
        .map((o) => ({ o, d: Math.hypot(o.st.x - att.x, o.st.z - att.z), dot: ((o.st.x - att.x) * f.x + (o.st.z - att.z) * f.z) / (Math.hypot(o.st.x - att.x, o.st.z - att.z) || 1) }))
        .filter((x) => x.d < def.range && x.dot > 0.25)
        .sort((a, b) => a.d - b.d);
      for (let i = 0; i < 4; i++) {
        const tgt = foes.length ? foes[i % foes.length]!.o : null;
        const from = { x: chest.x + (i - 1.5) * 0.18, y: chest.y + 0.3, z: chest.z };
        if (tgt) {
          const to = { x: tgt.st.x, y: tgt.st.y + HA_CHEST_Y, z: tgt.st.z };
          const hd = Math.hypot(to.x - from.x, to.z - from.z) || 1;
          const wall = this.world.rayCast(from, { x: (to.x - from.x) / hd, y: 0, z: (to.z - from.z) / hd }, hd, id);
          this.emit(HA_FX.missile, id, from, to);
          if (wall === null || wall > hd - 0.8) this.later(6 + i * 5, () => this.hurt(id, s, tgt.tid, tgt.t, def.damage, { x: f.x * def.knock, y: def.knockUp, z: f.z * def.knock }, fx));
        } else {
          this.emit(HA_FX.missile, id, from, { x: from.x + f.x * 18 + (i - 1.5) * 1.2, y: from.y - 0.5, z: from.z + f.z * 18 });
        }
      }
    } else if (def.kind === 'hammer') {
      // ida e volta em linha reta: o martelo acerta quem estiver no caminho nas duas viagens
      const wall = this.world.rayCast(chest, dir, def.range, id);
      const reach = wall === null ? def.range : Math.max(1, wall - 0.4);
      const end = { x: chest.x + dir.x * reach, y: chest.y, z: chest.z + dir.z * reach };
      const sweep = (sign: 1 | -1) => {
        const cur = this.world.playerState(id);
        if (!cur || s.dead > 0) return;
        const o0 = { x: cur.x, y: cur.y + HA_CHEST_Y, z: cur.z };
        for (const o of this.others(id)) {
          const r = haRayToPoint(o0, dir, reach, { x: o.st.x, y: o.st.y + HA_CHEST_Y, z: o.st.z });
          if (r.side > def.radius + 0.4 || r.along < 0) continue;
          this.hurt(id, s, o.tid, o.t, def.damage, { x: -f.x * sign * def.knock, y: def.knockUp, z: -f.z * sign * def.knock }, { ability: true });
        }
      };
      this.emit(HA_FX.hammer, id, chest, end);
      this.later(10, () => sweep(1));
      this.later(34, () => { sweep(-1); const cur = this.world.playerState(id); if (cur) this.emit(HA_FX.hammer, id, end, { x: cur.x, y: cur.y + HA_CHEST_Y, z: cur.z }); });
    } else if (def.kind === 'ricochet') {
      // salta do primeiro inimigo à frente para o mais perto dele, até 3 vezes
      let from: HaVec = chest;
      const hit = new Set<number>();
      for (let n = 0; n < 3; n++) {
        let best: { o: { tid: number; t: Slot; st: HaPlayerState }; d: number } | null = null;
        for (const o of this.others(id)) {
          if (hit.has(o.tid)) continue;
          const p = { x: o.st.x, y: o.st.y + HA_CHEST_Y, z: o.st.z };
          const d = Math.hypot(p.x - from.x, p.z - from.z);
          if (d > (n === 0 ? def.range : def.radius)) continue;
          if (n === 0 && ((p.x - from.x) * f.x + (p.z - from.z) * f.z) / (d || 1) < 0.2) continue;
          if (!best || d < best.d) best = { o, d };
        }
        if (!best) break;
        hit.add(best.o.tid);
        const p = { x: best.o.st.x, y: best.o.st.y + HA_CHEST_Y, z: best.o.st.z };
        this.emit(HA_FX.ricochet, id, from, p);
        const dd = Math.hypot(p.x - from.x, p.z - from.z) || 1;
        this.hurt(id, s, best.o.tid, best.o.t, def.damage, { x: ((p.x - from.x) / dd) * def.knock, y: def.knockUp, z: ((p.z - from.z) / dd) * def.knock }, { slow: def.slow, ability: true });
        from = p;
      }
      if (hit.size === 0) this.emit(HA_FX.ricochet, id, chest, { x: chest.x + dir.x * 12, y: chest.y, z: chest.z + dir.z * 12 });
    } else if (def.kind === 'trap') {
      const c = { x: att.x + f.x * def.range, y: att.y, z: att.z + f.z * def.range };
      this.traps.push({ x: c.x, y: c.y, z: c.z, owner: id, until: this.world.tick + 720 });
      this.emit(HA_FX.trap, id, c, { x: 12, y: 0, z: 0 });
    } else if (def.kind === 'shock') {
      for (const [oid, o] of this.slots) {
        if (o.dead > 0) continue;
        const st = this.world.playerState(oid);
        if (!st) continue;
        const dx = st.x - att.x, dz = st.z - att.z;
        const d = Math.hypot(dx, dz);
        if (d > def.radius + 0.35 || Math.abs(st.y - att.y) > 3) continue;
        if (oid === id || (s.team >= 0 && o.team === s.team)) {
          o.shield = Math.min(60, o.shield + 40);
        } else {
          const nx = d > 0.01 ? dx / d : f.x, nz = d > 0.01 ? dz / d : f.z;
          this.hurt(id, s, oid, o, def.damage, { x: nx * def.knock, y: def.knockUp, z: nz * def.knock }, { stun: 30 });
        }
      }
      this.emit(HA_FX.shock, id, feet, { x: def.radius, y: 0, z: 0 });
    }
  }

  /** Balanço de teia: prende no ponto alto do mapa mais à frente e lança o herói na direção dele. */
  private swing(id: number, s: Slot, att: HaPlayerState, chest: HaVec): boolean {
    const anchors = this.map?.anchors;
    if (!anchors?.length) return false;
    const f = haForward(att.yaw);
    let best: HaVec | null = null, bestScore = -1e9;
    for (const a of anchors) {
      const dx = a.x - att.x, dy = a.y - chest.y, dz = a.z - att.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 6 || d > 52 || dy < 2) continue;
      const flat = Math.hypot(dx, dz) || 1;
      const dot = (f.x * dx + f.z * dz) / flat;
      if (dot < 0.25) continue;
      const score = dot * 10 - d * 0.1;
      if (score > bestScore) { bestScore = score; best = a; }
    }
    if (!best) return false;
    const dx = best.x - chest.x, dy = best.y - chest.y, dz = best.z - chest.z;
    const d = Math.hypot(dx, dy, dz);
    const pw = Math.min(26, 11 + d * 0.4);
    this.world.knock(id, { x: (dx / d) * pw, y: (dy / d) * pw * 0.8 + 4, z: (dz / d) * pw });
    this.emit(HA_FX.swing, id, chest, best);
    s.boostT = 120;
    return true;
  }

  /** Um pulso do Unibeam: o feixe segue a mira do dono e acerta todos na linha até a parede. */
  private beamPulse(id: number, s: Slot): void {
    const att = this.world.playerState(id);
    const def = haKit(s.kit).ult;
    if (!att) return;
    const f = haForward(att.yaw);
    const chest = { x: att.x, y: att.y + HA_CHEST_Y, z: att.z };
    const dir = { x: f.x, y: 0, z: f.z };
    const wall = this.world.rayCast(chest, dir, def.range, id);
    const len = wall ?? def.range;
    for (const o of this.others(id)) {
      const r = haRayToPoint(chest, dir, len, { x: o.st.x, y: o.st.y + HA_CHEST_Y, z: o.st.z });
      if (r.side > def.radius + 0.35 || r.along < 0.2) continue;
      this.hurt(id, s, o.tid, o.t, def.damage, { x: f.x * def.knock, y: def.knockUp, z: f.z * def.knock }, { ability: true });
    }
    this.emit(HA_FX.unibeam, id, chest, { x: chest.x + dir.x * len, y: chest.y, z: chest.z + dir.z * len });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // tick por herói
  // ---------------------------------------------------------------------------------------------------------------

  /** Velocidade que o herói deve ter agora (classe, lentidão, bônus e Unibeam). */
  private speedFor(s: Slot): number {
    let k = haKit(s.kit).speed;
    if (s.slowT > 0) k *= s.slowK;
    if (s.boostT > 0) k *= 1.15;
    if (s.beamT > 0) k *= 0.4;
    return k;
  }

  private respawn(id: number, s: Slot): void {
    const sp = this.mode && this.map && !s.dummy ? this.spawnPoint(s.team, id) : s.spawn;
    const yaw = this.mode && this.map && !s.dummy ? Math.atan2(-sp.x, sp.z) : s.spawnYaw;
    this.world.setPlayerState(id, { x: sp.x, y: sp.y, z: sp.z, vx: 0, vy: 0, vz: 0, yaw, grounded: false });
    s.hp = s.maxHp;
    s.act = HA_ACT.none;
    s.cdA = [0, 0, 0]; s.cdS = 0;
    s.dead = 0;
    s.stunT = 0; s.slowT = 0; s.boostT = 0; s.guard = 0; s.parryT = 0; s.beamT = 0;
    if (s.dummy?.kind === 'tank') s.shield = 800;
  }

  /** Passivas que rodam todo tick: Propulsão tática (Armadura) e Sentido Aranha (Tecelão). */
  private passiveTick(id: number, s: Slot): void {
    if (s.dead > 0) { s.sense = 0; return; }
    if (s.kit === 0) {
      // no ar a energia recarrega bem mais rápido: um tick extra de recarga a cada 5 (cerca de 60% a mais)
      if (this.world.tick % 5 < 3) {
        const st = this.world.playerState(id);
        if (st && !st.grounded) {
          if (s.cdA[0] > 0) s.cdA[0]--;
          if (s.cdA[1] > 0) s.cdA[1]--;
          if (s.cdA[2] > 0) s.cdA[2]--;
          if (s.cdS > 0) s.cdS--;
        }
      }
    } else if (s.kit === 1) {
      if (s.sense > 0) s.sense--;
      const me = this.world.playerState(id);
      if (me && this.world.tick % 3 === 0) {
        const f = haForward(me.yaw);
        for (const o of this.others(id)) {
          if (o.t.hitIn === 0 && o.t.castIn === 0 && o.t.beamT === 0) continue;
          const dx = o.st.x - me.x, dz = o.st.z - me.z, d = Math.hypot(dx, dz);
          if (d > 16 || d < 0.01) continue;
          if ((f.x * dx + f.z * dz) / d < -0.2) s.sense = 30; // quem ataca está atrás
        }
      }
    }
  }

  private combatTick(id: number, s: Slot): void {
    const tick = this.world.tick;
    if (s.cd > 0) s.cd--;
    if (s.cdA[0] > 0) s.cdA[0]--;
    if (s.cdA[1] > 0) s.cdA[1]--;
    if (s.cdA[2] > 0) s.cdA[2]--;
    if (s.cdS > 0) s.cdS--;
    if (s.guard > 0) s.guard--;
    if (s.parryT > 0) s.parryT--;
    if (s.chargeT > 0 && --s.chargeT === 0) s.charge = 0;
    this.passiveTick(id, s);
    if (s.stunT > 0 && --s.stunT === 0 && s.act === HA_ACT.stun) s.act = HA_ACT.none;
    if (s.slowT > 0) s.slowT--;
    if (s.boostT > 0) s.boostT--;
    if (s.stackT > 0 && --s.stackT === 0) s.stacks = 0;
    if (s.stunT > 0 && s.dead === 0) { s.act = HA_ACT.stun; s.actLeft = 2; }
    if (s.hitIn > 0 && --s.hitIn === 0) this.resolvePunch(id, s);
    if (s.castIn > 0 && --s.castIn === 0) this.resolveCast(id, s);
    if (s.beamT > 0) {
      s.beamT--;
      if (s.beamT % 6 === 0 && s.dead === 0) this.beamPulse(id, s);
    }
    // carga da Ultimate pelo tempo (no treino fica sempre cheia) e regeneração do escudo do Bastião fora de combate
    if (s.dead === 0 && !s.dummy && !s.foe) s.ult = this.mode?.kind === 'training' ? HA_ULT.max : Math.min(HA_ULT.max, s.ult + HA_ULT.perTick);
    if (s.kit === 2 && s.dead === 0 && tick - s.lastHurt > 240 && s.shield < 30) s.shield = Math.min(30, s.shield + 0.15);
    if (s.dummy?.kind === 'tank' && s.dead === 0 && tick - s.lastHurt > 180 && s.shield < 800) s.shield = Math.min(800, s.shield + 6);
    if (s.dummy) { while (s.log.length && tick - s.log[0]![0] > 300) s.log.shift(); }
    // vazio: quem cai da ponte morre (o último que o acertou leva o abate)
    if (s.dead === 0) {
      const st = this.world.playerState(id);
      if (st && this.map && st.y < this.map.voidY) {
        const by = tick - s.lastHurt < 300 ? s.lastAtt : -1;
        this.kill(by, by >= 0 ? this.slots.get(by) ?? null : null, id, s);
        s.hp = 0;
      }
    }
    // jump pads do mapa lançam quem pisa neles
    if (this.map?.pads.length && s.dead === 0) {
      const st = this.world.playerState(id);
      if (st) for (const pd of this.map.pads) if (Math.hypot(st.x - pd.c.x, st.z - pd.c.z) <= pd.r && st.y - pd.c.y < 0.7 && st.vy < pd.v * 0.5) { this.world.knock(id, { x: 0, y: pd.v - st.vy, z: 0 }); break; }
    }
    // velocidade com os status
    const sp = this.speedFor(s);
    if (Math.abs(sp - s.speedNow) > 1e-6) { s.speedNow = sp; this.world.setSpeed(id, sp); }
    if (s.dead > 0) {
      if (s.dead < HA_DEAD_FOR_NOW / 2 && --s.dead === 0) this.respawn(id, s);
      if (s.foe && s.gone > 0 && --s.gone === 0) this.pendingRemove.push(id);
    } else if (s.actLeft > 0 && --s.actLeft === 0 && s.stunT === 0) s.act = HA_ACT.none;
  }

  private readonly pendingRemove: number[] = [];

  // ---------------------------------------------------------------------------------------------------------------
  // regras dos modos
  // ---------------------------------------------------------------------------------------------------------------

  private teamAlive(team: number): number {
    let n = 0;
    for (const s of this.slots.values()) if (s.team === team && !s.foe && !s.dummy && s.dead === 0) n++;
    return n;
  }

  private teamCount(team: number): number {
    let n = 0;
    for (const s of this.slots.values()) if (s.team === team && !s.foe && !s.dummy) n++;
    return n;
  }

  /** Duelo e arena: melhor de 5, rodadas de 90 s e zona de morte súbita no centro. */
  private stepRounds(): void {
    const m = this.map;
    if (!m || this.over !== null || this.teamCount(0) === 0 || this.teamCount(1) === 0) return;
    const r = this.rd;
    if (r.ph === 1) {
      if (--r.left <= 0) {
        // próxima rodada: todos voltam, vida cheia, ao ponto de nascimento
        r.n++;
        r.ph = 0;
        r.left = HA_ROUNDS.seconds * 60;
        r.zr = m.radius;
        for (const [id, s] of this.slots) { s.dead = 0; this.respawn(id, s); }
      }
      return;
    }
    if (r.ph === 0 && --r.left <= 0) {
      r.ph = 2;
      r.zoneAt = this.world.tick;
    }
    if (r.ph === 2) {
      const k = Math.min(1, (this.world.tick - r.zoneAt) / (HA_ROUNDS.zoneSeconds * 60));
      r.zr = m.radius + (HA_ROUNDS.zoneMin - m.radius) * k;
      for (const [id, s] of this.slots) {
        if (s.dead > 0) continue;
        const st = this.world.playerState(id);
        if (st && Math.hypot(st.x, st.z) > r.zr) {
          s.hp = Math.max(0, s.hp - HA_ROUNDS.zoneDps / 60);
          if (s.hp <= 0) this.kill(-1, null, id, s);
        }
      }
    }
    const a0 = this.teamAlive(0), a1 = this.teamAlive(1);
    if (a0 > 0 && a1 > 0) return;
    // acabou a rodada
    if (a0 > 0) r.w[0]++;
    else if (a1 > 0) r.w[1]++;
    r.ph = 1;
    r.left = HA_ROUNDS.between;
    if (r.w[0] >= HA_ROUNDS.wins) this.endByTeam(0);
    else if (r.w[1] >= HA_ROUNDS.wins) this.endByTeam(1);
  }

  /** Dominação: a zona sobe a barra do time que está sozinho nela; disputa trava; prorrogação enquanto houver inimigo. */
  private stepHill(): void {
    const pt = this.map?.point;
    if (!pt || this.over !== null) return;
    const h = this.hill;
    const n: [number, number] = [0, 0];
    for (const [id, s] of this.slots) {
      if (s.dead > 0 || s.team < 0 || s.foe || s.dummy) continue;
      const st = this.world.playerState(id);
      if (st && Math.hypot(st.x - pt.c.x, st.z - pt.c.z) <= pt.r && Math.abs(st.y - pt.c.y) < 3.4) n[s.team === 0 ? 0 : 1]++;
    }
    h.n = n;
    h.contested = n[0] > 0 && n[1] > 0;
    if (!h.contested && (n[0] > 0 || n[1] > 0)) {
      const t = n[0] > 0 ? 0 : 1, o = 1 - t;
      const gain = HA_HILL.rate * (1 + HA_HILL.extra * (n[t] - 1));
      if (h.p[o]! > 0) h.p[o] = Math.max(0, h.p[o]! - gain * 1.5);
      else h.p[t] = Math.min(100, h.p[t]! + gain);
    }
    h.owner = h.p[0] === h.p[1] ? -1 : h.p[0] > h.p[1] ? 0 : 1;
    const full = h.p[0] >= 100 ? 0 : h.p[1] >= 100 ? 1 : -1;
    const timeUp = h.endTick > 0 && this.world.tick >= h.endTick;
    const lead = full >= 0 ? full : timeUp ? h.owner : -1;
    h.ot = lead >= 0 && h.contested;
    if (lead >= 0 && !h.contested && n[1 - lead] === 0) this.endByTeam(lead);
    else if (timeUp && h.owner < 0 && !h.contested) this.endByTeam(-1);
  }

  /** Orbs de cura e de carga de Ultimate: pegou, some e volta depois. */
  private stepOrbs(): void {
    for (const o of this.orbs) {
      if (o.back > 0) { o.back--; continue; }
      for (const [id, s] of this.slots) {
        if (s.dead > 0 || s.foe || s.dummy) continue;
        const st = this.world.playerState(id);
        if (!st || Math.hypot(st.x - o.c.x, st.z - o.c.z) > HA_ORB.radius || Math.abs(st.y + 0.9 - o.c.y) > 2.4) continue;
        if (o.type === 0 && s.hp >= s.maxHp) continue;
        if (o.type === 0) s.hp = Math.min(s.maxHp, s.hp + HA_ORB.heal);
        else s.ult = Math.min(HA_ULT.max, s.ult + HA_ORB.ult);
        o.back = HA_ORB.respawn;
        this.emit(HA_FX.orb, id, { x: o.c.x, y: o.c.y, z: o.c.z }, { x: o.type, y: 0, z: 0 });
        break;
      }
    }
  }

  // ---- horda ----

  private hordeKill(boss: boolean): void {
    const h = this.horde;
    h.combo = h.comboT > 0 ? h.combo + 1 : 1;
    h.comboT = HA_HORDE.combatWindow;
    h.best = Math.max(h.best, h.combo);
    h.score += Math.round((boss ? 1000 : 100) * Math.min(1 + (h.combo - 1) * 0.25, 5));
  }

  private foesAlive(): number {
    let n = 0;
    for (const s of this.slots.values()) if (s.foe && s.dead === 0) n++;
    return n;
  }

  private spawnFoe(boss: boolean): void {
    const m = this.map;
    if (!m) return;
    const h = this.horde;
    const portal = m.portals[h.portal++ % m.portals.length]!;
    const id = FOE_BASE + (++this.foeSeq % 90);
    if (this.slots.has(id)) return;
    const kit = boss ? (h.wave % 2 === 0 ? 2 : 3) : [0, 1, 3, 1][this.foeSeq % 4]!;
    const level: HaBotLevel = boss || h.wave >= 6 ? 2 : h.wave >= 3 ? 1 : 0;
    const hpMul = boss ? 3.5 + h.wave * 0.25 : 0.55 + h.wave * 0.07;
    const powMul = boss ? 1.3 : 0.45 + h.wave * 0.04;
    this.enterRaw(id, portal, Math.atan2(-portal.x, portal.z), kit, 1, { foe: true, boss, hpMul, powMul });
    this.bots.set(id, { brain: new HaBot(level, id * 7919 + kit * 104729 + level + h.wave), seq: 0 });
  }

  private stepHorde(): void {
    const h = this.horde;
    if (this.over !== null) return;
    if (h.comboT > 0 && --h.comboT === 0) h.combo = 0;
    // todas as pessoas mortas ao mesmo tempo: acabou
    let humans = 0, alive = 0;
    for (const s of this.slots.values()) if (!s.foe && !s.dummy) { humans++; if (s.dead === 0) alive++; }
    if (humans > 0 && alive === 0) { this.over = -1; return; }
    const foes = this.foesAlive();
    if (h.toSpawn === 0 && foes === 0) {
      if (h.gap > 0) { h.gap--; return; }
      h.wave++;
      h.boss = h.wave % HA_HORDE.bossEvery === 0;
      h.toSpawn = Math.min(26, 3 + h.wave * 2) + (h.boss ? 1 : 0);
      h.spawnIn = 0;
      h.gap = HA_HORDE.gap;
      // entre ondas todo mundo volta com um pouco de vida
      for (const [id, s] of this.slots) {
        if (s.foe || s.dummy) continue;
        if (s.dead > 0) { s.dead = 0; this.respawn(id, s); }
        s.hp = Math.min(s.maxHp, s.hp + s.maxHp * 0.3);
      }
    }
    if (h.toSpawn > 0 && foes < HA_HORDE.maxAlive && --h.spawnIn <= 0) {
      this.spawnFoe(h.boss && h.toSpawn === 1);
      h.toSpawn--;
      h.spawnIn = 40;
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // tick e quadro
  // ---------------------------------------------------------------------------------------------------------------

  /** Um passo de 1/60 s para todos. */
  /** Executa `fn` daqui a `ticks` ticks (acerto do míssil, volta do martelo). */
  private later(ticks: number, fn: () => void): void {
    this.delayed.push({ at: this.world.tick + ticks, fn });
  }

  /** Armadilhas de teia no chão e ações adiadas. */
  private tickExtras(): void {
    const now = this.world.tick;
    for (let i = this.delayed.length - 1; i >= 0; i--) {
      const d = this.delayed[i]!;
      if (d.at > now) continue;
      this.delayed.splice(i, 1);
      if (this.over === null) d.fn();
    }
    for (let i = this.traps.length - 1; i >= 0; i--) {
      const tr = this.traps[i]!;
      if (tr.until <= now) { this.traps.splice(i, 1); continue; }
      const ownerSlot = this.slots.get(tr.owner);
      if (!ownerSlot) { this.traps.splice(i, 1); continue; }
      const def = haKit(ownerSlot.kit).special;
      for (const o of this.others(tr.owner)) {
        if (Math.hypot(o.st.x - tr.x, o.st.z - tr.z) > def.radius || Math.abs(o.st.y - tr.y) > 2) continue;
        this.hurt(tr.owner, ownerSlot, o.tid, o.t, 6, { x: 0, y: 2, z: 0 }, { slow: def.slow, stun: def.stun, ability: true });
        this.emit(HA_FX.trap, tr.owner, { x: tr.x, y: tr.y, z: tr.z }, { x: -1, y: 0, z: 0 });
        this.emit(HA_FX.web, tr.owner, { x: tr.x, y: tr.y + 0.4, z: tr.z }, { x: o.st.x, y: o.st.y + HA_CHEST_Y, z: o.st.z });
        this.traps.splice(i, 1);
        break;
      }
    }
  }

  tick(): void {
    this.tickExtras();
    this.feedBots();
    for (const [id, s] of this.slots) {
      const next = s.queue.shift();
      if (next) {
        this.consume(id, s, next);
        if (s.credit > 0 && s.queue.length > 0) {
          s.credit--;
          this.consume(id, s, s.queue.shift()!);
        }
      } else if (s.last && s.starved < HA_HOLD_TICKS) {
        s.starved++;
        s.owed++;
        // repetir a última entrada nunca repete o soco
        const stop = s.dead > 0 || s.stunT > 0;
        this.world.movePlayer(id, stop ? { ...s.last, mx: 0, mz: 0, jump: false, atk: false, ab: 0 } : { ...s.last, atk: false, ab: 0 });
      } else {
        const st = this.world.playerState(id);
        s.credit = Math.min(s.credit + 1, HA_CREDIT_MAX);
        this.world.movePlayer(id, { seq: s.ack, mx: 0, mz: 0, yaw: st?.yaw ?? 0, jump: false });
      }
    }
    for (const [id, s] of this.slots) this.combatTick(id, s);
    for (const id of this.pendingRemove.splice(0)) this.leave(id);
    const k = this.mode?.kind;
    if (k === 'rounds') this.stepRounds();
    else if (k === 'hill') this.stepHill();
    else if (k === 'horde') this.stepHorde();
    if (k === 'ffa' || k === 'horde') this.stepOrbs();
    this.checkOver();
    while (this.events.length && this.world.tick - this.events[0]!.tick > HA_EVENT_TICKS) this.events.shift();
    this.world.step();
  }

  private modeView(): HaModeView | null {
    const m = this.mode;
    if (!m) return null;
    const v: HaModeView = { k: m.kind };
    if (m.kind === 'rounds') v.rd = { w: [...this.rd.w], n: this.rd.n, ph: this.rd.ph, left: this.rd.left, zr: Math.round(this.rd.zr * 10) / 10 };
    if (m.kind === 'hill' && this.map?.point) {
      const h = this.hill;
      v.hp = { p: [Math.round(h.p[0] * 10) / 10, Math.round(h.p[1] * 10) / 10], owner: h.owner, contested: h.contested, ot: h.ot, n: [...h.n], c: this.map.point.c, r: this.map.point.r };
    }
    if (this.orbs.length) v.orbs = this.orbs.map((o) => [o.c.x, o.c.y, o.c.z, o.type, o.back === 0 ? 1 : 0]);
    if (m.kind === 'horde') {
      const h = this.horde;
      v.wv = { n: h.wave, alive: this.foesAlive() + h.toSpawn, score: h.score, combo: h.combo, best: h.best, boss: h.boss && h.toSpawn + this.foesAlive() > 0, gap: h.toSpawn === 0 && this.foesAlive() === 0 ? h.gap : 0, left: h.comboT };
    }
    if (m.kind === 'training') {
      const tick = this.world.tick;
      v.dm = [];
      for (const [id, s] of this.slots) {
        if (!s.dummy) continue;
        let sum = 0;
        for (const [t, d] of s.log) if (tick - t <= 300) sum += d;
        v.dm.push([id, Math.round((sum / 5) * 10) / 10, Math.round(s.dmgTotal), s.maxHp]);
      }
    }
    if (this.winTeam >= 0) v.wt = this.winTeam;
    return v;
  }

  frame(): HaFrame {
    const acks: Record<number, number> = {};
    for (const [id, s] of this.slots) acks[id] = s.ack + s.owed;
    const combat: Record<number, HaCombatView> = {};
    for (const [id, s] of this.slots) {
      const st = (s.slowT > 0 ? 1 : 0) | (s.stunT > 0 ? 2 : 0) | (s.boostT > 0 ? 4 : 0) | (s.beamT > 0 ? 8 : 0) | (s.dummy ? 16 : 0) | (s.foe ? 32 : 0) | (s.boss ? 64 : 0) | (s.sense > 0 ? 128 : 0) | (Math.min(3, s.charge) << 8);
      combat[id] = {
        hp: s.hp, act: s.act, kills: s.kills, guard: s.guard > 0, cd: [s.cdA[0], s.cdA[1], s.cdA[2], s.cdS],
        ult: Math.floor(s.ult), team: s.team, kit: s.kit, shield: Math.round(s.shield), maxHp: s.maxHp, st,
      };
    }
    let left = this.rules && this.rules.endTick > 0 ? Math.max(0, this.rules.endTick - this.world.tick) : -1;
    if (this.mode?.kind === 'rounds') left = Math.max(0, this.rd.left);
    return { over: this.over, left, snap: this.world.snapshot(), acks, combat, events: [...this.events], mode: this.modeView() };
  }
}
