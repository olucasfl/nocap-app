/**
 * Modos da Arena de Heróis (spec 093, fase 5). Todos valem para treino offline e sala online; nenhum entra em ranking.
 * `killLimit` e `seconds` em 0 significam "sem limite".
 */
export interface HaMode {
  id: 'treino' | 'abates' | 'tempo';
  name: string;
  desc: string;
  /** Quem chegar a este número de abates vence. */
  killLimit: number;
  /** Quando o tempo acaba vence quem tem mais abates. */
  seconds: number;
}

export const HA_MODES: readonly HaMode[] = [
  { id: 'treino', name: 'Treino livre', desc: 'Sem fim: teste poderes e combos no seu ritmo.', killLimit: 0, seconds: 0 },
  { id: 'abates', name: 'Primeiro a 10', desc: 'Quem chegar a 10 abates primeiro vence.', killLimit: 10, seconds: 0 },
  { id: 'tempo', name: '3 minutos', desc: 'Quem tiver mais abates quando o tempo acabar vence.', killLimit: 0, seconds: 180 },
];

export const haMode = (id: string): HaMode => HA_MODES.find((m) => m.id === id) ?? HA_MODES[0]!;

/** Dificuldade dos bots: 0 fácil, 1 médio, 2 difícil. */
export const HA_BOT_LEVELS = ['Fácil', 'Médio', 'Difícil'] as const;
export type HaBotLevel = 0 | 1 | 2;
