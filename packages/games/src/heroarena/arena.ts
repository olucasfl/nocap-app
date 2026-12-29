import { haMap } from './maps';
import type { HaQuat, HaVec, HaWorld } from './world';

export interface HaBox { c: HaVec; h: HaVec; rot?: HaQuat }

const rotX = (a: number): HaQuat => ({ x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2) });

/**
 * Arena de teste: chão, muros, escada, rampa, torre e um canto fechado. É dado puro (o web desenha as mesmas caixas
 * que o servidor usa de colisor), então desenho e colisão nunca se separam.
 */
export const HA_ARENA_BOXES: HaBox[] = [
  { c: { x: 0, y: -0.5, z: 0 }, h: { x: 40, y: 0.5, z: 40 } },
  // Muros do perímetro.
  { c: { x: 0, y: 3, z: -40.5 }, h: { x: 41, y: 3, z: 0.5 } },
  { c: { x: 0, y: 3, z: 40.5 }, h: { x: 41, y: 3, z: 0.5 } },
  { c: { x: -40.5, y: 3, z: 0 }, h: { x: 0.5, y: 3, z: 40 } },
  { c: { x: 40.5, y: 3, z: 0 }, h: { x: 0.5, y: 3, z: 40 } },
  // Escada de 4 degraus de 0,25 m.
  { c: { x: 6, y: 0.125, z: -6 }, h: { x: 2, y: 0.125, z: 0.5 } },
  { c: { x: 6, y: 0.25, z: -7 }, h: { x: 2, y: 0.25, z: 0.5 } },
  { c: { x: 6, y: 0.375, z: -8 }, h: { x: 2, y: 0.375, z: 0.5 } },
  { c: { x: 6, y: 0.5, z: -9 }, h: { x: 2, y: 0.5, z: 0.5 } },
  // Plataforma de 1 m no fim da escada e uma rampa de 30 graus.
  { c: { x: 6, y: 0.5, z: -12 }, h: { x: 3, y: 0.5, z: 2.5 } },
  { c: { x: -8, y: 1.6, z: -6 }, h: { x: 2.5, y: 0.15, z: 5 }, rot: rotX(0.52) },
  // Torre (muro alto) e prédio para a câmera encostar.
  { c: { x: -12, y: 8, z: 10 }, h: { x: 3, y: 8, z: 3 } },
  { c: { x: 14, y: 3, z: 12 }, h: { x: 5, y: 3, z: 0.4 } },
  { c: { x: 9, y: 3, z: 8 }, h: { x: 0.4, y: 3, z: 4 } },
];

/** Caixas e "carros" empilhados para empurrar e arremessar (só o servidor simula). */
export const HA_PROP_SPAWNS: Array<{ c: HaVec; h: HaVec; density: number }> = [
  { c: { x: -3, y: 0.5, z: 4 }, h: { x: 0.5, y: 0.5, z: 0.5 }, density: 0.6 },
  { c: { x: -3, y: 1.5, z: 4 }, h: { x: 0.5, y: 0.5, z: 0.5 }, density: 0.6 },
  { c: { x: 3, y: 0.5, z: 5 }, h: { x: 0.5, y: 0.5, z: 0.5 }, density: 0.6 },
  { c: { x: 0, y: 0.6, z: 8 }, h: { x: 1.1, y: 0.6, z: 2.2 }, density: 0.5 },
  { c: { x: 5, y: 0.6, z: 10 }, h: { x: 1.1, y: 0.6, z: 2.2 }, density: 0.5 },
];

/** Vagas de nascimento (pés), voltadas para o centro. */
export const HA_SPAWNS: HaVec[] = [
  { x: -6, y: 0.1, z: 20 },
  { x: 6, y: 0.1, z: 20 },
  { x: -20, y: 0.1, z: 0 },
  { x: 20, y: 0.1, z: 0 },
  { x: -14, y: 0.1, z: -20 },
  { x: 14, y: 0.1, z: -20 },
  { x: 0, y: 0.1, z: -28 },
  { x: 0, y: 0.1, z: 28 },
];

/** Monta o cenário. `props: false` é a previsão do aparelho (só o que é fixo). IDs das coisas começam em 1000. */
export function haLoadArena(world: HaWorld, props: boolean, mapId?: string): void {
  // com mapa (spec 094) carrega as caixas dele; sem mapa é a arena antiga com caixas para empurrar
  if (mapId) {
    for (const b of haMap(mapId).boxes) world.addStaticBox(b.c, b.h, b.rot);
    return;
  }
  for (const b of HA_ARENA_BOXES) world.addStaticBox(b.c, b.h, b.rot);
  if (!props) return;
  HA_PROP_SPAWNS.forEach((p, i) => world.addProp(1000 + i, p.c, p.h, p.density));
}
