/**
 * Modos da Arena de Heróis (spec 093 fase 5, spec 094). Todos valem para treino offline e sala online; nenhum entra em
 * ranking. `killLimit` e `seconds` em 0 significam "sem limite".
 */
export type HaModeKind = 'free' | 'rounds' | 'hill' | 'ffa' | 'horde' | 'training';

export interface HaMode {
  id: 'treino' | 'livre' | 'abates' | 'tempo' | 'duelo' | 'dominacao' | 'ffa' | 'horda';
  name: string;
  desc: string;
  /** Quem chegar a este número de abates vence. */
  killLimit: number;
  /** Quando o tempo acaba vence quem tem mais abates. */
  seconds: number;
  kind: HaModeKind;
  /** Mapa que o modo carrega (vazio = a arena antiga com caixas para empurrar). */
  map: string;
  /** Times: 0 = cada um por si; 2 = azul contra vermelho. */
  teams: 0 | 2;
  /** Mínimo e máximo de heróis recomendados. */
  min: number;
  max: number;
  /** Modos antigos que ficam fora da lista da tela. */
  legacy?: boolean;
  /** Linha curta de regra para o lobby. */
  rule: string;
}

/** Melhor de 5 rodadas: quem vencer 3 leva. */
export const HA_ROUNDS = { wins: 3, seconds: 90, between: 240, zoneSeconds: 25, zoneMin: 5, zoneDps: 7 } as const;
/** Dominação: progresso por tick com 1 pessoa na zona, ganho extra por pessoa e tempo máximo. */
export const HA_HILL = { rate: 100 / (45 * 60), extra: 0.35, decay: 0.02, seconds: 480 } as const;
/** Orbs do caos: cura, carga de Ultimate e tempo para voltar. */
export const HA_ORB = { heal: 40, ult: 45, respawn: 15 * 60, radius: 1.4 } as const;
/** Horda: quantos inimigos vivos no máximo, pausa entre ondas e a cada quantas ondas vem chefe. */
export const HA_HORDE = { maxAlive: 12, gap: 300, bossEvery: 3, combatWindow: 240 } as const;

const m = (x: Omit<HaMode, 'min' | 'max' | 'rule'> & Partial<Pick<HaMode, 'min' | 'max' | 'rule'>>): HaMode => ({ min: 1, max: 8, rule: '', ...x });

export const HA_MODES: readonly HaMode[] = [
  m({ id: 'duelo', name: 'Duelo e Arena 2v2', kind: 'rounds', map: 'bifrost', teams: 2, killLimit: 0, seconds: 0, min: 2, max: 4,
    desc: 'Melhor de 5 rodadas de 90 s na Ponte Bifrost. Se o tempo acabar, a zona de morte súbita fecha no centro.', rule: 'Vença 3 rodadas.' }),
  m({ id: 'dominacao', name: 'Dominação', kind: 'hill', map: 'torre', teams: 2, killLimit: 0, seconds: HA_HILL.seconds, min: 2, max: 8,
    desc: 'Segure a zona central do heliporto. Disputa para o avanço e a prorrogação só acaba com a zona livre.', rule: 'Chegue a 100% e termine livre.' }),
  m({ id: 'ffa', name: 'Caos todos contra todos', kind: 'ffa', map: 'cruzamento', teams: 0, killLimit: 15, seconds: 0, min: 2, max: 8,
    desc: 'Mata-mata frenético até 15 abates, com orbs de cura e de carga de Ultimate pelo cruzamento.', rule: 'Primeiro a 15 abates.' }),
  m({ id: 'horda', name: 'Horda infinita', kind: 'horde', map: 'reator', teams: 0, killLimit: 0, seconds: 0, min: 1, max: 4,
    desc: 'Ondas crescentes de drones, chefe a cada 3 ondas, pontuação e combo. Sozinho ou em dupla.', rule: 'Aguente o máximo de ondas.' }),
  m({ id: 'treino', name: 'Treino livre', kind: 'training', map: 'danger', teams: 0, killLimit: 0, seconds: 0, min: 1, max: 1,
    desc: 'Sala de simulação: troque de herói na hora, recarga infinita e bonecos com medidor de DPS.', rule: 'Sem fim, sem recarga.' }),
  m({ id: 'livre', name: 'Livre', kind: 'free', map: '', teams: 0, killLimit: 0, seconds: 0, legacy: true, desc: 'Sem fim (arena antiga, para testes).' }),
  m({ id: 'abates', name: 'Primeiro a 10', kind: 'free', map: '', teams: 0, killLimit: 10, seconds: 0, legacy: true, desc: 'Quem chegar a 10 abates primeiro vence.' }),
  m({ id: 'tempo', name: '3 minutos', kind: 'free', map: '', teams: 0, killLimit: 0, seconds: 180, legacy: true, desc: 'Quem tiver mais abates quando o tempo acabar vence.' }),
];

/** Modos que aparecem na tela. */
export const HA_MODES_SHOWN: readonly HaMode[] = HA_MODES.filter((x) => !x.legacy);

export const haMode = (id: string): HaMode => HA_MODES.find((x) => x.id === id) ?? HA_MODES.find((x) => x.id === 'treino')!;

/** Dificuldade dos bots: 0 fácil, 1 médio, 2 difícil. */
export const HA_BOT_LEVELS = ['Fácil', 'Médio', 'Difícil'] as const;
export type HaBotLevel = 0 | 1 | 2;
