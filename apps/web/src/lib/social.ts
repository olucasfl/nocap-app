import type { RoomMember, RoomSnapshot } from '@/lib/rooms';
import { MIN_PLAYERS } from '@/screens/room/lobby/rules';

/**
 * Motivos que impedem uma ação na sala (spec 091, item 25): cada um tem um código estável, um título curto e o que
 * fazer. Usado pelo "Por que não posso?" e pelos testes.
 */
export type ReasonCode = 'NEED_GAME' | 'NEED_PLAYERS' | 'NOT_READY' | 'NOT_HOST' | 'KICKED' | 'ROOM_FULL' | 'ROOM_CLOSED' | 'NEED_ACCOUNT';

export interface Reason {
  code: ReasonCode;
  title: string;
  text: string;
  /** Ação sugerida pelo botão do aviso. */
  fix?: 'invite' | 'games' | 'account';
  /** Nomes das pessoas envolvidas (quem falta dar pronto). */
  names?: string[];
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const listNames = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;

/** O texto fixo de cada motivo que não depende de números ou nomes. */
export const REASON_TEXT: Record<Exclude<ReasonCode, 'NEED_PLAYERS' | 'NOT_READY'>, { title: string; text: string }> = {
  NEED_GAME: { title: 'Falta escolher o jogo', text: 'Abra a aba Jogos e escolha o que vão jogar.' },
  NOT_HOST: { title: 'Só o líder pode fazer isso', text: 'Peça ao líder da sala. Ele também pode passar a liderança.' },
  KICKED: { title: 'O líder tirou você da sala', text: 'Para voltar, o líder precisa convidar você de novo.' },
  ROOM_FULL: { title: 'A sala está cheia', text: 'Peça uma vaga ao líder ou tente outra sala.' },
  ROOM_CLOSED: { title: 'A sala fechou', text: 'O líder encerrou a sala ou a partida já começou.' },
  NEED_ACCOUNT: { title: 'Esse jogo pede uma conta', text: 'Crie uma conta gratuita ou entre para jogar.' },
};

/** O que impede o líder de começar agora (lista vazia = pode começar). */
export function startBlockers(snapshot: Pick<RoomSnapshot, 'game' | 'flex' | 'members'>): Reason[] {
  const out: Reason[] = [];
  if (snapshot.flex && snapshot.game === 'foxcap') {
    out.push({ code: 'NEED_GAME', ...REASON_TEXT.NEED_GAME, fix: 'games' });
    return out;
  }
  const connected = snapshot.members.filter((m) => m.connected);
  const needed = MIN_PLAYERS[snapshot.game];
  if (connected.length < needed) {
    const n = needed - connected.length;
    out.push({
      code: 'NEED_PLAYERS',
      title: `Falta${n > 1 ? 'm' : ''} ${n} ${plural(n, 'pessoa', 'pessoas')} para começar`,
      text: `Este jogo precisa de pelo menos ${needed} ${plural(needed, 'pessoa', 'pessoas')} na sala. Chame amigos pelo código ou pelo convite.`,
      fix: 'invite',
    });
  }
  const waiting = connected.filter((m: RoomMember) => !m.isHost && !m.ready && !m.committed);
  if (waiting.length > 0) {
    const names = waiting.map((m) => (m.guest ? m.username : `@${m.username}`));
    out.push({
      code: 'NOT_READY',
      title: `${waiting.length} ${plural(waiting.length, 'pessoa ainda não deu', 'pessoas ainda não deram')} pronto`,
      text: `${listNames(names)} ${plural(waiting.length, 'precisa', 'precisam')} tocar em "Estou pronto" antes de começar.`,
      names,
    });
  }
  return out;
}

/**
 * O motivo de um lobby com regras próprias (Fut Fox, Ping Fox!, Counter Fox): o texto que ele já calcula vira um aviso
 * completo, com o que fazer. Lista vazia quando o lobby está pronto.
 */
export function reasonsFromHint(hint: { text: string; ok: boolean }, fix?: Reason['fix']): Reason[] {
  if (hint.ok) return [];
  const ready = /pronto/i.test(hint.text);
  return [
    {
      code: ready ? 'NOT_READY' : 'NEED_PLAYERS',
      title: hint.text,
      text: ready
        ? 'Assim que todo mundo tocar em "Estou pronto", o botão Começar libera.'
        : 'Arrume isso (convide alguém, escolha um lado ou complete com bot) e o botão Começar libera sozinho.',
      ...(fix ? { fix } : {}),
    },
  ];
}
