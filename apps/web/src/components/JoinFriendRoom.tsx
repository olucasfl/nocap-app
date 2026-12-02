import { NicknameDialog } from '@/components/NicknameDialog';
import { RoomConflictDialog } from '@/components/RoomConflictDialog';
import { WatchOffer } from '@/components/WatchOffer';
import type { Activity } from '@/lib/activity';
import { apiClient } from '@/lib/api-client';
import { useRoomEntry } from '@/lib/my-room';
import { useState } from 'react';

/** Código da sala em que o amigo está, quando ele deixou a atividade à mostra (spec 091). */
export const friendRoomCode = (a: Activity | null | undefined): string | null =>
  a?.state === 'room' && a.code && /^[A-Z]{4}$/.test(a.code) ? a.code : null;

/**
 * "Entrar na sala dele": entra na sala do amigo; se estiver cheia ou já começou, oferece assistir.
 * Cuida do apelido (sem conta) e de quem já está em outra sala.
 */
export function JoinFriendRoom({ code, className = 'btn alt', testId = 'join-friend-room' }: { code: string; className?: string; testId?: string }) {
  const entry = useRoomEntry();
  const [gone, setGone] = useState(false);
  const [checking, setChecking] = useState(false);
  // a presença atrasa alguns segundos: antes de entrar, confere se a sala ainda existe (e se já começou)
  const go = async () => {
    setChecking(true);
    try {
      const st = await apiClient.get<{ open: boolean; playing: boolean }>(`/me/room/open/${code}`);
      if (!st.open) return setGone(true);
      setGone(false);
      await (st.playing ? entry.watch(code) : entry.join(code));
    } catch {
      await entry.join(code); // sem resposta da checagem: tenta entrar e o erro explica
    } finally {
      setChecking(false);
    }
  };
  return (
    <>
      <button type="button" className={className} data-testid={testId} data-sfx="roomJoin" disabled={entry.busy || checking} onClick={() => void go()}>
        {entry.busy || checking ? 'Entrando...' : 'Entrar na sala dele'}
      </button>
      {gone && (
        <p className="fc-err" role="alert" data-testid="join-friend-gone">
          Essa sala já acabou.
        </p>
      )}
      {entry.error && (
        <p className="fc-err" role="alert" data-testid="join-friend-error">
          {entry.error}
        </p>
      )}
      <WatchOffer error={entry.error} errorCode={entry.errorCode} code={code} busy={entry.busy} onWatch={(c) => void entry.watch(c)} />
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
