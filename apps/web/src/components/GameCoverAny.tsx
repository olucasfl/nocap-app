import { GameArt } from '@/components/GameArt';
import { GameCover } from '@/components/GameCover';
import { GAME_LABELS } from '@/lib/activity';
import type { GameId } from '@/lib/stats';

/** O id de atividade/recorde de um jogo → o id de sala que a capa usa. */
const ROOM_ID: Record<string, string> = {
  minigolf: 'golf',
  counterfox: 'foxshot',
  foxgp: 'foxgp',
  bola: 'bola',
  pingpong: 'pingpong',
  atravessa: 'atravessa',
  desmorona: 'desmorona',
};
const ART_IDS = new Set(['color', 'time', 'eco', 'blocks', 'wclassic']);

/** A capa de qualquer jogo do app (perfil, recordes): arte própria quando existe; senão, uma placa com o nome. */
export function GameCoverAny({ game }: { game: string }) {
  if (ART_IDS.has(game)) {
    return (
      <span className="gcv gcv-art" role="img" aria-label={GAME_LABELS[game] ?? game}>
        <GameArt game={game as GameId} size="sm" />
      </span>
    );
  }
  const room = ROOM_ID[game];
  if (room) return <GameCover game={room} label={false} />;
  return (
    <span className="gcv plain" role="img" aria-label={GAME_LABELS[game] ?? game}>
      <b aria-hidden="true">{(GAME_LABELS[game] ?? game).slice(0, 2).toUpperCase()}</b>
    </span>
  );
}
