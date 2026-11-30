import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from '@tanstack/react-router';
import { GameCover } from '@/components/GameCover';
import { activityText } from '@/lib/activity';
import type { Friend } from '@/lib/friends';
import { ROOM_GAME_LABEL } from '@/lib/invites';
import { useRoomEntry } from '@/lib/my-room';
import { queueInvites, type RoomGame } from '@/lib/rooms';
import { JoinFriendRoom, friendRoomCode } from '@/components/JoinFriendRoom';
import { NicknameDialog } from '@/components/NicknameDialog';
import { RoomConflictDialog } from '@/components/RoomConflictDialog';
import './friend-call.css';

/** Os jogos que se pode chamar para uma sala; o primeiro (sala do Fox Cap!) deixa a escolha para dentro da sala. */
export const CALL_GAMES: { game: RoomGame; hint?: string }[] = [
  { game: 'foxcap', hint: 'Você escolhe o jogo dentro da sala' },
  { game: 'golf' },
  { game: 'foxgp' },
  { game: 'bola' },
  { game: 'pingpong' },
  { game: 'atravessa' },
  { game: 'desmorona' },
  { game: 'foxshot' },
  { game: 'color' },
  { game: 'time' },
  { game: 'eco' },
  { game: 'impostor' },
];

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="fc-backdrop" onClick={onClose}>
      <div className="fc" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <button ref={close} type="button" className="fc-x" aria-label="Fechar" onClick={onClose}>
          ×
        </button>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Um amigo online na Home: quem é, o que está fazendo e as ações (spec 091, P3). */
export function FriendCard({ friend, onClose, onCall }: { friend: Friend; onClose: () => void; onCall: () => void }) {
  const navigate = useNavigate();
  const doing = activityText(friend.activity);
  const roomCode = friendRoomCode(friend.activity);
  return (
    <Sheet label={`Amigo ${friend.username}`} onClose={onClose}>
      <div className="fc-head">
        <span className="fc-av" aria-hidden="true">
          {friend.username.charAt(0).toUpperCase()}
          <i />
        </span>
        <div>
          <b className="fc-name">@{friend.username}</b>
          <span className="fc-st mono" data-testid="fc-status">
            {doing ? `online · ${doing}` : 'online'}
          </span>
        </div>
      </div>
      <div className="fc-actions">
        {roomCode && <JoinFriendRoom code={roomCode} className="fc-act pri" testId="fc-join" />}
        <button
          type="button"
          className={`fc-act${roomCode ? '' : ' pri'}`}
          data-testid="fc-call"
          onClick={() => {
            onClose();
            onCall();
          }}
        >
          Chamar para uma sala
        </button>
        <button
          type="button"
          className="fc-act"
          data-testid="fc-profile"
          onClick={() => {
            onClose();
            void navigate({ to: '/amigos/$username', params: { username: friend.username } });
          }}
        >
          Ver perfil
        </button>
      </div>
    </Sheet>
  );
}

/**
 * Chamar uma ou várias pessoas para uma sala (spec 091, P3): escolhe o jogo, cria a sala e manda o convite para todas de
 * uma vez (a sala cuida do limite de convites). Sem conta ou sem apelido, o app pergunta antes, como em "Criar sala".
 */
export function CallSheet({ usernames, onClose, onDone }: { usernames: string[]; onClose: () => void; onDone: () => void }) {
  const entry = useRoomEntry();
  const [game, setGame] = useState<RoomGame>('foxcap');
  const go = async () => {
    // o convite sai assim que a sala abrir, mesmo que antes a pessoa precise dar o apelido ou sair de outra sala
    queueInvites(usernames);
    const ok = await entry.create(game);
    if (ok) onDone();
  };
  return (
    <>
      <Sheet label="Chamar para uma sala" onClose={onClose}>
        <h2 className="fc-title">Chamar {usernames.length === 1 ? `@${usernames[0]}` : `${usernames.length} amigos`}</h2>
        <p className="fc-sub">Escolha o jogo. A sala é criada e o convite chega para {usernames.length === 1 ? 'a pessoa' : 'todos'} de uma vez.</p>
        <div className="fc-games" role="radiogroup" aria-label="Jogo da sala">
          {CALL_GAMES.map(({ game: g, hint }) => (
            <button
              key={g}
              type="button"
              role="radio"
              aria-checked={game === g}
              className={`fc-game${game === g ? ' on' : ''}`}
              data-testid={`call-${g}`}
              onClick={() => setGame(g)}
            >
              <GameCover game={g} label={false} />
              <span>
                <b>{ROOM_GAME_LABEL[g]}</b>
                {hint && <small>{hint}</small>}
              </span>
            </button>
          ))}
        </div>
        {entry.error && (
          <p className="fc-err" role="alert">
            {entry.error}
          </p>
        )}
        <button type="button" className="fc-act pri fc-go" data-testid="call-go" disabled={entry.busy} onClick={() => void go()}>
          {entry.busy ? 'Criando a sala...' : 'Criar sala e chamar'}
        </button>
      </Sheet>
      <NicknameDialog nick={entry.nick} />
      <RoomConflictDialog
        open={!!entry.conflict}
        code={entry.conflict?.code ?? null}
        onBack={entry.backToCurrent}
        onLeave={() => void entry.leaveAndContinue()}
        onCancel={entry.dismissConflict}
      />
    </>
  );
}
