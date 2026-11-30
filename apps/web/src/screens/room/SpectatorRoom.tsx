import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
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

const PHASE: Record<string, string> = { lobby: 'No lobby, esperando o líder começar', show: 'Partida em andamento', pick: 'Partida em andamento', reveal: 'Resultado da rodada', play: 'Partida em andamento', final: 'Fim da partida' };

/**
 * A tela de quem ASSISTE a sala (spec 091, item 12): o que a sala mostra a todos (fase, tempo, placar ao vivo, quem está
 * na sala) sem nada secreto e sem poder agir. No lobby e no fim, "Entrar para jogar" leva ao jogo quando há vaga.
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
  const live = liveRows(snapshot);
  const left = snapshot.round?.endsAt ? Math.max(0, snapshot.round.endsAt - serverNow()) : null;
  const full = snapshot.members.length >= snapshot.maxPlayers;
  const canJoin = (snapshot.phase === 'lobby' || snapshot.phase === 'final') && !full;
  const exit = () => void navigate({ to: '/' }).then(() => leaveRoom());
  const joinToPlay = async () => {
    const code = snapshot.code;
    await leaveRoom();
    await entry.join(code);
  };
  return (
    <section className="sp" data-testid="spectator-room" aria-label="Assistindo a sala">
      <header className="sp-head">
        <span className="sp-chip mono">ASSISTINDO</span>
        <h1>{ROOM_GAME_LABEL[snapshot.game] ?? 'Sala'}</h1>
        <span className="mono sp-code">Sala {snapshot.code}</span>
      </header>
      <p className="sp-phase" data-testid="sp-phase">
        {PHASE[snapshot.phase] ?? 'Partida em andamento'}
        {snapshot.round && snapshot.phase !== 'lobby' && snapshot.phase !== 'final' ? ` · rodada ${snapshot.round.index + 1} de ${snapshot.round.total}` : ''}
        {left !== null && snapshot.phase !== 'lobby' && snapshot.phase !== 'final' ? ` · ${Math.ceil(left / 1000)} s` : ''}
      </p>

      {live && (
        <section className="sp-card" aria-label={live.title}>
          <h2>{live.title}</h2>
          <ol className="sp-rows" data-testid="sp-live">
            {live.rows.map((r, i) => (
              <li key={r.id}>
                <span className="sp-pos mono">{i + 1}</span>
                <b>{r.label}</b>
                <span className="mono">{r.value}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {snapshot.phase === 'final' && snapshot.final && (
        <section className="sp-card" aria-label="Resultado final">
          <h2>Resultado final</h2>
          <ol className="sp-rows" data-testid="sp-final">
            {snapshot.final.map((r) => (
              <li key={r.userId}>
                <span className="sp-pos mono">{r.placement}</span>
                <b>{at(r.username)}</b>
                <span className="mono">{r.totalTenths}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="sp-card" aria-label="Pessoas na sala">
        <h2>Na sala · {snapshot.members.length}</h2>
        <PeopleList snapshot={snapshot} me={me} />
      </section>

      <div className="sp-actions">
        {canJoin ? (
          <button type="button" className="btn alt" data-testid="sp-join" disabled={entry.busy} onClick={() => void joinToPlay()}>
            Entrar para jogar
          </button>
        ) : (
          <p className="sp-hint mono" data-testid="sp-hint">
            {full && (snapshot.phase === 'lobby' || snapshot.phase === 'final') ? 'A sala está cheia: continue assistindo ou volte quando abrir uma vaga.' : 'Quem assiste entra para jogar no próximo lobby, se houver vaga.'}
          </p>
        )}
        {entry.error && (
          <p className="acc-failure mono" role="alert">
            {entry.error}
          </p>
        )}
        <button type="button" className="btn ghost" data-testid="sp-leave" onClick={exit}>
          Parar de assistir
        </button>
      </div>
    </section>
  );
}
