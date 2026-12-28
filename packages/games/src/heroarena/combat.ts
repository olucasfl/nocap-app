import type { HaPlayerState, HaVec } from './world';

/** Animação que cada aparelho desenha para um herói (vai no quadro, 1 número). */
export const HA_ACT = { none: 0, punch: 1, hurt: 2, dead: 3 } as const;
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
