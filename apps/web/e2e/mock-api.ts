import type { Page, Route } from '@playwright/test';

/**
 * Uma API falsa do Classic Word's, com estado, que faz o que o servidor faz (cores, tentativas, nota, 409 no
 * Daily repetido, partida aberta que continua e a próxima palavra já sorteada). Bee e Connect são offline e
 * não usam API. Serve para testar as telas de ponta a ponta sem banco nem conta de verdade.
 */
const USER = { id: 'u-test', name: 'Teste', email: 'teste@nocap.test', username: 'teste' };

type Cell = 'h' | 'n' | 'm';
const key = (w: string) => w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function score(answer: string, guess: string): string {
  const a = [...key(answer)];
  const g = [...key(guess)];
  const out: Cell[] = g.map(() => 'm');
  const left = new Map<string, number>();
  a.forEach((ch, i) => {
    if (g[i] === ch) out[i] = 'h';
    else left.set(ch, (left.get(ch) ?? 0) + 1);
  });
  g.forEach((ch, i) => {
    if (out[i] === 'h') return;
    const n = left.get(ch) ?? 0;
    if (n > 0) {
      out[i] = 'n';
      left.set(ch, n - 1);
    }
  });
  return out.join('');
}

const ACCEPTED: Record<string, string> = {
  amigo: 'amigo',
  casas: 'casas',
  mamae: 'mamãe',
  pedra: 'pedra',
  folha: 'folha',
  livro: 'livro',
  turbo: 'turbo',
  sabor: 'sabor',
};
const WORDS = ['amigo', 'folha', 'livro', 'pedra'];
const TRIES = { classic: 6, dueto: 7, quarteto: 9 } as const;
const COUNT = { classic: 1, dueto: 2, quarteto: 4 } as const;

interface ClassicRun {
  id: string;
  mode: keyof typeof TRIES;
  kind: 'daily' | 'solo';
  answers: string[];
  guesses: string[];
  state: 'open' | 'won' | 'lost';
}

function classicView(r: ClassicRun) {
  const tries = TRIES[r.mode];
  const boards = r.answers.map(() => ({ rows: [] as string[], solvedAt: null as number | null }));
  r.guesses.forEach((g, i) => {
    boards.forEach((b, bi) => {
      if (b.solvedAt !== null) return;
      const row = score(r.answers[bi]!, g);
      b.rows.push(row);
      if (row === 'hhhhh') b.solvedAt = i + 1;
    });
  });
  const won = boards.every((b) => b.solvedAt !== null);
  const over = won || r.guesses.length >= tries;
  const nota = over
    ? Math.round(
        (boards.reduce(
          (s, b) => s + (b.solvedAt === null ? 0 : (10 * (tries + 1 - b.solvedAt)) / tries),
          0,
        ) /
          boards.length) *
          10,
      ) / 10
    : null;
  return {
    id: r.id,
    mode: r.mode,
    kind: r.kind,
    day: r.kind === 'daily' ? '2026-10-19' : null,
    number: r.kind === 'daily' ? 1 : null,
    tries,
    used: r.guesses.length,
    state: r.state,
    guesses: r.guesses,
    boards,
    answers: r.state === 'open' ? null : r.answers,
    nota: r.state === 'open' ? null : nota,
  };
}

/** A partida acabou (todos os tabuleiros resolvidos ou tentativas esgotadas)? */
function isOver(r: ClassicRun): boolean {
  const v = classicView({ ...r, state: 'won' });
  return v.boards.every((b) => b.solvedAt !== null) || r.guesses.length >= TRIES[r.mode];
}

export interface MockOptions {
  /** O Daily do Classic já foi jogado hoje. */
  classicDailyDone?: boolean;
  /** Falha as chamadas que criam partida (para testar mensagens de erro). */
  failClassic?: boolean;
  /** Partida do Block Classic que já está guardada na conta (de outro aparelho). */
  remoteBlocksRun?: Record<string, unknown>;
  /** O servidor tem notificações push (aparece o popup "Ligar os avisos?" e a seção Avisos do perfil). */
  push?: boolean;
  /** Chamadas de push que o teste quer conferir. */
  pushLog?: { subscribed: unknown[]; prefs: unknown[]; removed: unknown[] };
}

export async function installApi(page: Page, opts: MockOptions = {}) {
  let remoteRun: unknown = opts.remoteBlocksRun ?? null;
  const myProfile: Record<string, unknown> = {};
  const pushSubs: string[] = [];
  const pushPrefs = { invites: true, streak: true };
  await page.addInitScript((user) => {
    localStorage.setItem('nocap-token', 'tok');
    localStorage.setItem('nocap-user', JSON.stringify(user));
    localStorage.setItem('nocap-mute', '1');
  }, USER);

  const runs = new Map<string, ClassicRun>();
  let daily: ClassicRun | null = opts.classicDailyDone
    ? {
        id: 'daily-1',
        mode: 'classic',
        kind: 'daily',
        answers: ['amigo'],
        guesses: ['amigo'],
        state: 'won',
      }
    : null;
  let n = 0;
  let wordIdx = 0;

  const newSolo = (mode: keyof typeof TRIES): ClassicRun => {
    const answers = Array.from(
      { length: COUNT[mode] },
      (_, i) => WORDS[(wordIdx + i) % WORDS.length]!,
    );
    wordIdx = 0; // as palavras de teste são sempre as mesmas (amigo, folha...)
    const run: ClassicRun = {
      id: `solo-${++n}`,
      mode,
      kind: 'solo',
      answers,
      guesses: [],
      state: 'open',
    };
    runs.set(run.id, run);
    return run;
  };

  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
      },
      body: JSON.stringify(body),
    });

  await page.route(/localhost:3333/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    if (method === 'OPTIONS') return json(route, {});
    const body = (req.postData() ? JSON.parse(req.postData()!) : {}) as Record<string, unknown>;

    // o que a API sabe fazer (spec 092): `?oldserver` simula uma API antiga, sem `/meta`
    if (path === '/meta') {
      if ((globalThis as { __oldServer?: boolean }).__oldServer) return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' });
      return json(route, {
        commit: 'test',
        features: ['profile', 'room-codes', 'room-error-codes', 'invites-playing', ...(opts.push ? ['push'] : [])],
        pushKey: opts.push ? 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8' : null,
      });
    }
    // notificações push (spec 092): estado em memória
    if (path === '/me/push' && method === 'GET') return json(route, { devices: pushSubs.length, thisDevice: pushSubs.includes(url.searchParams.get('endpoint') ?? '-'), prefs: pushPrefs });
    if (path === '/me/push/subscribe' && method === 'POST') {
      const ep = (body as { endpoint?: string }).endpoint ?? '';
      if (!pushSubs.includes(ep)) pushSubs.push(ep);
      opts.pushLog?.subscribed.push(body);
      return json(route, { ok: true });
    }
    if (path === '/me/push/subscribe' && method === 'DELETE') {
      const ep = (body as { endpoint?: string }).endpoint ?? '';
      pushSubs.splice(0, pushSubs.length, ...pushSubs.filter((e) => e !== ep));
      opts.pushLog?.removed.push(body);
      return json(route, { ok: true });
    }
    if (path === '/me/push/prefs' && method === 'PUT') {
      Object.assign(pushPrefs, body);
      opts.pushLog?.prefs.push(body);
      return json(route, { prefs: pushPrefs });
    }
    // a sala do amigo (ABCD) já fechou; qualquer outra está aberta
    if (path.startsWith('/me/room/open/')) return json(route, { open: !path.endsWith('/ABCD'), playing: false, game: null });
    if (path === '/api/auth/get-session') return json(route, { user: USER });
    if (path === '/me/visit') return json(route, { current: 1, best: 1, visitedToday: true });
    if (path === '/me/stats') {
      const d = { current: 0, best: 0, playedToday: false, totalScore: null };
      return json(route, {
        modes: [],
        daily: { color: d, time: d, eco: d, blocks: d, atravessa: d, wclassic: d },
        visit: { current: 1, best: 1, visitedToday: true },
      });
    }
    // o perfil que a pessoa escreve (spec 090)
    if (path === '/me/prefs/profile') {
      if (method === 'PUT') {
        for (const [k, v] of Object.entries(body)) {
          if (v === null || v === '') delete myProfile[k];
          else myProfile[k] = v;
        }
      }
      return json(route, { profile: myProfile });
    }
    // a partida do Block Classic guardada na conta (spec 073)
    if (path === '/me/prefs/blocks-run') {
      if (method === 'PUT') remoteRun = body;
      else if (method === 'DELETE') remoteRun = null;
      return json(route, method === 'GET' ? { run: remoteRun } : { ok: true });
    }
    // início de partida solo (Já Deu?, Ecooo, Block's): uma seed e uma sessão de mentira
    if (/^\/games\/[a-z]+\/session$/.test(path) && method === 'POST')
      return json(route, { seed: 'abcdef123456', session: 'mock-session' });
    // ranking de qualquer jogo: três pessoas, eu em segundo
    if (path.startsWith('/rankings/')) {
      const entries = [
        { rank: 1, username: 'ana', score: 280, playedAt: '2026-11-09T10:00:00Z' },
        { rank: 2, username: 'lucas', score: 250, playedAt: '2026-11-09T11:00:00Z', isMe: true },
        { rank: 3, username: 'bia', score: 200, playedAt: '2026-11-09T12:00:00Z' },
      ];
      return json(route, {
        game: path.split('/')[2],
        board: url.searchParams.get('board'),
        period: url.searchParams.get('period'),
        total: 3,
        entries,
        me: entries[1],
      });
    }
    // amigos (varredura de celular): nomes longos e todos os estados, para testar o pior caso de largura
    if (path === '/friends' && method === 'GET')
      return json(route, {
        friends: [
          { username: 'ana', online: true, activity: { state: 'game', game: 'foxgp' }, lastSeenAt: null, lastPlayed: { game: 'wclassic', mode: 'classic', kind: 'daily', playedAt: '2026-11-15T10:00:00Z' } },
          { username: 'bia_super_longa_nome', online: false, lastSeenAt: '2026-11-14T09:00:00Z', lastPlayed: { game: 'blocks', mode: 'classic', kind: 'solo', playedAt: '2026-11-14T09:00:00Z' } },
          { username: 'dudu', online: true, activity: { state: 'room', game: null, code: 'ABCD' }, lastSeenAt: null, lastPlayed: null },
          { username: 'carlos', online: false, lastSeenAt: null, lastPlayed: null },
        ],
        incoming: [{ username: 'pedro_do_nocap_2026' }, { username: 'lia' }],
        outgoing: [{ username: 'zeca' }],
      });
    if (path === '/users/search')
      return json(route, [
        { username: 'maria', state: 'none' },
        { username: 'marcelo_com_nome_longo', state: 'friends' },
        { username: 'marta', state: 'outgoing' },
        { username: 'mauro', state: 'incoming' },
      ]);
    if (/^\/friends\/[^/]+\/profile$/.test(path))
      return json(route, {
        username: decodeURIComponent(path.split('/')[2]!),
        online: true,
        activity: { state: 'game', game: 'minigolf' },
        profile: { bio: 'Rei do minigolf. Bora jogar quando quiser!', avatarColor: 3, favoriteGame: 'minigolf', memberSince: '2026-03-10T00:00:00Z' },
        lastSeenAt: null,
        lastPlayed: { game: 'wclassic', mode: 'classic', kind: 'daily', playedAt: '2026-11-15T10:00:00Z' },
        stats: {
          modes: [
            { game: 'color', mode: 'classic', matches: 12, best: 285, average: 240 },
            { game: 'time', mode: 'strict', matches: 5, best: 270, average: 200 },
          ],
          daily: Object.fromEntries(
            ['color', 'time', 'eco', 'blocks', 'atravessa', 'wclassic'].map((g) => [g, { current: 2, best: 5, playedToday: g === 'color', totalScore: g === 'color' ? 250 : null }]),
          ),
          visit: { current: 3, best: 7, visitedToday: true },
        },
      });
    if (/^\/friends\/[^/]+\/words-progress$/.test(path)) return json(route, {});
    if (path === '/me/ping' || path === '/me/invites') return json(route, []);
    if (path === '/me/room') return json(route, { room: null });

    if (opts.failClassic && path.startsWith('/words/wclassic') && method === 'POST')
      return json(route, { message: 'Erro de teste' }, 500);

    if (path === '/words/wclassic/daily')
      return json(route, { day: '2026-10-19', number: 1, run: daily ? classicView(daily) : null });
    if (path === '/words/wclassic/modes') {
      const out: Record<string, unknown> = {};
      for (const mode of ['classic', 'dueto', 'quarteto'] as const) {
        const mine = [...runs.values()].filter((r) => r.mode === mode && r.kind === 'solo');
        const open = mine.find((r) => r.state === 'open');
        out[mode] = {
          played: mine.filter((r) => r.state !== 'open').length,
          won: mine.filter((r) => r.state === 'won').length,
          open:
            open && open.guesses.length > 0
              ? { used: open.guesses.length, tries: TRIES[mode] }
              : null,
        };
      }
      return json(route, out);
    }
    if (path === '/words/wclassic/runs' && method === 'POST') {
      const mode = body.mode as keyof typeof TRIES;
      if (body.kind === 'daily') {
        if (daily && daily.state !== 'open')
          return json(route, { message: 'Você já jogou o Daily de hoje' }, 409);
        daily ??= {
          id: 'daily-1',
          mode: 'classic',
          kind: 'daily',
          answers: ['amigo'],
          guesses: [],
          state: 'open',
        };
        return json(route, classicView(daily), 201);
      }
      // modo livre: continua a partida aberta do modo
      const open = [...runs.values()].find(
        (r) => r.mode === mode && r.kind === 'solo' && r.state === 'open',
      );
      return json(route, classicView(open ?? newSolo(mode)), 201);
    }
    const m = path.match(/^\/words\/wclassic\/runs\/([^/]+)\/(moves|finish)$/);
    if (m) {
      const run = m[1] === 'daily-1' ? daily! : runs.get(m[1]!)!;
      if (m[2] === 'finish') {
        run.state = 'lost';
        if (run.kind === 'solo') newSolo(run.mode);
        return json(route, classicView(run));
      }
      const word = ACCEPTED[key(String(body.guess))];
      if (!word) return json(route, { message: 'Essa palavra não está na lista' }, 400);
      run.guesses.push(word);
      if (isOver(run)) {
        run.state = classicView({ ...run, state: 'won' }).boards.every((b) => b.solvedAt !== null)
          ? 'won'
          : 'lost';
        if (run.kind === 'solo') newSolo(run.mode); // a próxima palavra já fica sorteada
      }
      return json(route, classicView(run));
    }

    return json(route, { message: `sem mock para ${method} ${path}` }, 404);
  });
}
