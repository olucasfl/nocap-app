import { HA_DT, HA_SPAWNS, HaNetSim, HaWorld, haFrameMsg, haInit, haLoadArena, haMode, type HaBotLevel, type HaFrameMsg } from '@nocap/games/heroarena';
import { currentRtt, leaveRoom, sendRoomQuiet, subscribeRoom } from '@/lib/rooms';

/**
 * De onde a partida tira os quadros e para onde manda as entradas. Online é a sala (Colyseus); no treino é o
 * próprio aparelho rodando o MESMO `HaNetSim` do servidor, então a tela de jogo é uma só (spec 093, fase 5).
 */
export interface HeroLink {
  subscribe(cb: (m: unknown) => void): () => void;
  send(row: number[]): void;
  rtt(): number;
  leave(): void;
  /** Só no treino: pausa a simulação enquanto o menu está aberto. */
  pause?(on: boolean): void;
  /** Texto do rótulo da sala (vazio no treino). */
  code: string;
  /** Modo em jogo (para a meta de abates na tela). */
  mode: string;
}

export const roomLink = (mode: string): HeroLink => ({
  subscribe: (cb) => subscribeRoom('has', cb),
  send: (row) => sendRoomQuiet('hain', row),
  rtt: () => currentRtt(),
  leave: () => void leaveRoom(),
  code: '',
  mode,
});

export interface LocalConfig {
  /** Herói do jogador (0 a 3). */
  kit: number;
  mode: string;
  level: HaBotLevel;
  /** Herói de cada bot (de 1 a 7). */
  bots: number[];
}

/** Vaga do jogador no treino. Os bots são 2, 3... */
export const LOCAL_ME = 1;

export const botName = (kit: number, names: readonly string[]) => `Bot ${names[kit] ?? ''}`.trim();

/**
 * Partida de treino no aparelho: servidor de mentira, sem rede, com bots. Entrega um quadro a cada 2 ticks (30 Hz,
 * como a sala) e aceita as mesmas linhas `hain`.
 */
export class LocalGame {
  private world: HaWorld | null = null;
  private net: HaNetSim | null = null;
  private timer = 0;
  private cbs = new Set<(m: unknown) => void>();
  private paused = false;
  private last = 0;
  private acc = 0;
  private ready: Promise<void>;
  private disposed = false;
  readonly link: HeroLink;

  constructor(readonly cfg: LocalConfig, private readonly onExit: () => void) {
    this.link = {
      subscribe: (cb) => {
        this.cbs.add(cb);
        return () => this.cbs.delete(cb);
      },
      send: (row) => {
        const [seq, mx, mz, yaw, jump, atk, ab] = row;
        if (!this.net || typeof seq !== 'number') return;
        this.net.pushInput(LOCAL_ME, {
          seq, mx: mx ?? 0, mz: mz ?? 0, yaw: yaw ?? 0, jump: jump === 1, atk: atk === 1, ab: ab === 1 || ab === 2 || ab === 3 ? ab : 0,
        });
      },
      rtt: () => 0,
      leave: () => this.onExit(),
      pause: (on) => { this.paused = on; if (!on) this.last = performance.now(); },
      code: '',
      mode: this.cfg.mode,
    };
    this.ready = haInit().then(() => {
      if (this.disposed) return;
      const world = new HaWorld();
      haLoadArena(world, true);
      const net = new HaNetSim(world);
      const at = (i: number) => HA_SPAWNS[i % HA_SPAWNS.length]!;
      // o jogador nasce num ponto e os bots nos mais distantes dele
      const sp0 = at(0);
      net.join(LOCAL_ME, sp0, Math.atan2(-sp0.x, sp0.z), cfg.kit);
      cfg.bots.forEach((kit, i) => {
        const sp = at(i + 1);
        net.addBot(i + 2, sp, Math.atan2(-sp.x, sp.z), kit, cfg.level);
      });
      net.setMode(haMode(cfg.mode));
      this.world = world;
      this.net = net;
      this.last = performance.now();
      this.timer = window.setInterval(() => this.loop(), 8);
    });
  }

  private loop(): void {
    const net = this.net;
    if (!net) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.paused) return;
    this.acc += dt;
    while (this.acc >= HA_DT) {
      this.acc -= HA_DT;
      net.tick();
      if (net.world.tick % 2 === 0) {
        const msg: HaFrameMsg = haFrameMsg(net, LOCAL_ME);
        for (const cb of this.cbs) cb(msg);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    window.clearInterval(this.timer);
    this.cbs.clear();
    void this.ready.then(() => { this.world?.free(); this.world = null; this.net = null; });
  }
}
