import { useNavigate } from '@tanstack/react-router';
import { themeVars } from '@/lib/game-theme';
import { leaveRoom, type RoomSnapshot } from '@/lib/rooms';
import { Play } from './Play';
import './spectator-room.css';

/**
 * Quem assiste Mesmíssima, Já Deu? ou Ecooo vê a tela da rodada de verdade (a cor, o tabuleiro, a revelação), sem poder
 * tocar em nada (`inert`). Só entra aqui o que a sala já mostra a todos.
 */
export function SpectatorStage({ snapshot }: { snapshot: RoomSnapshot }) {
  const navigate = useNavigate();
  return (
    <section className="spr-stage" data-testid="spectator-stage" style={themeVars(snapshot.game)}>
      <div className="spr-stage-bar">
        <span className="spr-chip mono">ASSISTINDO</span>
        <button type="button" className="spr-leave" data-testid="sp-leave" onClick={() => void navigate({ to: '/' }).then(() => leaveRoom())}>
          Parar de assistir
        </button>
      </div>
      <div className="spr-stage-body" {...({ inert: '' } as object)}>
        <Play snapshot={snapshot} />
      </div>
    </section>
  );
}
