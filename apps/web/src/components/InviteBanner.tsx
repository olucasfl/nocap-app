import { useEffect, useState } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RoomConflictDialog } from '@/components/RoomConflictDialog';
import { useAuth } from '@/lib/auth';
import { sfx } from '@/lib/sfx';
import {
  INVITES_POLL_MS,
  declineInvite,
  fetchInvites,
  inviteIsDead,
  inviteDetail,
  inviteQueue,
  inviteText,
  muteInviter,
  mutedInviters,
  pickCurrent,
} from '@/lib/invites';
import { GameCover } from '@/components/GameCover';
import { canWatchError } from '@/components/WatchOffer';
import { relationBadge, type CardRelation } from '@/components/PlayerCard';
import { fetchFriends } from '@/lib/friends';
import { useMyRoom, useRoomEntry } from '@/lib/my-room';
import './invite-banner.css';

/**
 * Aviso de convite para sala, em qualquer tela (menos dentro da própria sala). Mostra um por vez:
 * quando a pessoa aceita ou recusa, entra o próximo da fila, com o som de novo. Quem já está em
 * outra sala pode aceitar também: o app pergunta se quer sair da atual. O app consulta o servidor
 * a cada poucos segundos (não há push ainda).
 */
export function InviteBanner() {
  const user = useAuth((s) => s.user);
  const onRoomPage = useRouterState({ select: (s) => s.location.pathname.startsWith('/sala') });
  const mine = useMyRoom();
  const queryClient = useQueryClient();
  const entry = useRoomEntry();
  // "Recusar" e "Entrar" somem só neste aparelho; o convite continua até a sala fechar.
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [shownId, setShownId] = useState<string | null>(null);

  const invites = useQuery({
    queryKey: ['invites'],
    queryFn: fetchInvites,
    enabled: !!user && !onRoomPage,
    refetchInterval: INVITES_POLL_MS,
    // Aba em segundo plano também recebe (o navegador só espaça os intervalos).
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
    retry: false,
  });

  const decline = useMutation({
    mutationFn: (id: string) => declineInvite(id),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['invites'] }),
  });

  // O convite para a sala em que a pessoa já está não faz sentido.
  const friends = useQuery({ queryKey: ['friends'], queryFn: fetchFriends, enabled: !!user && !onRoomPage });
  const ignored = mutedInviters();
  const queue = inviteQueue(invites.data ?? [], dismissed)
    .filter((i) => i.code !== mine?.code)
    .filter((i) => !ignored.has(i.from.username));
  const current = user && !onRoomPage ? pickCurrent(queue, shownId) : null;
  const currentId = current?.id ?? null;

  useEffect(() => {
    setShownId(currentId);
    if (currentId) sfx.notify();
  }, [currentId]);

  const conflict = (
    <RoomConflictDialog
      open={!!entry.conflict}
      code={entry.conflict?.code ?? null}
      onBack={entry.backToCurrent}
      onLeave={() => void entry.leaveAndContinue()}
      onCancel={entry.dismissConflict}
    />
  );
  if (!current) return conflict;

  const waiting = queue.length - 1;
  const gone = (id: string) => setDismissed((d) => new Set(d).add(id));

  const accept = async () => {
    // Se não entrar, o convite fica (com o motivo escrito nele) para tentar de novo.
    const ok = current.playing ? await entry.watch(current.code) : await entry.join(current.code);
    if (ok) gone(current.id);
  };
  const refuse = () => {
    gone(current.id);
    entry.clearError();
    decline.mutate(current.id);
  };

  // Sala que fechou, lotou ou começou: não tem como entrar, então só resta fechar o aviso.
  const dead = inviteIsDead(entry.error, entry.errorCode);
  const from = current.from.username;
  const rel: CardRelation = friends.data?.friends.some((f) => f.username === from)
    ? 'friends'
    : friends.data?.incoming.some((f) => f.username === from)
      ? 'incoming'
      : friends.data?.outgoing.some((f) => f.username === from)
        ? 'outgoing'
        : 'none';
  const badge = relationBadge(rel);
  const ignore = () => {
    muteInviter(from, 1);
    gone(current.id);
    entry.clearError();
    decline.mutate(current.id);
  };

  return (
    <>
      <div className="invite" role="alert" data-testid="invite-popup">
        <div className="invite-head">
          <GameCover game={current.game} label={false} />
          <div className="invite-who">
            <span className="invite-text">{entry.error || inviteText(current)}</span>
            {!entry.error && <span className="invite-detail mono">{inviteDetail(current)}</span>}
            {!entry.error && badge && <span className={`lb3-rel ${badge.tone} invite-rel`}>{badge.text}</span>}
          </div>
        </div>
        {waiting > 0 && !entry.error && (
          <span className="mono invite-more">
            + {waiting} {waiting === 1 ? 'CONVITE ESPERANDO' : 'CONVITES ESPERANDO'}
          </span>
        )}
        <div className="invite-actions">
          {dead ? (
            <>
              {canWatchError(entry.error, entry.errorCode) && (
                <button type="button" className="invite-btn" data-sfx="roomJoin" data-testid="invite-watch" disabled={entry.busy} onClick={() => void entry.watch(current.code).then((ok) => ok && gone(current.id))}>
                  {entry.busy ? 'Entrando...' : 'Assistir'}
                </button>
              )}
              <button type="button" className="invite-btn ghost" data-sfx="back" onClick={refuse}>
                Fechar
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="invite-btn"
                data-sfx="roomJoin"
                disabled={entry.busy}
                onClick={() => void accept()}
              >
                {entry.busy ? 'Entrando...' : entry.error ? 'Tentar de novo' : current.playing ? 'Assistir' : 'Entrar'}
              </button>
              <button
                type="button"
                className="invite-btn ghost"
                data-sfx="cancel"
                disabled={entry.busy}
                onClick={refuse}
              >
                Recusar
              </button>
            </>
          )}
        </div>
        {!dead && !entry.error && (
          <button type="button" className="invite-ignore mono" data-testid="invite-ignore" onClick={ignore}>
            Ignorar @{from} por 1 h
          </button>
        )}
      </div>
      {conflict}
    </>
  );
}
