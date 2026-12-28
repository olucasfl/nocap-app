import type { HaPlayerState, HaVec } from './world';

/** Animação que cada aparelho desenha para um herói (vai no quadro, 1 número). */
export const HA_ACT = { none: 0, punch: 1, hurt: 2, dead: 3, cast: 4 } as const;
export type HaAct = (typeof HA_ACT)[keyof typeof HA_ACT];

/**
 * Combate corpo a corpo da fase 2 (spec 093). Números de jogo, em ticks de 1/60 s. O servidor decide tudo: o aparelho
 * só pede "soco" e desenha o que o quadro disser.
 */
export const HA_COMBAT = {
  maxHp: 100,
  /** Do apertar do botão até o soco acertar (a "preparação" da animação). */
  punchWindup: 8,
  /** Do apertar até poder socar de novo. */
  punchCooldown: 30,
  /** Quanto a animação de soco dura no quadro. */
  punchAnim: 22,
  /** Esfera do soco: centro `punchReach` à frente do peito, raio `punchRadius`. */
  punchReach: 0.8,
  punchRadius: 0.6,
  punchDamage: 12,
  /** Empurrão horizontal (m/s) e para cima. */
  punchKnock: 8,
  punchKnockUp: 3.5,
  hurtAnim: 14,
  /** Morto: tempo até nascer de novo. */
  respawn: 180,
} as const;

/** Frente do herói (yaw 0 olha para -Z, como em `movePlayer`). */
export const haForward = (yaw: number): { x: number; z: number } => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });

/** Altura do peito (m sobre os pés), de onde sai o soco. */
export const HA_CHEST_Y = 1.1;

/**
 * O soco de `att` acerta `tgt`? Esfera à frente do peito contra o corpo do alvo (um segmento vertical de raio 0,35).
 * Não olha parede: quem chama confere a linha de visão.
 */
export function haPunchHits(att: HaPlayerState, tgt: HaPlayerState): boolean {
  const f = haForward(att.yaw);
  const c: HaVec = { x: att.x + f.x * HA_COMBAT.punchReach, y: att.y + HA_CHEST_Y, z: att.z + f.z * HA_COMBAT.punchReach };
  const segLo = tgt.y + 0.35;
  const segHi = tgt.y + 1.45;
  const cy = Math.min(Math.max(c.y, segLo), segHi);
  const d = Math.hypot(c.x - tgt.x, c.y - cy, c.z - tgt.z);
  return d <= HA_COMBAT.punchRadius + 0.35;
}

/** Tipos de poder. Cada herói monta o kit com dois deles (spec 093, seção do kit). */
export type HaAbilityKind = 'blast' | 'dash' | 'leap' | 'pull' | 'slam' | 'guard' | 'thunder';

export interface HaAbility {
  kind: HaAbilityKind;
  /** Nome na tela (pt-BR). */
  name: string;
  /** Recarga e preparação, em ticks. */
  cd: number;
  windup: number;
  damage: number;
  /** Alcance (m) do raio ou do ponto onde cai; `radius` é a área (ou a largura do raio). */
  range: number;
  radius: number;
  /** Empurrão horizontal e vertical (m/s) no alvo (ou impulso em si, nos poderes de movimento). */
  knock: number;
  knockUp: number;
  /** Quanto tempo dura o efeito de guarda (ticks). */
  duration: number;
}

const ab = (a: Partial<HaAbility> & Pick<HaAbility, 'kind' | 'name' | 'cd'>): HaAbility =>
  ({ windup: 10, damage: 0, range: 0, radius: 0, knock: 0, knockUp: 0, duration: 0, ...a });

/**
 * Kit de cada herói, pela vaga mod 4 (a mesma conta do visual no navegador):
 * 0 Armadura, 1 Tecelão, 2 Bastião, 3 Estrondo. Índice 0 = tecla Q, 1 = tecla E.
 * Todos são originais; os nomes e os números são de jogo, para ajustar jogando.
 */
export const HA_KITS: HaAbility[][] = [
  [
    ab({ kind: 'blast', name: 'Rajada', cd: 150, windup: 12, damage: 20, range: 22, radius: 0.55, knock: 9, knockUp: 3 }),
    ab({ kind: 'dash', name: 'Impulso', cd: 210, windup: 4, knock: 17, knockUp: 1.5 }),
  ],
  [
    ab({ kind: 'pull', name: 'Fio', cd: 180, windup: 10, damage: 6, range: 15, radius: 0.6, knock: 15, knockUp: 3 }),
    ab({ kind: 'leap', name: 'Salto', cd: 150, windup: 4, knock: 7, knockUp: 12 }),
  ],
  [
    ab({ kind: 'guard', name: 'Guarda', cd: 360, windup: 4, duration: 150 }),
    ab({ kind: 'slam', name: 'Impacto', cd: 240, windup: 14, damage: 16, radius: 3.4, knock: 10, knockUp: 6 }),
  ],
  [
    ab({ kind: 'thunder', name: 'Trovão', cd: 240, windup: 18, damage: 24, range: 7, radius: 3, knock: 4, knockUp: 9 }),
    ab({ kind: 'dash', name: 'Investida', cd: 180, windup: 4, knock: 15, knockUp: 1 }),
  ],
];

/** Dano que passa quando o herói está na guarda. */
export const HA_GUARD_TAKES = 0.3;
/** Quantos ticks um efeito visual fica no quadro (o aparelho descarta repetidos pelo número). */
export const HA_EVENT_TICKS = 40;
/** Animação de lançar um poder dura isto (ticks). */
export const HA_CAST_ANIM = 24;

/** Efeitos que o servidor manda para o aparelho desenhar (raio, anel, relâmpago, aura). */
export const HA_FX = { beam: 1, ring: 2, bolt: 3, aura: 4, pull: 5 } as const;
export type HaFxKind = (typeof HA_FX)[keyof typeof HA_FX];
export interface HaEvent {
  id: number;
  kind: HaFxKind;
  /** Quem lançou (vaga). */
  who: number;
  /** Tick em que nasceu. */
  tick: number;
  a: HaVec;
  b: HaVec;
}

/** Distância do ponto `p` à semirreta de `o` na direção `d` (unitária), até `len`. Devolve a distância ao longo do raio e a lateral. */
export function haRayToPoint(o: HaVec, d: HaVec, len: number, p: HaVec): { along: number; side: number } {
  const dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z;
  const along = Math.min(Math.max(dx * d.x + dy * d.y + dz * d.z, 0), len);
  const cx = o.x + d.x * along, cy = o.y + d.y * along, cz = o.z + d.z * along;
  return { along, side: Math.hypot(p.x - cx, p.y - cy, p.z - cz) };
}
