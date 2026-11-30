import { GuestNotice } from '@/components/GuestNotice';
import { useIsGuest } from '@/lib/auth';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
  closeRoom,
  leaveRoom,
  sendRoom,
  useRoom,
  type RoomSnapshot,
  at,
  useMeId,
} from '@/lib/rooms';
import { meters, raceTime, roomColor } from '@/games/atravessa/AtravessaReveal';
import { RoomPodium } from '@/components/final/RoomPodium';
import { GameCover } from '@/components/GameCover';
import { ROOM_GAME_LABEL } from '@/lib/invites';
import { themeVars } from '@/lib/game-theme';
import './room-final.css';

/** Atravessa!: o que cada um fez. Infinito = metros somados; Checkpoint = tempo da chegada, ou a distância de quem não chegou. */
function AtravessaScore({
  info,
  id,
}: {
  info: NonNullable<RoomSnapshot['atravessa']>;
  id: string;
}) {
  const r = info.results?.[id];
  if (!r) return null;
  if (info.mode === 'infinito') return <>{meters(r.meters)}</>;
  return (
    <>
      {r.finished && r.ms !== null ? raceTime(r.ms) : meters(r.meters)}
      <small className="mono">
        {r.finished ? '' : ' · NÃO CHEGOU'}
        {r.deaths > 0 ? ` · ${r.deaths} ${r.deaths === 1 ? 'MORTE' : 'MORTES'}` : ''}
      </small>
    </>
  );
}

/**
 * Pódio da sala e votação da revanche. Todo mundo vota em "jogar de novo" ou sai; quando todos
 * que ficaram votaram, a sala volta ao lobby com as mesmas regras e o líder pode começar
 * (mudando as regras, se quiser). Os outros aguardam.
 */
export function Final({ snapshot }: { snapshot: RoomSnapshot }) {
  const me = useMeId();
  const message = useRoom((s) => s.message);
  const [closing, setClosing] = useState(false);
  const impostor =
    snapshot.game === 'impostor' || (snapshot.game === 'eco' && snapshot.mode === 'leader');
  const eco = snapshot.game === 'eco';
  const desmorona = snapshot.game === 'desmorona';
  const foxgp = snapshot.game === 'foxgp';
  const bola = snapshot.game === 'bola';
  const atravessa = snapshot.game === 'atravessa' ? snapshot.atravessa : undefined;
  /** Siga o Líder: no pódio entra a porcentagem (média das rodadas) e a soma de acertos; as notas de cada rodada não aparecem antes. */
  const hits = snapshot.eco?.hits;
  const max = snapshot.settings.rounds * 10;
  const mine = snapshot.members.find((m) => m.id === me);
  const voted = !!mine?.rematch;
  const guest = useIsGuest();
  const here = snapshot.members.filter((m) => m.connected);
  const votes = here.filter((m) => m.rematch).length;

  const rows = snapshot.final ?? [];
  const myRow = rows.find((r) => r.userId === me);
  const nameOf = (r: { userId: string; username: string }) =>
    r.userId.startsWith('guest:') ? r.username : at(r.username);

  /** O resultado de cada um, no formato do jogo. */
  const score = (r: (typeof rows)[number]) =>
    foxgp ? (
      <small className="mono">{snapshot.foxgp?.finish[r.userId] !== undefined ? `${r.placement}º` : 'DNF'}</small>
    ) : desmorona ? (
      <small className="mono">{r.placement === 1 ? 'VENCEU' : 'CAIU'}</small>
    ) : bola ? (
      <small className="mono">
        {Math.round(r.totalTenths / 10)} {Math.round(r.totalTenths / 10) === 1 ? 'gol' : 'gols'} do
        time
      </small>
    ) : atravessa ? (
      <AtravessaScore info={atravessa} id={r.userId} />
    ) : (
      <>
        {hits || !eco ? (r.totalTenths / 10).toFixed(1) : Math.round(r.totalTenths / 10)}
        <small className="mono">
          {hits
            ? `% · ${hits[r.userId] ?? 0} ${(hits[r.userId] ?? 0) === 1 ? 'acerto' : 'acertos'}`
            : eco
              ? ' passos'
              : impostor
                ? ' pts'
                : `/${max}`}
        </small>
      </>
    );

  return (
    <section className="rmf" style={themeVars(snapshot.game)} data-testid="room-final">
      <header className="rmf-hero">
        <GameCover game={snapshot.game} label={false} />
        <div>
          <span className="rmf-tag mono">FIM DA PARTIDA</span>
          <h1>{ROOM_GAME_LABEL[snapshot.game] ?? 'Sala'}</h1>
        </div>
      </header>
      <div className="rmf-cols">
        <div className="rmf-main">
          <RoomPodium
            rows={rows}
            me={me}
            nameOf={nameOf}
            score={(r) => score(rows.find((x) => x.userId === r.userId) ?? (r as (typeof rows)[number]))}
            swatch={atravessa ? (r) => roomColor(snapshot, r.userId) : undefined}
            testId="final-podium"
          />
          {myRow && myRow.placement > 1 && (
            <p className="rmf-me mono">Você ficou em {myRow.placement}º lugar</p>
          )}
          {guest && <GuestNotice />}
          <p className="mono rmf-hint">Partida de sala: não entra no ranking.</p>
        </div>

        <div className="rmf-side">
          <section className="rmf-card" aria-label="Jogar de novo">
            <div className="rmf-vote-head">
              <h2>Jogar de novo?</h2>
              <span className="mono">
                {votes} de {here.length}
              </span>
            </div>
            <ul className="rmf-chips">
              {snapshot.members.map((m) => (
                <li key={m.id} className={`rmf-chip${m.rematch ? ' on' : ''}${m.connected ? '' : ' off'}`}>
                  {at(m.username)}
                  <small className="mono">
                    {!m.connected ? 'SEM CONEXÃO' : m.rematch ? 'QUER' : 'PENSANDO'}
                  </small>
                </li>
              ))}
            </ul>
            <p className="mono rmf-hint">
              {voted
                ? 'Seu voto foi enviado. Quando todo mundo votar, o líder libera o começo.'
                : 'Quando todo mundo votar, o líder libera o começo. Quem não quer, sai.'}
            </p>
          </section>

          {message && (
            <p className="acc-failure mono" role="alert">
              {message}
            </p>
          )}
          <div className="rmf-actions">
            <button
              type="button"
              className={`rmf-main-btn${voted ? ' ghost' : ''}`}
              data-sfx="toggle"
              aria-checked={voted}
              onClick={() => sendRoom('vote', { again: !voted })}
            >
              {voted ? 'Mudei de ideia' : 'Jogar de novo'}
            </button>
            <div className="rmf-leave">
              <button type="button" className="rmf-link" data-sfx="back" onClick={leaveRoom}>
                Sair da sala
              </button>
              {mine?.isHost && (
                <button type="button" className="rmf-link danger" data-sfx="remove" onClick={() => setClosing(true)}>
                  Encerrar sala
                </button>
              )}
            </div>
            <ConfirmDialog
              open={closing}
              title="Encerrar a sala?"
              text="Todo mundo que está na sala será removido e a sala deixa de existir."
              confirmLabel="Encerrar"
              confirmSfx="remove"
              onConfirm={() => {
                setClosing(false);
                closeRoom();
              }}
              onCancel={() => setClosing(false)}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
