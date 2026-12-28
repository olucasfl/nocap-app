import { colorGame, type ColorSettings, type Hsb, type TimeSettings } from '@nocap/games';
import { isGuestId, nickKey } from './guest-nick';
import { RoomChat, type ChatMessage } from './chat';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 12;
export const REVEAL_MS = 12_000;
/** Folga depois do tempo de exibição, para o app terminar a animação antes do recriar. */
export const SHOW_GRACE_MS = 800;

export interface RoomSettings extends ColorSettings {
  /** Tempo máximo para recriar a cor. */
  pickMs: number;
}

export const DEFAULT_SETTINGS: RoomSettings = { rounds: 5, showMs: 3000, pickMs: 30_000 };

/** Regras do Tempo na sala: a mesma faixa do clássico, o host escolhe rodadas e "sem estourar". */
export type TimeRoomSettings = TimeSettings;

export const DEFAULT_TIME_SETTINGS: TimeRoomSettings = {
  rounds: 3,
  minMs: 1000,
  maxMs: 18_000,
  noOvershoot: false,
  mix: 'alternate',
};

/** O Intruso: a Cor mais votação. `impostors` é o pedido do host (a sala limita pelo tamanho). */
export interface ImpostorRoomSettings extends RoomSettings {
  voteMs: number;
  impostors: number;
  /** Voto anônimo: a revelação mostra só quantos votos cada um recebeu. */
  anonymous: boolean;
}

/** A Corrida do Ecooo: só o número de rodadas (vem do modo). */
export interface EcoRoomSettings {
  rounds: number;
}

/** Atravessa! em sala: rodadas do Infinito (1 a 10; 1 no Checkpoint) e o tamanho do mapa do Checkpoint. */
export interface AtravessaRoomSettings {
  rounds: number;
  size: 'pequeno' | 'medio' | 'grande' | 'gigante';
}

export type AnySettings =
  RoomSettings | TimeRoomSettings | ImpostorRoomSettings | EcoRoomSettings | AtravessaRoomSettings;

/**
 * `play` é a fase de resposta do Tempo (cada um começa e para o seu relógio); `vote` é a votação
 * do Intruso.
 */
export type Phase =
  | 'lobby'
  | 'intro'
  | 'micro'
  | 'ranking'
  | 'tutorial'
  | 'big'
  | 'create'
  | 'show'
  | 'pick'
  | 'play'
  | 'vote'
  | 'reveal'
  | 'final';

/** Códigos estáveis dos erros de regra da sala: o app decide o que fazer por eles, sem depender do texto (pt-BR, pode mudar). */
export type RoomErrorCode =
  | 'NEED_PLAYERS'
  | 'NOT_READY'
  | 'NOT_HOST'
  | 'ROOM_FULL'
  | 'GAME_STARTED'
  | 'ROOM_CLOSED'
  | 'NEED_ACCOUNT'
  | 'KICKED'
  | 'NOT_IN_ROOM'
  | 'SPECTATORS_FULL'
  | 'OFFLINE_TARGET'
  | 'INVALID'
  | 'GENERIC';

const CODE_RULES: [RegExp, RoomErrorCode][] = [
  [/São precisas|pessoas para começar/i, 'NEED_PLAYERS'],
  [/marcar "pronto"|marcar pronto/i, 'NOT_READY'],
  [/Só o líder|Só quem criou|líder escolhe/i, 'NOT_HOST'],
  [/muita gente assistindo/i, 'SPECTATORS_FULL'],
  [/está cheia|lotada/i, 'ROOM_FULL'],
  [/já começou/i, 'GAME_STARTED'],
  [/encerrada|fechada/i, 'ROOM_CLOSED'],
  [/precisa de (uma )?conta|Crie uma conta/i, 'NEED_ACCOUNT'],
  [/tirou você|expuls/i, 'KICKED'],
  [/não está na sala/i, 'NOT_IN_ROOM'],
  [/sem conexão/i, 'OFFLINE_TARGET'],
  [/inválid/i, 'INVALID'],
];

/** O código de uma mensagem de regra; os erros sem código próprio caem aqui. */
export function roomErrorCodeOf(message: string): RoomErrorCode {
  for (const [re, code] of CODE_RULES) if (re.test(message)) return code;
  return 'GENERIC';
}

export class RoomError extends Error {
  readonly code: RoomErrorCode;
  constructor(message: string, code?: RoomErrorCode) {
    super(message);
    this.code = code ?? roomErrorCodeOf(message);
  }
}

/** Quanto dura a contagem de volta depois de despausar. */
export const PAUSE_COUNTDOWN_MS = 3000;

interface Member {
  id: string;
  username: string;
  connected: boolean;
  ready: boolean;
  joinedAt: number;
}

interface RoundAnswer {
  /** Cor: o HSB travado. Tempo: a duração em ms medida pelo servidor. */
  answer: Hsb | number;
  /** 0 a 10, 1 casa. */
  score: number;
}

export interface EngineOptions {
  code: string;
  now: () => number;
  newSeed: () => string;
  maxPlayers?: number;
}

export interface FinalRow {
  userId: string;
  username: string;
  /** Soma das notas em décimos. */
  totalTenths: number;
  placement: number;
  /** Respostas por rodada (null = não respondeu). */
  answers: (Hsb | number | null)[];
}

/**
 * Regras da sala da Cor, sem rede nem relógio próprio: o Colyseus só entrega eventos e chama
 * `tick`. Tudo que importa (quem manda, quando avança, nota) é decidido aqui e é testável.
 */
/** Quantas pessoas podem assistir uma sala ao mesmo tempo. */
export const SPECTATORS_MAX = 16;

export class ColorRoomEngine {
  readonly code: string;
  protected readonly now: () => number;
  protected readonly newSeed: () => string;
  protected readonly maxPlayers: number;
  /** Qual jogo esta sala joga; o `TimeRoomEngine` troca. */
  readonly game:
    | 'color'
    | 'time'
    | 'impostor'
    | 'eco'
    | 'atravessa'
    | 'desmorona'
    | 'foxgp'
    | 'golf'
    | 'bola'
    | 'pingpong'
    | 'foxshot'
    | 'heroarena'
    | 'foxcap' = 'color';
  /** Menos gente que isto não joga (o Intruso precisa de 3 para votar). */
  protected readonly minPlayers: number = MIN_PLAYERS;
  /** Salvar o pódio como partida de sala (o Intruso não salva). */
  readonly persistable: boolean = true;
  /** Fase em que as pessoas respondem (a Cor trava um HSB; o Tempo, um relógio). */
  protected readonly answerPhase: Phase = 'pick';

  /** Sala de jogos trocáveis (Fox Cap!): o líder escolhe e troca o jogo no lobby (spec 049). */
  flex = false;

  protected members = new Map<string, Member>();
  protected hostId: string | null = null;
  protected settings: AnySettings = { ...DEFAULT_SETTINGS };
  /** Modo da sala (Cor: classic, flash, blind; Tempo: classic, strict, sequence). */
  protected mode = 'classic';
  /** Modos que o host pode escolher nesta sala. */
  protected readonly modes: readonly string[] = ['classic', 'flash', 'blind'];

  protected phase: Phase = 'lobby';
  protected seed = '';
  protected roundIndex = 0;
  protected phaseEndsAt: number | null = null;
  /** `rounds[i][memberId]` */
  protected rounds: Record<string, RoundAnswer>[] = [];
  protected locked = new Set<string>();
  /** No pódio: quem votou "jogar de novo". Quem não quer sai da sala. */
  protected rematchVotes = new Set<string>();
  /** O líder chamou todo mundo para jogar de novo com os mesmos (quem ainda não votou vê o convite). */
  protected rematchCalledBy: string | null = null;
  /** Quem topou a revanche: entra no lobby já "pronto" (sem apertar de novo, mesmo que o host mude as regras). */
  protected committed = new Set<string>();

  /** Conversa da sala (spec 014): só em memória. */
  chat: RoomChat;

  /** Quem está assistindo (spec 091, item 12): não ocupa vaga, não pontua e não age; vê o que a sala mostra a todos. */
  protected spectators = new Map<string, { id: string; username: string; joinedAt: number }>();

  /** Quem o líder tirou da sala (id → apelido): não volta com o mesmo código até o líder convidar de novo (spec 091). */
  protected banned = new Map<string, string>();
  /** Avisos da própria sala (entrou, saiu, novo líder) esperando para ir ao chat de todos; a sala esvazia a fila. */
  private pendingNotices: string[] = [];

  constructor(opts: EngineOptions) {
    this.code = opts.code;
    this.now = opts.now;
    this.chat = new RoomChat(opts.now);
    this.newSeed = opts.newSeed;
    this.maxPlayers = opts.maxPlayers ?? MAX_PLAYERS;
  }

  // ---- pessoas ----

  /** Entrar (ou voltar, se o id já existe). Só se entra novo no lobby. */
  join(id: string, username: string) {
    const existing = this.members.get(id);
    if (existing) {
      existing.connected = true;
      existing.username = username;
      this.ensureHost();
      return;
    }
    if (this.banned.has(id)) throw new RoomError('O líder tirou você desta sala');
    if (this.phase !== 'lobby') throw new RoomError('A partida já começou');
    if (this.members.size >= this.maxPlayers) throw new RoomError('A sala está cheia');
    // quem assistia e agora entra para jogar (no lobby) deixa de ser espectador
    this.spectators.delete(id);
    this.members.set(id, { id, username, connected: true, ready: false, joinedAt: this.now() });
    this.ensureHost();
    this.notice(`${username} entrou na sala.`);
  }

  /** Entra assistindo, em qualquer fase (a sala cheia ou em andamento também). */
  joinSpectator(id: string, username: string) {
    if (this.members.has(id)) throw new RoomError('Você já está jogando nesta sala');
    if (this.banned.has(id)) throw new RoomError('O líder tirou você desta sala');
    const had = this.spectators.has(id);
    if (!had && this.spectators.size >= SPECTATORS_MAX) throw new RoomError('Já tem muita gente assistindo esta sala');
    this.spectators.set(id, { id, username, joinedAt: this.spectators.get(id)?.joinedAt ?? this.now() });
    if (!had) this.notice(`${username} está assistindo.`);
  }

  leaveSpectator(id: string) {
    this.spectators.delete(id);
    this.chat.forget(id);
  }

  isSpectator(id: string) {
    return this.spectators.has(id);
  }

  spectatorName(id: string): string | undefined {
    return this.spectators.get(id)?.username;
  }

  /** Um aviso da sala para o chat de todos (a sala do Colyseus esvazia a fila com `takeNotices`). */
  protected notice(text: string) {
    this.pendingNotices.push(text);
  }

  takeNotices(): string[] {
    const out = this.pendingNotices;
    this.pendingNotices = [];
    return out;
  }

  /** Quem foi tirado por último, por apelido (para o líder convidar de novo). */
  isBanned(id: string) {
    return this.banned.has(id);
  }

  /** O líder convidou a pessoa de novo: ela pode voltar. */
  unbanByName(username: string) {
    const key = username.toLowerCase();
    for (const [id, name] of this.banned) if (name.toLowerCase() === key) this.banned.delete(id);
  }

  /** Caiu a conexão (pode voltar). Se era o host, outra pessoa assume. */
  disconnect(id: string) {
    const m = this.members.get(id);
    if (!m) return;
    m.connected = false;
    m.ready = false;
    this.ensureHost();
    this.maybeAdvanceFromPick();
    this.checkRematch();
  }

  /** Apelido de quem está (ou estava) na sala. */
  nameOf(id: string): string | undefined {
    return this.members.get(id)?.username;
  }

  /** Saiu de vez (ou foi expulso, ou a reconexão expirou). */
  leave(id: string) {
    this.members.delete(id);
    this.locked.delete(id);
    this.rematchVotes.delete(id);
    this.committed.delete(id);
    this.chat.forget(id);
    this.ensureHost();
    this.maybeAdvanceFromPick();
    this.checkRematch();
    // Sozinho no meio de uma partida não há o que disputar: volta ao lobby.
    if (this.phase !== 'lobby' && this.phase !== 'final' && this.members.size < this.minPlayers) {
      this.reset();
    }
  }

  /** O host é sempre alguém conectado; sem ninguém conectado, ninguém. */
  protected ensureHost() {
    const current = this.hostId ? this.members.get(this.hostId) : undefined;
    if (current?.connected) return;
    const next = [...this.members.values()]
      .filter((m) => m.connected)
      .sort((a, b) => a.joinedAt - b.joinedAt)[0];
    const before = this.hostId;
    this.hostId = next?.id ?? null;
    if (next && before && before !== next.id) this.notice(`${next.username} agora é líder.`);
  }

  /** O líder passa a liderança para outra pessoa conectada (spec 091, item 14). */
  transferHost(id: string, targetId: string) {
    this.requireHost(id);
    if (targetId === id) throw new RoomError('Você já é o líder');
    const target = this.members.get(targetId);
    if (!target) throw new RoomError('Essa pessoa não está na sala');
    if (!target.connected) throw new RoomError('Essa pessoa está sem conexão. Escolha quem está online');
    this.hostId = targetId;
    this.notice(`${target.username} agora é líder.`);
  }

  /** Modo guardado no histórico quando não é `room` (Intruso e Siga o Líder têm o seu). */
  get historyMode(): string | undefined {
    return undefined;
  }

  isHost(id: string) {
    return id === this.hostId;
  }

  /**
   * Troca de motor no lobby (Ecooo: Corrida ↔ Siga o Líder): leva as pessoas, o líder e o chat.
   * Todo mundo volta a "não pronto", porque as regras mudaram.
   */
  adoptFrom(other: ColorRoomEngine) {
    this.members = other.members;
    this.hostId = other.hostId;
    this.chat = other.chat;
    this.flex = other.flex;
    for (const m of this.members.values()) m.ready = false;
  }

  get isEmpty() {
    return this.members.size === 0;
  }

  get hasConnected() {
    return [...this.members.values()].some((m) => m.connected);
  }

  /** Já tem alguém com este nome na sala (sem contar acento, maiúscula nem separadores)? */
  hasName(name: string) {
    const key = nickKey(name);
    return [...this.members.values()].some((m) => nickKey(m.username) === key);
  }

  has(id: string) {
    return this.members.has(id);
  }

  /** A conta está na sala e com conexão ativa (fora do período de espera por reconexão). */
  isConnected(id: string) {
    return this.members.get(id)?.connected === true;
  }

  get memberCount() {
    return this.members.size;
  }

  get capacity() {
    return this.maxPlayers;
  }

  get hostName(): string | null {
    return (this.hostId && this.members.get(this.hostId)?.username) || null;
  }

  // ---- pausa (só o líder; Fut Fox, Desmorona!, Atravessa! e Ping Fox!) ----

  /** Pausa em curso: `at` = hora (da sala) em que parou, `resumeAt` = fim da contagem de volta (3 s). */
  private pauseAt: number | null = null;
  private pauseResumeAt: number | null = null;
  /** Quanto tempo a partida atual ficou pausada, somado (o relógio do jogo = hora da sala menos isto). */
  private pausedTotal = 0;

  /** O jogo desta sala sabe pausar? (os motores com partida em tempo real ligam.) */
  protected pausable(): boolean {
    return false;
  }

  get paused(): boolean {
    return this.pauseAt !== null;
  }

  /** O relógio do jogo: a hora da sala sem os tempos de pausa (congela enquanto pausado). */
  protected gnow(): number {
    return (this.pauseAt ?? this.now()) - this.pausedTotal;
  }

  /** Nova partida (ou rodada): zera a pausa. */
  protected resetPause() {
    this.pauseAt = null;
    this.pauseResumeAt = null;
    this.pausedTotal = 0;
  }

  pauseGame(id: string) {
    this.requireHost(id);
    this.requirePhase('play');
    if (!this.pausable()) throw new RoomError('Este jogo não pausa');
    if (this.pauseAt !== null) return;
    this.pauseAt = this.now();
    this.pauseResumeAt = null;
  }

  /** Despausa: o jogo volta depois de uma contagem de 3 segundos. */
  resumeGame(id: string) {
    this.requireHost(id);
    if (this.pauseAt === null || this.pauseResumeAt !== null) return;
    this.pauseResumeAt = this.now() + PAUSE_COUNTDOWN_MS;
  }

  /** Enquanto pausado a sala só espera a contagem acabar. Devolve `true` quando o estado mudou. */
  tickPause(): boolean {
    if (this.pauseAt === null || this.pauseResumeAt === null || this.now() < this.pauseResumeAt)
      return false;
    this.pausedTotal += this.pauseResumeAt - this.pauseAt;
    this.pauseAt = null;
    this.pauseResumeAt = null;
    return true;
  }

  // ---- lobby ----

  protected requireHost(id: string) {
    if (id !== this.hostId) throw new RoomError('Só quem criou a sala pode fazer isso');
  }

  protected requirePhase(...phases: Phase[]) {
    if (!phases.includes(this.phase)) throw new RoomError('Agora não dá para fazer isso');
  }

  setReady(id: string, ready: boolean) {
    this.requirePhase('lobby');
    const m = this.members.get(id);
    if (!m) throw new RoomError('Você não está na sala');
    m.ready = ready;
  }

  /** Regras aceitas para esta sala; o Tempo tem outras. */
  protected validSettings(merged: Record<string, unknown>, _mode: string): boolean {
    const m = merged as unknown as RoomSettings;
    return (
      Number.isInteger(m.rounds) &&
      m.rounds >= 1 &&
      m.rounds <= 10 &&
      Number.isInteger(m.showMs) &&
      m.showMs >= 100 &&
      m.showMs <= 10_000 &&
      Number.isInteger(m.pickMs) &&
      m.pickMs >= 10_000 &&
      m.pickMs <= 60_000
    );
  }

  /** As regras que um modo impõe (a Cor: o Flash pisca por 0,4 s). */
  protected settingsForMode(mode: string, current: AnySettings): AnySettings {
    const c = current as RoomSettings;
    if (mode === 'flash') return { ...c, showMs: 400 };
    return c.showMs === 400 ? { ...c, showMs: DEFAULT_SETTINGS.showMs } : c;
  }

  configure(
    id: string,
    next: (
      | Partial<RoomSettings>
      | Partial<TimeRoomSettings>
      | Partial<ImpostorRoomSettings>
      | Partial<AtravessaRoomSettings>
    ) & {
      mode?: string;
    },
  ) {
    this.requireHost(id);
    this.requirePhase('lobby');
    const { mode, ...rest } = next;
    let base = this.settings;
    if (mode !== undefined) {
      if (!this.modes.includes(mode)) throw new RoomError('Modo inválido');
      base = this.settingsForMode(mode, base);
    }
    const merged = { ...base, ...rest } as AnySettings;
    const ok = this.validSettings(merged as unknown as Record<string, unknown>, mode ?? this.mode);
    if (!ok) throw new RoomError('Regras inválidas');
    if (mode !== undefined) this.mode = mode;
    this.settings = merged;
    // Regra nova: todo mundo confirma de novo.
    for (const m of this.members.values()) m.ready = false;
  }

  /** Em que fases o chat está aberto (o Já Deu? fecha na contagem; o Intruso, fora da votação). */
  protected chatOpen(): boolean {
    return true;
  }

  sendChat(id: string, text: string): ChatMessage {
    const m = this.members.get(id) ?? this.spectators.get(id);
    if (!m) throw new RoomError('Você não está na sala');
    if (!this.chatOpen()) throw new RoomError('O chat está fechado agora');
    return this.chat.send(id, m.username, text, this.mentionIds(text, id));
  }

  /** Quem foi marcado com @apelido na mensagem (só gente que está na sala, sem contar quem escreveu). */
  protected mentionIds(text: string, authorId: string): string[] {
    const found = new Set<string>();
    const lower = text.toLowerCase();
    for (const m of this.members.values()) {
      if (m.id === authorId) continue;
      const tag = `@${m.username.toLowerCase()}`;
      let at = lower.indexOf(tag);
      while (at !== -1) {
        const next = lower[at + tag.length];
        // o apelido tem de acabar ali (não vale "@ana" dentro de "@ananias")
        if (next === undefined || !/[a-z0-9_]/.test(next)) {
          found.add(m.id);
          break;
        }
        at = lower.indexOf(tag, at + 1);
      }
    }
    return [...found];
  }

  /** O líder silencia (ou libera) um membro no chat. */
  muteMember(id: string, targetId: string): boolean {
    this.requireHost(id);
    if (targetId === id) throw new RoomError('Você não pode se silenciar');
    if (!this.members.has(targetId)) throw new RoomError('Essa pessoa não está na sala');
    return this.chat.toggleMute(targetId);
  }

  /** Tira alguém da sala, no lobby ou no meio da partida (spec 091, P1). A pessoa não volta com o mesmo código. */
  kick(id: string, targetId: string): string {
    this.requireHost(id);
    if (targetId === id) throw new RoomError('Você não pode se expulsar');
    const watcher = this.spectators.get(targetId);
    if (watcher) {
      this.banned.set(targetId, watcher.username);
      this.leaveSpectator(targetId);
      this.notice(`${watcher.username} foi tirado da sala.`);
      return targetId;
    }
    const target = this.members.get(targetId);
    if (!target) throw new RoomError('Essa pessoa não está na sala');
    this.banned.set(targetId, target.username);
    this.leave(targetId);
    this.notice(`${target.username} foi tirado da sala.`);
    return targetId;
  }

  /** O host inicia quando há pelo menos 2 pessoas e todas as outras estão prontas. */
  start(id: string) {
    this.requireHost(id);
    this.requirePhase('lobby');
    const connected = [...this.members.values()].filter((m) => m.connected);
    if (connected.length < this.minPlayers) {
      throw new RoomError(`São precisas ${this.minPlayers} pessoas para começar`);
    }
    if (connected.some((m) => m.id !== this.hostId && !m.ready && !this.committed.has(m.id))) {
      throw new RoomError('Falta gente marcar "pronto"');
    }
    this.committed.clear();
    this.rematchVotes.clear();
    this.rematchCalledBy = null;
    this.seed = this.newSeed();
    this.rounds = [];
    this.roundIndex = -1;
    this.beginRound();
  }

  // ---- partida ----

  protected beginRound() {
    this.roundIndex += 1;
    this.rounds[this.roundIndex] = {};
    this.locked = new Set();
    this.phase = 'show';
    this.phaseEndsAt = this.now() + (this.settings as RoomSettings).showMs + SHOW_GRACE_MS;
  }

  lock(id: string, answer: Hsb) {
    this.requirePhase('pick');
    if (!this.members.has(id)) throw new RoomError('Você não está na sala');
    if (this.locked.has(id)) return;
    const valid =
      Number.isInteger(answer.h) &&
      answer.h >= 0 &&
      answer.h <= 360 &&
      Number.isInteger(answer.s) &&
      answer.s >= 0 &&
      answer.s <= 100 &&
      Number.isInteger(answer.b) &&
      answer.b >= 0 &&
      answer.b <= 100;
    if (!valid) throw new RoomError('Resposta inválida');
    const colorSettings = this.settings as RoomSettings;
    const target = colorGame.generateRound(this.seed, colorSettings, this.roundIndex);
    this.rounds[this.roundIndex]![id] = {
      answer,
      score: colorGame.score(target, answer, colorSettings),
    };
    this.locked.add(id);
    this.maybeAdvanceFromPick();
  }

  /** Revelação encerrada pelo host antes do tempo. */
  next(id: string) {
    this.requireHost(id);
    this.requirePhase('reveal');
    this.finishReveal();
  }

  /**
   * Pódio: cada pessoa vota se quer jogar de novo (`again`) ou tira o voto. Quando todo mundo que
   * está na sala votou, volta ao lobby com as regras de antes e o host pode começar. Quem não
   * quer jogar de novo sai da sala (e deixa de contar).
   */
  voteRematch(id: string, again: boolean) {
    this.requirePhase('final');
    if (!this.members.has(id)) throw new RoomError('Você não está na sala');
    if (again) this.rematchVotes.add(id);
    else this.rematchVotes.delete(id);
    // o voto do líder é o chamado: os outros recebem o convite "Vamos / Agora não"
    if (id === this.hostId) this.rematchCalledBy = again ? id : null;
    this.checkRematch();
  }

  /** Todos os conectados votaram em jogar de novo? Então abre o lobby da revanche. */
  protected checkRematch() {
    if (this.phase !== 'final') return;
    const connected = [...this.members.values()].filter((m) => m.connected);
    if (connected.length === 0 || !connected.every((m) => this.rematchVotes.has(m.id))) return;
    const voters = new Set(connected.map((m) => m.id));
    this.reset();
    this.committed = voters;
  }

  protected reset() {
    this.phase = 'lobby';
    this.phaseEndsAt = null;
    this.rounds = [];
    this.locked = new Set();
    this.roundIndex = 0;
    this.rematchVotes.clear();
    this.rematchCalledBy = null;
    this.committed.clear();
    for (const m of this.members.values()) m.ready = false;
  }

  protected maybeAdvanceFromPick() {
    if (this.phase !== this.answerPhase) return;
    const waiting = [...this.members.values()].filter((m) => m.connected && !this.locked.has(m.id));
    if (waiting.length === 0) this.toReveal();
  }

  protected toReveal() {
    // Quem não respondeu fica com 0 na rodada.
    this.phase = 'reveal';
    this.phaseEndsAt = this.now() + REVEAL_MS;
  }

  protected finishReveal() {
    if (this.roundIndex + 1 >= this.settings.rounds) {
      this.phase = 'final';
      this.phaseEndsAt = null;
    } else {
      this.beginRound();
    }
  }

  /** Chamar com frequência: avança as fases por tempo. Devolve `true` se algo mudou. */
  tick(): boolean {
    if (this.phaseEndsAt === null || this.now() < this.phaseEndsAt) return false;
    if (this.phase === 'show') {
      this.phase = 'pick';
      this.phaseEndsAt = this.now() + (this.settings as RoomSettings).pickMs;
      this.maybeAdvanceFromPick();
    } else if (this.phase === this.answerPhase) {
      this.toReveal();
    } else if (this.phase === 'reveal') {
      this.finishReveal();
    } else {
      return false;
    }
    return true;
  }

  // ---- resultado ----

  protected totals() {
    return [...this.members.values()].map((m) => {
      const totalTenths = this.rounds.reduce(
        (sum, r) => sum + Math.round((r[m.id]?.score ?? 0) * 10),
        0,
      );
      return { member: m, totalTenths };
    });
  }

  /** Classificação final (empate divide a colocação). Só vale em `final`. */
  finalRows(): FinalRow[] {
    const rows = this.totals().sort(
      (a, b) => b.totalTenths - a.totalTenths || a.member.joinedAt - b.member.joinedAt,
    );
    let placement = 0;
    let prev: number | null = null;
    return rows.map((r, i) => {
      if (prev === null || r.totalTenths !== prev) placement = i + 1;
      prev = r.totalTenths;
      return {
        userId: r.member.id,
        username: r.member.username,
        totalTenths: r.totalTenths,
        placement,
        answers: this.rounds.map((round) => round[r.member.id]?.answer ?? null),
      };
    });
  }

  /** Dá para entrar (e ser convidado) com a rodada em andamento? Só o Fut Fox: a pessoa chega como espectadora. */
  get joinableInPlay(): boolean {
    return false;
  }

  get currentPhase(): Phase {
    return this.phase;
  }

  get currentSettings(): AnySettings {
    return { ...this.settings };
  }

  get currentSeed(): string {
    return this.seed;
  }

  // ---- o que cada cliente enxerga ----

  /** Estado enviado aos clientes. Respostas dos outros só aparecem na revelação e no pódio. */
  snapshot(viewerId?: string) {
    const revealed = this.resultsVisible();
    const round = this.rounds[this.roundIndex] ?? {};
    const members = [...this.members.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((m) => ({
        id: m.id,
        username: m.username,
        connected: m.connected,
        ready: m.ready || this.committed.has(m.id),
        /** Votou em jogar de novo (pódio). */
        rematch: this.rematchVotes.has(m.id),
        /** Topou a revanche: o lobby aguarda só o host começar. */
        committed: this.committed.has(m.id),
        isHost: m.id === this.hostId,
        locked: this.locked.has(m.id),
        /** Entrou sem conta: o nome é só um apelido desta sala. */
        guest: isGuestId(m.id),
      }));
    return {
      code: this.code,
      game: this.game,
      flex: this.flex,
      mode: this.mode,
      phase: this.phase,
      hostId: this.hostId,
      settings: this.settings,
      maxPlayers: this.maxPlayers,
      members,
      /** Quem assiste (não ocupa vaga) e se quem pede o estado é um deles. */
      spectators: [...this.spectators.values()]
        .sort((a, b) => a.joinedAt - b.joinedAt)
        .map((w) => ({ id: w.id, username: w.username })),
      spectating: viewerId ? this.spectators.has(viewerId) : false,
      /** O líder chamou a revanche (só no pódio): o nome dele, ou `null`. */
      rematchCall:
        this.phase === 'final' && this.rematchCalledBy ? (this.members.get(this.rematchCalledBy)?.username ?? null) : null,
      round:
        this.phase === 'lobby'
          ? null
          : {
              index: this.roundIndex,
              total: this.settings.rounds,
              seed: this.publicSeed(),
              endsAt: this.phaseEndsAt,
              results: revealed
                ? members.map((m) => ({
                    id: m.id,
                    answer: round[m.id]?.answer ?? null,
                    score: round[m.id]?.score ?? 0,
                  }))
                : null,
            },
      final:
        this.phase === 'final' ? this.finalRows().map(({ answers: _answers, ...r }) => r) : null,
      chat: { open: this.chatOpen(), muted: this.chat.mutedList() },
      /** Pausa: `at`/`resumeAt` (hora da sala) e `total` já pausado; o relógio do jogo é a hora menos `total` (e para em `at`). */
      pause: this.pausable()
        ? { at: this.pauseAt, resumeAt: this.pauseResumeAt, total: this.pausedTotal }
        : null,
      /** O id de quem está olhando (convidado não tem conta no aparelho, então o id vem daqui). */
      me: viewerId ?? null,
      ...this.extraSnapshot(viewerId),
    };
  }

  /** Quando as respostas de todos aparecem (o Intruso mostra já na votação). */
  protected resultsVisible(): boolean {
    return this.phase === 'reveal' || this.phase === 'final';
  }

  /** A seed que vai aos clientes (o Intruso não manda: ela entregaria a cor). */
  protected publicSeed(): string {
    return this.seed;
  }

  /** Campos extras do estado, por pessoa (o Intruso manda papel, dica e votos aqui). */
  protected extraSnapshot(_viewerId?: string): Record<string, unknown> {
    return {};
  }
}
