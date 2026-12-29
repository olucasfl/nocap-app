import { createServer, type Server as HttpServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { HaPredictor, haKit, HaWorld, haInit, haLoadArena, type HaPlayerState } from '@nocap/games/heroarena';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Auth } from '../auth/auth';
import { HeroArenaRoom, roomDeps } from './color.room';
import { heroArenaReady } from './heroarena-room.engine';

/**
 * A Arena de Heróis online (spec 093, fase 1) com o servidor Colyseus de verdade: duas pessoas entram, o líder começa,
 * as entradas viram movimento no servidor e o quadro volta com o ack. O aparelho de teste usa o mesmo `HaPredictor` do
 * navegador: a previsão tem de bater com o servidor mesmo com a rede real no meio.
 */
const webRequire = createRequire(resolve(__dirname, '../../../web/package.json'));
interface ClientRoom {
  roomId: string;
  connection: { close(): void };
  send(type: string, message?: unknown): void;
  onMessage(type: string, callback: (message: never) => void): void;
}
interface ClientApi {
  create(kind: string, options: object): Promise<ClientRoom>;
  joinById(id: string, options: object): Promise<ClientRoom>;
}
const { Client } = webRequire('colyseus.js') as { Client: new (url: string) => ClientApi };

const fakeAuth = {
  api: {
    getSession: async ({ headers }: { headers: Headers }) => {
      const token = headers.get('authorization')?.replace('Bearer ', '');
      return token ? { user: { id: token, username: token } } : null;
    },
  },
} as unknown as Auth;

let http: HttpServer;
let game: Server;
let url = '';
const open: ClientRoom[] = [];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (check: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('tempo esgotado esperando a condição');
    await wait(15);
  }
};

interface Frame { t: number; ack: number; p: number[][]; r: number[][] }
interface Snap { game: string; phase: string; hostId: string | null; heroarena?: { roster: { slot: number; id: string; kit: number }[] } }
interface Seen { room: ClientRoom; snap: Snap | null; errors: string[]; frames: Frame[] }

function watch(room: ClientRoom): Seen {
  const seen: Seen = { room, snap: null, errors: [], frames: [] };
  room.onMessage('snapshot', ((s: Snap) => (seen.snap = s)) as never);
  room.onMessage('has', ((m: Frame) => seen.frames.push(m)) as never);
  room.onMessage('error', ((e: string) => seen.errors.push(e)) as never);
  room.onMessage('*' as never, (() => undefined) as never);
  open.push(room);
  return seen;
}

beforeAll(async () => {
  await heroArenaReady();
  await haInit();
  http = createServer();
  game = new Server({ transport: new WebSocketTransport({ server: http }) });
  game.define('heroarena', HeroArenaRoom);
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}`;
  roomDeps.auth = fakeAuth;
});

beforeEach(() => {
  roomDeps.activeRooms.clear();
});

afterAll(async () => {
  for (const r of open) r.connection.close();
  await Promise.race([game.gracefullyShutdown(false).catch(() => undefined), wait(1500)]);
  http.closeAllConnections();
  http.close();
}, 15_000);

const stateOf = (row: number[]): HaPlayerState => ({
  x: row[1]!, y: row[2]!, z: row[3]!, vx: row[4]!, vy: row[5]!, vz: row[6]!, yaw: row[7]!, grounded: row[8] === 1,
});

describe('Arena de Heróis online com servidor de verdade', () => {
  it('só o líder começa; entradas viram movimento; a previsão do aparelho bate com o servidor', async () => {
    const ana = watch(await new Client(url).create('heroarena', { token: 'ana' }));
    const bia = watch(await new Client(url).joinById(ana.room.roomId, { token: 'bia' }));
    await until(() => ana.snap?.game === 'heroarena' && bia.snap?.game === 'heroarena');

    bia.room.send('start');
    await until(() => bia.errors.length > 0);
    expect(ana.snap!.phase).toBe('lobby');

    ana.room.send('start');
    await until(() => ana.snap?.phase === 'show' && bia.snap?.phase === 'show');
    const slotOf = (s: Seen, id: string) => s.snap!.heroarena!.roster.find((r) => r.id === id)!.slot;
    const anaSlot = slotOf(ana, 'ana');
    const biaSlot = slotOf(ana, 'bia');
    expect(anaSlot).not.toBe(biaSlot);
    await until(() => ana.snap?.phase === 'play' && bia.snap?.phase === 'play', 9000);
    await until(() => ana.frames.length > 3);

    // O "aparelho" da ana: mundo de previsão só com o cenário fixo, igual ao do navegador.
    const first = ana.frames.at(-1)!.p.find((p) => p[0] === anaSlot)!;
    const cw = new HaWorld({ direct: true });
    haLoadArena(cw, false, 'cruzamento');
    cw.addPlayer(anaSlot, { x: first[1]!, y: first[2]!, z: first[3]! }, first[7]);
    cw.setSpeed(anaSlot, haKit(ana.snap!.heroarena!.roster.find((r) => r.slot === anaSlot)!.kit).speed); // a classe do herói muda a corrida: a previsão tem que saber
    cw.setPlayerState(anaSlot, stateOf(first));
    const pred = new HaPredictor(cw, anaSlot);

    let seq = 0;
    let worst = 0;
    const errs: number[] = [];
    let worstAt = 0;
    let used = ana.frames.length;
    const t0 = Date.now();
    // 1,5 s de jogo a 60 entradas por segundo: anda para a frente, vira e pula, como um jogador de verdade
    while (Date.now() - t0 < 1500) {
      seq++;
      const i = { seq, mx: seq % 120 < 30 ? 1 : 0, mz: 1, yaw: Math.sin(seq / 40), jump: seq % 70 === 0 };
      pred.predict(i);
      ana.room.send('hain', [i.seq, i.mx, i.mz, i.yaw, i.jump ? 1 : 0]);
      await wait(1000 / 60);
      for (; used < ana.frames.length; used++) {
        const f = ana.frames[used]!;
        const row = f.p.find((p) => p[0] === anaSlot)!;
        const e = pred.reconcile(stateOf(row), f.ack);
        errs.push(e);
        if (e > worst) { worst = e; worstAt = errs.length; }
      }
    }
    await until(() => ana.frames.at(-1)!.ack >= seq - 6, 4000);

    const last = ana.frames.at(-1)!;
    const me = last.p.find((p) => p[0] === anaSlot)!;
    const other = last.p.find((p) => p[0] === biaSlot)!;
    // o servidor aplicou as entradas da ana (ack alto) e ela saiu do ponto de partida
    expect(last.ack).toBeGreaterThan(60);
    expect(Math.hypot(me[1]! - first[1]!, me[3]! - first[3]!)).toBeGreaterThan(2);
    // o outro herói aparece nos quadros e ficou parado (ninguém mandou entrada por ele)
    expect(other).toBeDefined();
    // a bia recebe o quadro dela com o ack dela (0: não mandou nada)
    expect(bia.frames.at(-1)!.ack).toBe(0);
    // a previsão acompanhou o servidor pela rede real: erro pequeno
    const sorted = [...errs].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    console.log(`heroarena: erro de previsão pela rede real: mediana ${(median * 100).toFixed(1)} cm, pior ${(worst * 100).toFixed(1)} cm no quadro ${worstAt} de ${errs.length}`);
    expect(median).toBeLessThan(0.05);
    expect(worst).toBeLessThan(0.25);
    // ~30 quadros por segundo por aparelho
    expect(ana.frames.length).toBeGreaterThan(30);
    // o líder encerra
    ana.room.send('haend');
    await until(() => ana.snap?.phase === 'final' && bia.snap?.phase === 'final');
  }, 30_000);
});
