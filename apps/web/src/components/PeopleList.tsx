import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchFriends } from '@/lib/friends';
import { useAuth } from '@/lib/auth';
import { at, type RoomMember, type RoomSnapshot } from '@/lib/rooms';
import { FoxAvatar } from '@/components/HubArt';
import { PlayerCard, relationBadge, type CardRelation } from '@/components/PlayerCard';
import './people-list.css';

const FALLBACK_FUR = ['#ff7d26', '#4d8dff', '#33c27f', '#ff9ecf', '#ffd23f', '#9a5cff', '#2fd6d0', '#e5303a'];

/** Como eu me relaciono com cada pessoa da sala (uma consulta só para a lista inteira). */
export function useRelations() {
  const signedIn = useAuth((s) => s.user !== null);
  const list = useQuery({ queryKey: ['friends'], queryFn: fetchFriends, enabled: signedIn });
  const d = list.data;
  return (m: RoomMember, me: string | undefined): CardRelation => {
    if (m.guest) return 'guest';
    if (m.id === me) return 'none';
    if (d?.friends.some((f) => f.username === m.username)) return 'friends';
    if (d?.incoming.some((f) => f.username === m.username)) return 'incoming';
    if (d?.outgoing.some((f) => f.username === m.username)) return 'outgoing';
    return 'none';
  };
}

/**
 * Lista única de pessoas da sala (spec 091, item 24): avatar, nome, selo de amizade, líder, pronto e conexão. Tocar numa
 * pessoa abre o cartão. Os jogos acrescentam o que é deles (time, cor) pelo `extra`.
 */
export function PeopleList({
  snapshot,
  me,
  extra,
  furOf,
}: {
  snapshot: RoomSnapshot;
  me: string | undefined;
  /** Texto do jogo ao lado do nome (ex.: o time). */
  extra?: (m: RoomMember) => string | null;
  /** Cor da raposa de cada um, quando o jogo tem. */
  furOf?: (m: RoomMember) => string | undefined;
}) {
  const relationOf = useRelations();
  const [open, setOpen] = useState<RoomMember | null>(null);
  const viewerGuest = useAuth((s) => s.user === null);
  const watchers = snapshot.spectators ?? [];
  return (
    <div className="pl" data-testid="people-list">
      <ul className="pl-list">
        {snapshot.members.map((m, i) => {
          const rel = relationOf(m, me);
          const badge = m.id === me || viewerGuest ? null : relationBadge(rel);
          const state = !m.connected ? 'Sem conexão' : m.isHost ? 'Líder' : m.ready ? 'Pronto' : null;
          const note = extra?.(m);
          return (
            <li key={m.id} className={`pl-row${m.connected ? '' : ' off'}${m.id === me ? ' me' : ''}`}>
              <span className="pl-fox" aria-hidden="true">
                <FoxAvatar fur={furOf?.(m) ?? FALLBACK_FUR[i % FALLBACK_FUR.length]!} />
              </span>
              <span className="pl-main">
                <b className="pl-name">
                  {m.guest ? m.username : at(m.username)}
                  {m.id === me ? ' (você)' : ''}
                </b>
                <span className="pl-sub mono">{[state, note].filter(Boolean).join(' · ') || 'Na sala'}</span>
              </span>
              {badge && <span className={`lb3-rel ${badge.tone}`}>{badge.text}</span>}
              {m.id !== me && (
                <button type="button" className="pl-hit" aria-label={`Abrir o cartão de ${m.username}`} data-sfx="tab" data-testid="pl-open" onClick={() => setOpen(m)} />
              )}
            </li>
          );
        })}
      </ul>
      {watchers.length > 0 && (
        <p className="pl-watch mono" data-testid="pl-watchers">
          {watchers.length} {watchers.length === 1 ? 'pessoa assistindo' : 'pessoas assistindo'}
        </p>
      )}
      {open && (
        <PlayerCard
          m={open}
          snapshot={snapshot}
          me={me}
          relation={relationOf(open, me)}
          fur={furOf?.(open) ?? FALLBACK_FUR[snapshot.members.indexOf(open) % FALLBACK_FUR.length]!}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
