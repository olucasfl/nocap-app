import type { ReactNode } from 'react';
import { GameCoverAny } from '@/components/GameCoverAny';
import { JoinFriendRoom, friendRoomCode } from '@/components/JoinFriendRoom';
import { activityText, GAME_LABELS, type Activity } from '@/lib/activity';
import { avatarColorOf, favoriteLabel, memberSince } from '@/lib/profile';
import { streakLabel, type Stats } from '@/lib/stats';
import './profile-v2.css';

/** Cartão de identidade: avatar com a cor escolhida, nome, frase, estado e "membro desde" (igual no meu perfil e no do amigo). */
export function ProfileHero({
  username,
  title,
  bio,
  avatarColor,
  status,
  online,
  since,
  actions,
}: {
  username: string;
  /** O nome em destaque (no perfil de amigo é o @usuário). */
  title: string;
  bio?: string;
  avatarColor?: number | null;
  /** "Online agora", "Visto há 2 h"… */
  status?: string;
  online?: boolean;
  since?: string | null;
  actions?: ReactNode;
}) {
  const color = avatarColorOf(username, avatarColor);
  return (
    <section className={`pfv-hero${online ? ' on' : ''}`} data-testid="profile-hero">
      <div className="pfv-avatar" style={{ background: color }} aria-hidden="true">
        {title.replace(/^@/, '').trim().charAt(0).toUpperCase() || '?'}
        {online && <i className="pfv-dot" />}
      </div>
      <div className="pfv-id">
        <h1 className="pfv-name">{title}</h1>
        {status && <span className={`pfv-pill mono${online ? ' on' : ''}`}>{status.toUpperCase()}</span>}
        {bio ? <p className="pfv-bio" data-testid="profile-bio">{bio}</p> : null}
        {since && <span className="pfv-since mono">{memberSince(since)}</span>}
      </div>
      {actions && <div className="pfv-actions">{actions}</div>}
    </section>
  );
}

/** Os quatro números do perfil: partidas, dias seguidos, melhor sequência e o jogo que mais joga. */
export function Highlights({ stats, hidden }: { stats: Stats | null | undefined; hidden?: boolean }) {
  if (hidden || !stats) {
    return (
      <p className="pfv-hidden mono" data-testid="records-hidden">
        Esta pessoa escolheu não mostrar números e recordes.
      </p>
    );
  }
  const byGame = new Map<string, number>();
  for (const m of stats.modes) byGame.set(m.game, (byGame.get(m.game) ?? 0) + m.matches);
  const total = [...byGame.values()].reduce((a, b) => a + b, 0);
  const top = [...byGame.entries()].sort((a, b) => b[1] - a[1])[0];
  return (
    <dl className="pfv-stats" aria-label="Destaques">
      <div>
        <dt className="mono">Partidas</dt>
        <dd>{total.toLocaleString('pt-BR')}</dd>
      </div>
      <div>
        <dt className="mono">Dias seguidos</dt>
        <dd>{streakLabel(stats.visit.current)}</dd>
      </div>
      <div>
        <dt className="mono">Melhor sequência</dt>
        <dd>{streakLabel(stats.visit.best)}</dd>
      </div>
      <div>
        <dt className="mono">Mais joga</dt>
        <dd className="small">{top && top[1] > 0 ? (GAME_LABELS[top[0]] ?? top[0]) : '-'}</dd>
      </div>
    </dl>
  );
}

/** "Agora": o que a pessoa está fazendo, grande, com a capa do jogo. Só aparece quando está online e deixou à mostra. */
export function NowCard({ activity }: { activity: Activity | null | undefined }) {
  if (!activity) return null;
  const text = activityText(activity) ?? 'No menu';
  const code = friendRoomCode(activity);
  return (
    <section className="pfv-card pfv-now" aria-label="Agora" data-testid="now-card">
      {activity.state === 'game' && activity.game ? <GameCoverAny game={activity.game} /> : <span className="pfv-now-dot" aria-hidden="true" />}
      <div>
        <span className="mono pfv-kicker">AGORA</span>
        <b>{text.charAt(0).toUpperCase() + text.slice(1)}</b>
        {code && <JoinFriendRoom code={code} className="btn alt pfv-btn" testId="now-join" />}
      </div>
    </section>
  );
}

/** O jogo favorito escolhido pela pessoa, com a capa. */
export function FavoriteCard({ game }: { game: string | null | undefined }) {
  const label = favoriteLabel(game);
  if (!game || !label) return null;
  return (
    <section className="pfv-card pfv-fav" aria-label="Jogo favorito" data-testid="favorite-card">
      <GameCoverAny game={game} />
      <div>
        <span className="mono pfv-kicker">JOGO FAVORITO</span>
        <b>{label}</b>
      </div>
    </section>
  );
}
