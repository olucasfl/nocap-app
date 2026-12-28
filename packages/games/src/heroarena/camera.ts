import { HA_CAM } from './constants';
import type { HaVec, HaWorld } from './world';

/** Para onde o herói olha (e atira): yaw 0 olha para -Z, pitch positivo olha para cima. */
export function haAimDir(yaw: number, pitch: number): HaVec {
  const c = Math.cos(pitch);
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
}

export interface HaCameraPose {
  pos: HaVec;
  /** Ponto para onde a câmera olha (o ombro do herói, não o meio do corpo: o herói fica de lado na tela). */
  look: HaVec;
  /** Pivô (dentro do herói) e onde a câmera ficaria sem parede: o web suaviza a distância entre os dois. */
  pivot: HaVec;
  want: HaVec;
  /** Fração (0 a 1) do caminho pivô -> `want` que a colisão deixou livre. */
  free: number;
}

/**
 * Câmera em terceira pessoa por cima do ombro, com colisão: se uma parede (ou um carro) estiver entre o herói e a
 * câmera, ela se aproxima em vez de atravessar. `pitch` positivo olha para cima (a câmera desce).
 * Pura em relação ao desenho: o web só copia `pos` e `look` para a câmera do Three.
 */
export function haCameraPose(world: HaWorld, feet: HaVec, yaw: number, pitch: number, excludeId?: number): HaCameraPose {
  const p = Math.min(Math.max(pitch, HA_CAM.minPitch), HA_CAM.maxPitch);
  const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  const pivot = { x: feet.x, y: feet.y + HA_CAM.pivotY, z: feet.z };
  const look = { x: pivot.x + right.x * HA_CAM.shoulder, y: pivot.y, z: pivot.z + right.z * HA_CAM.shoulder };
  const back = haAimDir(yaw, p);
  const want = {
    x: look.x - back.x * HA_CAM.dist,
    y: look.y - back.y * HA_CAM.dist,
    z: look.z - back.z * HA_CAM.dist,
  };

  // O raio sai do pivô (dentro do herói) até a posição desejada, passando pelo ombro.
  const dx = want.x - pivot.x, dy = want.y - pivot.y, dz = want.z - pivot.z;
  const dist = Math.hypot(dx, dy, dz);
  const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
  const hit = world.rayCast(pivot, dir, dist, excludeId);
  if (hit === null) return { pos: want, look, pivot, want, free: 1 };
  const d = Math.max(hit - HA_CAM.margin, 0.35);
  return { pos: { x: pivot.x + dir.x * d, y: pivot.y + dir.y * d, z: pivot.z + dir.z * d }, look, pivot, want, free: d / dist };
}
