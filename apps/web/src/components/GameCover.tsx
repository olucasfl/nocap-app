import type { ReactElement } from 'react';
import { AtravessaArt, BolaArt, CounterFoxArt, DesmoronaArt, FoxGpArt, MiniGolfArt, PingArt } from '@/components/FoxCapCovers';
import { ROOM_GAME_LABEL } from '@/lib/invites';
import './game-cover.css';

const ART: Record<string, () => ReactElement> = {
  foxshot: CounterFoxArt,
  bola: BolaArt,
  foxgp: FoxGpArt,
  atravessa: AtravessaArt,
  pingpong: PingArt,
  desmorona: DesmoronaArt,
  golf: MiniGolfArt,
};

/**
 * A capa de um jogo de sala em miniatura (convite, cartão de pessoa, perfil). Os jogos que têm arte própria usam a
 * mesma capa da tela inicial; os outros ganham uma placa com as iniciais.
 */
export function GameCover({ game, label = true }: { game: string | null | undefined; label?: boolean }) {
  const Art = game ? ART[game] : undefined;
  const name = (game && ROOM_GAME_LABEL[game]) || 'Sala';
  return (
    <span className={`gcv${Art ? '' : ' plain'}`} role="img" aria-label={name} data-game={game ?? 'none'}>
      {Art ? <Art /> : <b aria-hidden="true">{name.slice(0, 2).toUpperCase()}</b>}
      {label && <i className="gcv-name">{name}</i>}
    </span>
  );
}
