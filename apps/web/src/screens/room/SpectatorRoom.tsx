import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { RoomPodium } from '@/components/final/RoomPodium';
import { themeOf, themeVars } from '@/lib/game-theme';
import { GameCover } from '@/components/GameCover';
import { PeopleList } from '@/components/PeopleList';
import { ROOM_GAME_LABEL } from '@/lib/invites';
import { useRoomEntry } from '@/lib/my-room';
import { at, leaveRoom, serverNow, useMeId, type RoomSnapshot } from '@/lib/rooms';
import './spectator-room.css';

interface Row {
  id: string;
  label: string;
  value: string;
}

/** O placar ao vivo de cada jogo, só com o que a sala já mostra a todos (nada secreto). */
export function liveRows(s: RoomSnapshot): { title: string; rows: Row[] } | null {
  const name = (id: string) => {
    const m = s.members.find((x) => x.id === id);
    return m ? (m.guest ? m.username : at(m.username)) : '?';
  };
  if (s.game === 'golf' && s.golf) {
    const g = s.golf;
    const rows = s.members
      .map((m) => ({ id: m.id, label: name(m.id), total: g.totals[m.id] ?? 0, now: g.strokes[m.id] ?? 0, st: g.status[m.id] ?? 0 }))
      .sort((a, b) => a.total - b.total)
      .map((r) => ({ id: r.id, label: r.label, value: `${r.total} tacadas${g.stage === 'play' ? ` · neste buraco ${r.now}${r.st === 2 ? ' (no buraco)' : r.st === 3 ? ' (acabou)' : ''}` : ''}` }));
    return { title: s.phase === 'final' ? 'Placar' : `Buraco ${g.hole + 1} de ${g.levels.length}`, rows };
  }
  if (s.game === 'pingpong' && s.pingpong?.players) {
    const p = s.pingpong;
    return { title: 'Placar', rows: p.players!.map((id, i) => ({ id, label: name(id), value: String(p.score[i] ?? 0) })) };
  }
  if (s.game === 'atravessa' && s.atravessa) {
    const a = s.atravessa;
    const src = a.roundMeters ?? a.totals;
    if (src) {
      return {
        title: a.roundMeters ? 'Metros nesta rodada' : 'Total',
        rows: Object.entries(src)
          .sort((x, y) => y[1] - x[1])
          .map(([id, v]) => ({ id, label: name(id), value: `${Math.round(v)} m` })),
      };
    }
  }
  if (s.game === 'desmorona' && s.desmorona) {
    const d = s.desmorona;
    return { title: 'Quem ainda está de pé', rows: s.members.map((m) => ({ id: m.id, label: name(m.id), value: d.dead[m.id] !== undefined ? 'caiu' : 'de pé' })) };
  }
  if (s.game === 'eco' && s.eco) {
    const alive = new Set(s.eco.alive);
    return { title: 'Na disputa', rows: s.members.map((m) => ({ id: m.id, label: name(m.id), value: alive.has(m.id) ? 'na disputa' : 'fora' })) };
  }
  if (s.game === 'foxshot' && s.foxshot?.score) {
    return { title: 'Placar', rows: s.foxshot.score.map((r) => ({ id: r.id, label: r.name, value: `${r.points} pontos · ${r.kills} abates` })) };
  }
  if (s.game === 'impostor' && s.mesa?.session) {
    return { title: 'Ranking da sessão', rows: s.mesa.session.ranking.map((r) => ({ id: r.id, label: name(r.id), value: `${r.points} pontos` })) };
  }
  return null;
}

const PHASE: Record<string, string> = {
  lobby: 'Esperando o líder começar',
  show: 'Partida em andamento',
  pick: 'Partida em andamento',
  reveal: 'Resultado da rodada',
  play: 'Partida em andamento',
  final: 'Fim da partida',
};

/**
 * A tela de quem ASSISTE a sala (spec 091, item 12): o que a sala mostra a todos (fase, tempo, placar ao vivo, quem está
 * na sala) sem nada secreto e sem poder agir, com as cores do jogo. No fim, pódio com medalhas e quem ganhou em destaque.
 * "Entrar para jogar" fica sempre à vista embaixo quando há vaga no lobby ou no fim.
 */
export function SpectatorRoom({ snapshot }: { snapshot: RoomSnapshot }) {
  const navigate = useNavigate();
  const entry = useRoomEntry();
  const me = useMeId();
  const [, tick] = useState(0);
  useEffect(() => {
    const i = window.setInterval(() => tick((n) => n + 1), 500);
    return () => window.clearInterval(i);
  }, []);
  // a lista de pessoas só existe na tela quando aberta (no PC já vem aberta): nada escondido fica no meio do caminho do toque
  const [peopleOpen, setPeopleOpen] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(min-width: 900px)').matches);
  const theme = themeOf(snapshot.game);
  const live = liveRows(snapshot);
  const left = snapshot.round?.endsAt ? Math.max(0, snapshot.round.endsAt - serverNow()) : null;
  const full = snapshot.members.length >= snapshot.maxPlayers;
  const canJoin = (snapshot.phase === 'lobby' || snapshot.phase === 'final') && !full;
  const playing = snapshot.phase !== 'lobby' && snapshot.phase !== 'final';
  const exit = () => void navigate({ to: '/' }).then(() => leaveRoom());
  const joinToPlay = async () => {
    const code = snapshot.code;
    await leaveRoom();
    await entry.join(code);
  };
  const final = snapshot.phase === 'final' ? (snapshot.final ?? []) : null;
  return (
    <section
      className="spr"
      data-testid="spectator-room"
      aria-label="Assistindo a sala"
      style={{ ['--sp-a' as string]: theme.a, ['--sp-b' as string]: theme.b, ...themeVars(snapshot.game) }}
    >
      <header className="spr-hero">
        <GameCover game={snapshot.game} label={false} />
        <div className="spr-hero-txt">
          <span className="spr-chip mono">ASSISTINDO</span>
          <h1>{ROOM_GAME_LABEL[snapshot.game] ?? 'Sala'}</h1>
          <span className="mono sp-code">Sala {snapshot.code} · {snapshot.members.length} jogando</span>
        </div>
      </header>

      <p className={`spr-phase${playing ? ' live' : ''}`} data-testid="sp-phase">
        {playing && <i className="spr-dot" aria-hidden="true" />}
        <span>
          {PHASE[snapshot.phase] ?? 'Partida em andamento'}
          {snapshot.round && playing ? ` · rodada ${snapshot.round.index + 1} de ${snapshot.round.total}` : ''}
          {left !== null && playing ? ` · ${Math.ceil(left / 1000)} s` : ''}
        </span>
      </p>

      {final && (
        <RoomPodium
          rows={final}
          me={me}
          nameOf={(r) => at(r.username)}
          score={(r) => final.find((x) => x.userId === r.userId)?.totalTenths ?? 0}
          testId="sp-final"
        />
      )}

      {live && !final && (
        <section className="spr-card" aria-label={live.title}>
          <h2>{live.title}</h2>
          <ol className="spr-rows" data-testid="sp-live">
            {live.rows.map((r, i) => (
              <li key={r.id} className={i === 0 ? 'lead' : ''}>
                <span className="spr-pos mono">{i + 1}</span>
                <b>{r.label}</b>
                <span className="mono">{r.value}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <details className="spr-card sp-people" open={peopleOpen} onToggle={(e) => setPeopleOpen(e.currentTarget.open)}>
        <summary>
          <h2>Quem está na sala · {snapshot.members.length}</h2>
        </summary>
        {peopleOpen && <PeopleList snapshot={snapshot} me={me} />}
      </details>

      <div className="spr-actions">
        {entry.error && (
          <p className="acc-failure mono" role="alert">
            {entry.error}
          </p>
        )}
        {canJoin ? (
          <button type="button" className="spr-join" data-testid="sp-join" disabled={entry.busy} onClick={() => void joinToPlay()}>
            {entry.busy ? 'Entrando...' : 'Entrar para jogar'}
          </button>
        ) : (
          <p className="spr-hint mono" data-testid="sp-hint">
            {full && !playing ? 'A sala está cheia. Continue assistindo: se abrir uma vaga, o botão aparece aqui.' : 'Você entra para jogar no próximo lobby, se houver vaga.'}
          </p>
        )}
        <button type="button" className="spr-leave" data-testid="sp-leave" onClick={exit}>
          Parar de assistir
        </button>
      </div>
    </section>
  );
}
