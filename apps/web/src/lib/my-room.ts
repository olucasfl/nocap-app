import { useCallback } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './api-client';
import { useAuth } from './auth';
import {
  CODE_RE,
  RoomConflictError,
  RoomJoinError,
  createRoom,
  currentRoomCode,
  getGuestNickname,
  joinRoom,
  leaveRoom,
  setGuestNickname,
  useRoom,
  type Phase,
  type RoomGame,
  type RoomSnapshot,
  type RoomStatus,
} from './rooms';
import { useEffect, useState } from 'react';
import { appOutdated, takeResume, useEnterGate } from './app-version';

/** O que o servidor diz sobre a sala da conta (`GET /me/room`). */
export interface MyRoom {
  code: string;
  game: RoomGame;
  phase: Phase;
  members: number;
  maxPlayers: number;
  host: string | null;
  /** A conta tem conexão ativa nela (falso = a conexão caiu e a vaga está só reservada). */
  connected: boolean;
}

export const MY_ROOM_KEY = ['my-room'] as const;

export const fetchMyRoom = () =>
  apiClient.get<{ room: MyRoom | null }>('/me/room').then((r) => r.room);

/** A sala da pessoa como o app mostra: ao vivo neste aparelho, ou só registrada no servidor. */
export interface RoomPresence {
  code: string;
  game: RoomGame;
  phase: Phase;
  members: number | null;
  maxPlayers: number | null;
  host: string | null;
  /** Conectada agora, neste aparelho. */
  live: boolean;
  reconnecting: boolean;
}

/** Junta o que este aparelho sabe (conexão ao vivo) com o que o servidor registrou. */
export function presenceOf(
  snapshot: RoomSnapshot | null,
  status: RoomStatus,
  server: MyRoom | null | undefined,
): RoomPresence | null {
  if (snapshot) {
    return {
      code: snapshot.code,
      game: snapshot.game,
      phase: snapshot.phase,
      members: snapshot.members.length,
      maxPlayers: snapshot.maxPlayers,
      host: snapshot.members.find((m) => m.isHost)?.username ?? null,
      live: true,
      reconnecting: status === 'reconnecting',
    };
  }
  if (!server) return null;
  return {
    code: server.code,
    game: server.game,
    phase: server.phase,
    members: server.members,
    maxPlayers: server.maxPlayers,
    host: server.host,
    live: false,
    reconnecting: status === 'reconnecting',
  };
}

/** A sala em que a pessoa está agora (ou `null`), para o aviso do início e os botões de criar. */
export function useMyRoom(): RoomPresence | null {
  const user = useAuth((s) => s.user);
  const snapshot = useRoom((s) => s.snapshot);
  const status = useRoom((s) => s.status);
  const server = useQuery({
    queryKey: MY_ROOM_KEY,
    queryFn: fetchMyRoom,
    enabled: !!user,
    // Com a sala ao vivo aqui, ela mesma manda; sem isso, pergunta ao servidor de tempos em tempos.
    refetchInterval: snapshot ? false : 15_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  // Sem conta só vale a sala ao vivo neste aparelho (o servidor não guarda sala de visitante).
  if (!user) return presenceOf(snapshot, status, null);
  return presenceOf(snapshot, status, server.data);
}

/** Sair da sala atual: libera a tela na hora e confirma com o servidor antes de seguir. */
export function useLeaveRoom() {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    queryClient.setQueryData(MY_ROOM_KEY, null);
    await leaveRoom();
    await queryClient.invalidateQueries({ queryKey: MY_ROOM_KEY });
  }, [queryClient]);
}

type Attempt = { kind: 'create'; game: RoomGame } | { kind: 'join'; code: string } | { kind: 'watch'; code: string };
/** A retomada pós-atualização roda uma vez por carregamento do app. */
let resumed = false;

/**
 * Criar ou entrar numa sala num toque só: faz a conexão, abre o lobby e, se a conta já está em
 * outra sala, devolve `conflict` para a tela perguntar o que fazer (voltar a ela ou sair dela).
 */
/** Jogos que podem ser trocados dentro de uma mesma sala (spec 070). */
const SWITCHABLE: RoomGame[] = [
  'color',
  'time',
  'impostor',
  'eco',
  'atravessa',
  'desmorona',
  'foxgp',
  'golf',
  'bola',
  'pingpong',
  'foxshot',
];

/**
 * Toda sala nasce como sala flex (a do Fox Cap!): o líder pode trocar de jogo no lobby. O jogo que a pessoa pediu é guardado
 * e o lobby o escolhe assim que a sala abre (`Lobby.tsx`).
 */
export function asFlexRoom(game: RoomGame): RoomGame {
  if (!SWITCHABLE.includes(game)) return game;
  try {
    sessionStorage.setItem('cfx-new-room', game === 'foxshot' ? '1' : game);
  } catch {
    /* sem armazenamento: a sala nasce sem jogo e o líder escolhe */
  }
  return 'foxcap';
}

export function useRoomEntry(opts: { resume?: boolean } = {}) {
  const navigate = useNavigate();
  const leave = useLeaveRoom();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setErrorText] = useState('');
  /** Código estável do erro de entrada (`ROOM_FULL`...), quando o servidor mandou (spec 092, item 7). */
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const setError = (text: string, code?: string) => {
    setErrorText(text);
    setErrorCode(code);
  };
  const [conflict, setConflict] = useState<{ code: string | null } | null>(null);
  const [pending, setPending] = useState<Attempt | null>(null);
  /** Sem conta: a tentativa espera o apelido (a pessoa digita e ela segue). */
  const [askNick, setAskNick] = useState<Attempt | null>(null);
  const [nickError, setNickError] = useState('');

  const run = useCallback(
    async (attempt: Attempt): Promise<boolean> => {
      // versão velha do app: não entra (nem cria) sala; o aviso leva a atualizar e a entrada continua depois
      if (await appOutdated()) {
        useEnterGate.setState({ pending: attempt });
        return false;
      }
      if (!useAuth.getState().user && !getGuestNickname()) {
        setAskNick(attempt);
        return false;
      }
      setBusy(true);
      setError('');
      setConflict(null);
      try {
        if (attempt.kind === 'create') await createRoom(attempt.game);
        else await joinRoom(attempt.code, { spectate: attempt.kind === 'watch' });
        void queryClient.invalidateQueries({ queryKey: MY_ROOM_KEY });
        // o endereço do navegador já é o link da sala: dá para copiar dele e mandar, igual ao "copiar link"
        const joined = currentRoomCode();
        await navigate(
          joined ? { to: '/sala/$code', params: { code: joined }, replace: true } : { to: '/sala' },
        );
        return true;
      } catch (e) {
        if (e instanceof RoomConflictError) {
          setPending(attempt);
          // Se o aparelho não sabe qual é a sala, o servidor sabe.
          const code = e.code ?? (await fetchMyRoom().catch(() => null))?.code ?? null;
          setConflict({ code });
        } else if (!useAuth.getState().user && e instanceof Error && /apelido/i.test(e.message)) {
          // Apelido recusado: volta a perguntar, com o motivo.
          setNickError(e.message);
          setAskNick(attempt);
        } else {
          setError(e instanceof Error ? e.message : 'Não foi possível entrar na sala.', e instanceof RoomJoinError ? e.code : undefined);
        }
        return false;
      } finally {
        setBusy(false);
      }
    },
    [navigate, queryClient],
  );

  // depois de atualizar pelo aviso, continua o que a pessoa estava fazendo (uma vez por carregamento do app)
  // (só nas telas que têm o diálogo de apelido e de conflito: quem pede `resume`)
  useEffect(() => {
    if (!opts.resume || resumed) return;
    resumed = true;
    const again = takeResume();
    if (again) void run(again as Attempt);
  }, [run, opts.resume]);

  return {
    busy,
    error,
    errorCode,
    conflict,
    clearError: () => setError(''),
    create: (game: RoomGame) => run({ kind: 'create', game: asFlexRoom(game) }),
    join: (code: string) => {
      const c = code.trim().toUpperCase();
      if (!CODE_RE.test(c)) {
        setError('O código tem 4 letras.');
        return Promise.resolve(false);
      }
      return run({ kind: 'join', code: c });
    },
    /** Entrar só para assistir (sala cheia ou em partida). */
    watch: (code: string) => run({ kind: 'watch', code: code.trim().toUpperCase() }),
    /** "Voltar para a sala X" do aviso de conflito. */
    backToCurrent: () => {
      const code = conflict?.code;
      setConflict(null);
      void navigate(code ? { to: '/sala/$code', params: { code } } : { to: '/sala' });
    },
    /** "Sair dela e continuar": sai da sala atual e refaz o que a pessoa tinha pedido. */
    leaveAndContinue: async () => {
      const again = pending;
      setConflict(null);
      await leave();
      if (again) await run(again);
    },
    dismissConflict: () => setConflict(null),
    /** "Coloque seu apelido": o que o diálogo precisa para pedir o apelido e seguir com a entrada. */
    nick: {
      open: askNick !== null,
      error: nickError,
      initial: getGuestNickname(),
      submit: (nickname: string) => {
        const again = askNick;
        setGuestNickname(nickname.trim());
        setNickError('');
        setAskNick(null);
        if (again) void run(again);
      },
      cancel: () => {
        setAskNick(null);
        setNickError('');
      },
    },
  };
}
