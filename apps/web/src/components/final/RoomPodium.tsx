import type { ReactNode } from 'react';
import './room-podium.css';

export interface PodiumRow {
  userId: string;
  username: string;
  placement: number;
}

const MEDAL = ['ouro', 'prata', 'bronze'] as const;

/**
 * Fim de partida de uma sala (spec 091): quem ganhou em destaque, pódio em degraus com medalhas (empates dividem o
 * degrau) e o resto em lista. Usa as cores do jogo (`--rp-a` e `--rp-b`, de `themeVars`). O resultado de cada um vem em
 * `score`, no formato do jogo.
 */
export function RoomPodium({
  rows,
  me,
  nameOf,
  score,
  swatch,
  testId,
}: {
  rows: PodiumRow[];
  me?: string | null;
  nameOf: (r: PodiumRow) => string;
  score: (r: PodiumRow) => ReactNode;
  swatch?: (r: PodiumRow) => string | undefined;
  testId?: string;
}) {
  const winners = rows.filter((r) => r.placement === 1);
  const steps = [2, 1, 3]
    .map((place) => ({ place, rows: rows.filter((r) => r.placement === place) }))
    .filter((x) => x.rows.length > 0);
  const rest = rows.filter((r) => r.placement > 3);
  const iWon = !!me && winners.some((w) => w.userId === me);
  return (
    <section className="rpd" aria-label="Resultado final" data-testid={testId}>
      <h2 className="rpd-winner">
        <small className="mono">{iWon ? 'VOCÊ VENCEU' : winners.length > 1 ? 'EMPATE NO TOPO' : 'VENCEDOR'}</small>
        {winners.map((r) => nameOf(r)).join(' e ') || 'Sem vencedor'}
      </h2>
      <ol className="rpd-podium" aria-label="Pódio">
        {steps.map(({ place, rows: group }) => (
          <li key={place} className={`step p${place}`}>
            <span className="medal" data-medal={MEDAL[place - 1]} aria-label={`${place}º lugar`}>
              {place}
            </span>
            {group.map((r) => (
              <b key={r.userId} className={`name${r.userId === me ? ' me' : ''}`}>
                {swatch?.(r) && <i className="sw" style={{ background: swatch(r) }} aria-hidden="true" />}
                {nameOf(r)}
              </b>
            ))}
            <span className="pts mono">{score(group[0]!)}</span>
          </li>
        ))}
      </ol>
      {rest.length > 0 && (
        <ol className="rpd-rows" start={4}>
          {rest.map((r) => (
            <li key={r.userId} className={r.userId === me ? 'me' : ''}>
              <span className="pos mono">{r.placement}</span>
              <b>{nameOf(r)}</b>
              <span className="mono">{score(r)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
