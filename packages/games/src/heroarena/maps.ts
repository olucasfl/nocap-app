export interface HaBoxLite { c: HaVec; h: HaVec; rot?: HaQuat }

import type { HaQuat, HaVec } from './world';

/**
 * As 5 arenas da Arena de Heróis (spec 094): uma por modo. Dado puro: o servidor usa as caixas de colisor e o
 * aparelho desenha as mesmas, então desenho e colisão nunca se separam. Cada caixa tem uma `tag` que diz ao
 * desenho que material usar (piso, parede, runa, prédio...).
 */
export type HaMapId = 'bifrost' | 'torre' | 'cruzamento' | 'reator' | 'danger';

export type HaTag = 'floor' | 'wall' | 'pillar' | 'rune' | 'deck' | 'building' | 'roof' | 'car' | 'rail' | 'core' | 'pad' | 'step' | 'ramp' | 'tower' | 'crane';

export interface HaMapBox extends HaBoxLite { tag: HaTag }

export interface HaMap {
  id: HaMapId;
  name: string;
  /** Uma frase para a miniatura no lobby. */
  blurb: string;
  boxes: HaMapBox[];
  /** Nascimentos por time (pés). Time 0 e 1; em todos-contra-todos usa-se `ffa`. */
  teamSpawns: [HaVec[], HaVec[]];
  ffa: HaVec[];
  /** Pontos altos para o balanço de teia (o Tecelão se prende ao mais próximo). */
  anchors: HaVec[];
  /** Ponto de captura (centro e raio) quando o modo usa. */
  point?: { c: HaVec; r: number };
  /** Pontos fixos de orbs (cura e Ultimate). */
  orbs: HaVec[];
  /** Portais de onde saem os inimigos da horda. */
  portals: HaVec[];
  /** Plataformas que lançam para cima (dutos de ventilação). */
  pads: Array<{ c: HaVec; r: number; v: number }>;
  /** Raio da arena (m) a partir do centro: base da zona de morte súbita. */
  radius: number;
  /** Abaixo disto o herói cai no vazio e morre. */
  voidY: number;
  /** Marcas de distância no chão (m): só o treino. */
  marks: number[];
  /** Cores do tema (o desenho escolhe materiais e céu por aqui). */
  theme: { sky: number; fog: number; fogNear: number; fogFar: number; sun: number; accent: number; accent2: number };
}

const q = (x: number, y: number, z: number, w: number): HaQuat => ({ x, y, z, w });
const rotY = (a: number): HaQuat => q(0, Math.sin(a / 2), 0, Math.cos(a / 2));

const v = (x: number, y: number, z: number): HaVec => ({ x, y, z });
const bx = (tag: HaTag, x: number, y: number, z: number, hx: number, hy: number, hz: number, rot?: HaQuat): HaMapBox =>
  ({ tag, c: v(x, y, z), h: v(hx, hy, hz), ...(rot ? { rot } : {}) });

/** Caixa com o TOPO em `top` (mais legível para plataformas): vai de `top - 2*hy` até `top`. */
const slab = (tag: HaTag, x: number, top: number, z: number, hx: number, hy: number, hz: number): HaMapBox =>
  bx(tag, x, top - hy, z, hx, hy, hz);

/** Escada de degraus de ~0,3 m subindo de `y0` a `y0 + h` ao longo de `len` (cada degrau vai da base `y0` até o topo). */
function stairs(x: number, y0: number, z0: number, w: number, len: number, h: number, dir: '+z' | '-z' | '+x' | '-x'): HaMapBox[] {
  const n = Math.max(1, Math.round(h / 0.3));
  const out: HaMapBox[] = [];
  for (let i = 0; i < n; i++) {
    const top = y0 + ((i + 1) * h) / n;
    const d = ((i + 0.5) * len) / n;
    const half = len / n / 2;
    const cy = (top + y0) / 2, hh = (top - y0) / 2;
    if (dir === '+z') out.push(bx('step', x, cy, z0 + d, w / 2, hh, half));
    else if (dir === '-z') out.push(bx('step', x, cy, z0 - d, w / 2, hh, half));
    else if (dir === '+x') out.push(bx('step', x + d, cy, z0, half, hh, w / 2));
    else out.push(bx('step', x - d, cy, z0, half, hh, w / 2));
  }
  return out;
}

/** Moldura de muros ao redor de um quadrado de meia-aresta `s` (altura `hy`*2). */
function frame(tag: HaTag, sx: number, sz: number, hy: number): HaMapBox[] {
  return [
    bx(tag, 0, hy, -sz - 0.5, sx + 1, hy, 0.5), bx(tag, 0, hy, sz + 0.5, sx + 1, hy, 0.5),
    bx(tag, -sx - 0.5, hy, 0, 0.5, hy, sz), bx(tag, sx + 0.5, hy, 0, 0.5, hy, sz),
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 1. Ponte Bifrost e Cidadela de Asgard (Duelo 1x1 e Arena 2x2)
// ---------------------------------------------------------------------------------------------------------------
const bifrost: HaMap = {
  id: 'bifrost',
  name: 'Ponte Bifrost',
  blurb: 'Ponte dourada sobre o vazio, pilares rúnicos e plataformas nas pontas.',
  boxes: [
    // ponte principal e passarela central mais alta (a "dourada reflexiva")
    slab('floor', 0, 0, 0, 16, 2, 38),
    slab('deck', 0, 0.35, 0, 3.2, 0.35, 30),
    // plataformas das pontas (nascimento), com escada para a ponte
    slab('deck', 0, 2.1, 31, 10, 0.6, 7),
    slab('deck', 0, 2.1, -31, 10, 0.6, 7),
    ...stairs(-5, 0, 18, 4, 6, 2.1, '+z'), ...stairs(5, 0, 18, 4, 6, 2.1, '+z'), ...stairs(-5, 0, -18, 4, 6, 2.1, '-z'), ...stairs(5, 0, -18, 4, 6, 2.1, '-z'),
    // 4 pilares rúnicos laterais de cobertura contra projéteis
    bx('pillar', -9, 2.6, -9, 1.1, 2.6, 1.1), bx('pillar', 9, 2.6, -9, 1.1, 2.6, 1.1),
    bx('pillar', -9, 2.6, 9, 1.1, 2.6, 1.1), bx('pillar', 9, 2.6, 9, 1.1, 2.6, 1.1),
    // runas baixas de meia cobertura no centro
    bx('rune', -4.5, 0.7, 0, 0.6, 0.7, 2.2), bx('rune', 4.5, 0.7, 0, 0.6, 0.7, 2.2),
    // corrimões baixos nas bordas
    bx('rail', -16.2, 0.55, 0, 0.25, 0.55, 38), bx('rail', 16.2, 0.55, 0, 0.25, 0.55, 38),
    // arcos de fundo (parede alta que fecha as pontas)
    bx('wall', 0, 5, 38.5, 16.5, 5, 0.5), bx('wall', 0, 5, -38.5, 16.5, 5, 0.5),
  ].flat(),
  teamSpawns: [
    [v(-5, 2.3, 31), v(5, 2.3, 31), v(0, 2.3, 33)],
    [v(5, 2.3, -31), v(-5, 2.3, -31), v(0, 2.3, -33)],
  ],
  ffa: [v(-5, 2.3, 31), v(5, 2.3, 31), v(-5, 2.3, -31), v(5, 2.3, -31), v(-12, 0.1, 0), v(12, 0.1, 0), v(0, 0.5, 14), v(0, 0.5, -14)],
  anchors: [v(-9, 5.4, -9), v(9, 5.4, -9), v(-9, 5.4, 9), v(9, 5.4, 9), v(0, 10, 38), v(0, 10, -38)],
  orbs: [],
  portals: [],
  pads: [],
  radius: 30,
  voidY: -14,
  marks: [],
  theme: { sky: 0x0a0a22, fog: 0x1a1240, fogNear: 60, fogFar: 220, sun: 0xffd89a, accent: 0xffc84a, accent2: 0x4ad0ff },
};

// ---------------------------------------------------------------------------------------------------------------
// 2. Cobertura da Torre Tech (Dominação)
// ---------------------------------------------------------------------------------------------------------------
const torre: HaMap = {
  id: 'torre',
  name: 'Heliporto da Torre',
  blurb: 'Terraço molhado com a zona de captura rebaixada no centro e passarelas em dois níveis.',
  boxes: [
    // terraço com um fosso quadrado no centro (a zona de captura, 1,6 m abaixo): 4 lajes ao redor + piso do fosso
    slab('floor', 0, 0, -26, 40, 2, 14), slab('floor', 0, 0, 26, 40, 2, 14),
    slab('floor', -26, 0, 0, 14, 2, 12), slab('floor', 26, 0, 0, 14, 2, 12),
    slab('floor', 0, -1.6, 0, 12, 2, 12),
    // degraus para descer ao fosso nos 4 lados
    ...stairs(0, -1.6, -8, 6, 4, 1.6, '-z'), ...stairs(0, -1.6, 8, 6, 4, 1.6, '+z'),
    ...stairs(-8, -1.6, 0, 6, 4, 1.6, '-x'), ...stairs(8, -1.6, 0, 6, 4, 1.6, '+x'),
    // passarelas elevadas (nível 2) nas laterais, com escada nas pontas
    slab('deck', -28, 4, 0, 3, 0.4, 26), slab('deck', 28, 4, 0, 3, 0.4, 26),
    ...stairs(-28, 0, 34, 4, 8, 4, '-z'), ...stairs(28, 0, -34, 4, 8, 4, '+z'),
    ...stairs(-28, 0, -34, 4, 8, 4, '+z'), ...stairs(28, 0, 34, 4, 8, 4, '-z'),
    // cobertura em L e caixas de ar-condicionado
    bx('pillar', -14, 1.5, -14, 1.5, 1.5, 1.5), bx('pillar', 14, 1.5, -14, 1.5, 1.5, 1.5),
    bx('pillar', -14, 1.5, 14, 1.5, 1.5, 1.5), bx('pillar', 14, 1.5, 14, 1.5, 1.5, 1.5),
    // guindastes e antenas altas (pontos de teia)
    bx('crane', -34, 11, -34, 0.5, 11, 0.5), bx('crane', 34, 11, -34, 0.5, 11, 0.5),
    bx('crane', -34, 11, 34, 0.5, 11, 0.5), bx('crane', 34, 11, 34, 0.5, 11, 0.5),
    // dutos de ventilação (jump pads): só visual, o lançamento vem de `pads`
    bx('pad', -20, 0.15, -20, 1.6, 0.15, 1.6), bx('pad', 20, 0.15, 20, 1.6, 0.15, 1.6),
    // parapeito do terraço
    ...frame('rail', 40, 40, 0.6),
  ],
  teamSpawns: [
    [v(-34, 0.1, -20), v(-34, 0.1, -14), v(-30, 0.1, -26), v(-30, 0.1, -10)],
    [v(34, 0.1, 20), v(34, 0.1, 14), v(30, 0.1, 26), v(30, 0.1, 10)],
  ],
  ffa: [v(-34, 0.1, -20), v(34, 0.1, 20), v(-34, 0.1, 20), v(34, 0.1, -20)],
  anchors: [v(-34, 20, -34), v(34, 20, -34), v(-34, 20, 34), v(34, 20, 34), v(-28, 6, 0), v(28, 6, 0)],
  point: { c: v(0, -1.6, 0), r: 6 },
  orbs: [],
  portals: [],
  pads: [{ c: v(-20, 0.3, -20), r: 1.8, v: 16 }, { c: v(20, 0.3, 20), r: 1.8, v: 16 }],
  radius: 40,
  voidY: -14,
  marks: [],
  theme: { sky: 0x05070f, fog: 0x0a1020, fogNear: 50, fogFar: 200, sun: 0x9fc8ff, accent: 0x38e8ff, accent2: 0xff3a5a },
};

// ---------------------------------------------------------------------------------------------------------------
// 3. Cruzamento de Nova York, noite neon (Caos todos contra todos)
// ---------------------------------------------------------------------------------------------------------------
const bld = (x: number, z: number, hx: number, hz: number, top: number): HaMapBox[] => [
  slab('building', x, top, z, hx, top / 2, hz),
  slab('roof', x, top + 0.3, z, hx + 0.3, 0.15, hz + 0.3),
];
const cruzamento: HaMap = {
  id: 'cruzamento',
  name: 'Cruzamento Neon',
  blurb: 'Noite de neon em Nova York: quatro prédios, viaduto no meio e orbs nas esquinas.',
  boxes: [
    slab('floor', 0, 0, 0, 46, 2, 46),
    // 4 prédios nas esquinas, de 7 m: sobe-se por jump pad ou balançando a teia
    ...bld(-30, -30, 12, 12, 7), ...bld(30, -30, 12, 12, 7), ...bld(-30, 30, 12, 12, 7), ...bld(30, 30, 12, 12, 7),
    // viaduto central elevado ao longo de X, com rampas e pilares
    slab('deck', 0, 4.2, 0, 18, 0.4, 3.5),
    ...stairs(-32, 0, 0, 6, 14, 4.2, '+x'), ...stairs(32, 0, 0, 6, 14, 4.2, '-x'),
    bx('pillar', -10, 2, 3, 0.7, 2, 0.7), bx('pillar', 10, 2, 3, 0.7, 2, 0.7), bx('pillar', -10, 2, -3, 0.7, 2, 0.7), bx('pillar', 10, 2, -3, 0.7, 2, 0.7),
    // carros blindados como cobertura
    bx('car', -8, 0.9, 16, 1.1, 0.9, 2.3), bx('car', 10, 0.9, -16, 1.1, 0.9, 2.3),
    bx('car', 16, 0.9, 9, 2.3, 0.9, 1.1), bx('car', -16, 0.9, -9, 2.3, 0.9, 1.1),
    bx('car', 0, 0.9, 24, 2.3, 0.9, 1.1), bx('car', 0, 0.9, -24, 2.3, 0.9, 1.1),
    // postes e outdoors (pontos de teia)
    bx('crane', -14, 8, 14, 0.4, 8, 0.4), bx('crane', 14, 8, -14, 0.4, 8, 0.4),
    bx('crane', 14, 8, 14, 0.4, 8, 0.4), bx('crane', -14, 8, -14, 0.4, 8, 0.4),
    bx('pad', -16, 0.15, -16, 1.6, 0.15, 1.6), bx('pad', 16, 0.15, -16, 1.6, 0.15, 1.6), bx('pad', -16, 0.15, 16, 1.6, 0.15, 1.6), bx('pad', 16, 0.15, 16, 1.6, 0.15, 1.6),
    ...frame('wall', 46, 46, 5),
  ],
  teamSpawns: [[v(-8, 0.1, 40), v(8, 0.1, 40)], [v(-8, 0.1, -40), v(8, 0.1, -40)]],
  ffa: [v(-8, 0.1, 40), v(8, 0.1, 40), v(-8, 0.1, -40), v(8, 0.1, -40), v(-40, 0.1, 8), v(-40, 0.1, -8), v(40, 0.1, 8), v(40, 0.1, -8)],
  anchors: [v(-14, 16, 14), v(14, 16, -14), v(14, 16, 14), v(-14, 16, -14), v(-30, 12, -30), v(30, 12, -30), v(-30, 12, 30), v(30, 12, 30)],
  orbs: [v(-14, 0.6, 0), v(14, 0.6, 0), v(0, 0.6, 14), v(0, 0.6, -14)],
  portals: [],
  pads: [{ c: v(-16, 0.3, -16), r: 1.6, v: 21 }, { c: v(16, 0.3, -16), r: 1.6, v: 21 }, { c: v(-16, 0.3, 16), r: 1.6, v: 21 }, { c: v(16, 0.3, 16), r: 1.6, v: 21 }],
  radius: 46,
  voidY: -14,
  marks: [],
  theme: { sky: 0x070512, fog: 0x14082a, fogNear: 40, fogFar: 150, sun: 0xff7ad9, accent: 0xff3fa8, accent2: 0x35e6ff },
};

// ---------------------------------------------------------------------------------------------------------------
// 4. Reator subterrâneo em colapso (Sobrevivência / horda)
// ---------------------------------------------------------------------------------------------------------------
const reatorWalls = (): HaMapBox[] => {
  // octógono de muros: 8 segmentos a 28 m do centro
  const out: HaMapBox[] = [];
  const R = 30, half = R * Math.tan(Math.PI / 8) + 0.6;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    out.push(bx('wall', Math.sin(a) * R, 5, -Math.cos(a) * R, half, 5, 0.6, rotY(-a)));
  }
  return out;
};
const reator: HaMap = {
  id: 'reator',
  name: 'Reator em Colapso',
  blurb: 'Câmara circular ao redor do núcleo: quatro portais de invasão e rampas elevadas.',
  boxes: [
    slab('floor', 0, 0, 0, 34, 2, 34),
    ...reatorWalls(),
    // núcleo central (colisor) e anel baixo ao redor
    bx('core', 0, 2.5, 0, 2.6, 2.5, 2.6),
    bx('rune', 0, 0.35, 0, 5, 0.35, 5),
    // 4 plataformas elevadas com rampa (diagonais)
    slab('deck', -18, 3, -18, 5, 0.4, 5), slab('deck', 18, 3, -18, 5, 0.4, 5), slab('deck', -18, 3, 18, 5, 0.4, 5), slab('deck', 18, 3, 18, 5, 0.4, 5),
    ...stairs(-18, 0, -8, 4, 5, 3, '-z'), ...stairs(18, 0, -8, 4, 5, 3, '-z'), ...stairs(-18, 0, 8, 4, 5, 3, '+z'), ...stairs(18, 0, 8, 4, 5, 3, '+z'),
    // colunas industriais de cobertura
    bx('pillar', -9, 2, 0, 0.9, 2, 0.9), bx('pillar', 9, 2, 0, 0.9, 2, 0.9), bx('pillar', 0, 2, 9, 0.9, 2, 0.9), bx('pillar', 0, 2, -9, 0.9, 2, 0.9),
    // tubulações altas (pontos de teia)
    bx('crane', -24, 9, 0, 0.6, 9, 0.6), bx('crane', 24, 9, 0, 0.6, 9, 0.6), bx('crane', 0, 9, 24, 0.6, 9, 0.6), bx('crane', 0, 9, -24, 0.6, 9, 0.6),
  ],
  teamSpawns: [[v(-4, 0.1, 6), v(4, 0.1, 6), v(0, 0.1, 7), v(-6, 0.1, 4)], [v(-4, 0.1, -6), v(4, 0.1, -6), v(0, 0.1, -7), v(6, 0.1, -4)]],
  ffa: [v(-4, 0.1, 6), v(4, 0.1, 6), v(-4, 0.1, -6), v(4, 0.1, -6), v(7, 0.1, 0), v(-7, 0.1, 0), v(0, 0.1, 8), v(0, 0.1, -8)],
  anchors: [v(-24, 18, 0), v(24, 18, 0), v(0, 18, 24), v(0, 18, -24), v(-18, 6, -18), v(18, 6, 18)],
  orbs: [v(-13, 0.6, 0), v(13, 0.6, 0)],
  portals: [v(0, 0.1, -27), v(27, 0.1, 0), v(0, 0.1, 27), v(-27, 0.1, 0)],
  pads: [],
  radius: 30,
  voidY: -14,
  marks: [],
  theme: { sky: 0x0b0604, fog: 0x1a0c06, fogNear: 30, fogFar: 120, sun: 0xff8a3a, accent: 0xff6a1a, accent2: 0x4fd0ff },
};

// ---------------------------------------------------------------------------------------------------------------
// 5. Sala de Simulação Holográfica, o Danger Room (Treino)
// ---------------------------------------------------------------------------------------------------------------
const danger: HaMap = {
  id: 'danger',
  name: 'Sala de Simulação',
  blurb: 'Galpão holográfico com corredor de distância, torre de obstáculos e bonecos de teste.',
  boxes: [
    slab('floor', 0, 0, 0, 30, 2, 60),
    ...frame('wall', 30, 60, 7),
    // torre de obstáculos (degraus de 3 m em espiral) ao fundo
    bx('pad', 0, 0.15, -38, 1.8, 0.15, 1.8), slab('tower', 0, 3, -48, 6, 1.5, 6), slab('tower', 0, 6, -48, 4, 1.5, 4), slab('tower', 0, 9, -48, 2.5, 1.5, 2.5),
    slab('tower', -14, 4.5, -40, 3, 2.25, 3), slab('tower', 14, 6.5, -44, 3, 3.25, 3), slab('tower', -16, 9, -52, 3, 4.5, 3),
    // muro baixo de cobertura e plataforma de alvos
    bx('pillar', -8, 1.1, -10, 3, 1.1, 0.5), bx('pillar', 8, 1.1, -10, 3, 1.1, 0.5),
    slab('deck', 0, 1.2, -30, 8, 0.6, 3),
    bx('crane', -26, 10, 0, 0.5, 10, 0.5), bx('crane', 26, 10, 0, 0.5, 10, 0.5), bx('crane', -26, 10, -40, 0.5, 10, 0.5), bx('crane', 26, 10, -40, 0.5, 10, 0.5),
  ],
  teamSpawns: [[v(-3, 0.1, 54), v(3, 0.1, 54), v(0, 0.1, 56)], [v(-3, 0.1, 50), v(3, 0.1, 50), v(0, 0.1, 52)]],
  ffa: [v(-3, 0.1, 54), v(3, 0.1, 54), v(0, 0.1, 56), v(-6, 0.1, 54), v(6, 0.1, 54), v(-9, 0.1, 54), v(9, 0.1, 54), v(0, 0.1, 50)],
  anchors: [v(-26, 20, 0), v(26, 20, 0), v(-26, 20, -40), v(26, 20, -40)],
  orbs: [],
  portals: [],
  pads: [{ c: v(0, 0.3, -38), r: 1.8, v: 17 }],
  radius: 60,
  voidY: -14,
  marks: [10, 20, 30, 50],
  theme: { sky: 0xd8dde8, fog: 0xc9cfdc, fogNear: 80, fogFar: 260, sun: 0xffffff, accent: 0x3fe0ff, accent2: 0xffffff },
};

export const HA_MAPS: Record<HaMapId, HaMap> = { bifrost, torre, cruzamento, reator, danger };
export const HA_MAP_IDS = Object.keys(HA_MAPS) as HaMapId[];
export const haMap = (id: string): HaMap => HA_MAPS[id as HaMapId] ?? HA_MAPS.danger;

/** Posição dos bonecos de treino e dos alvos (pés) no Danger Room: parado, móvel, tanque e grupo de três. */
export const HA_DUMMIES: Array<{ name: string; c: HaVec; kind: 'still' | 'moving' | 'tank' | 'group'; hp: number }> = [
  { name: 'Parado', c: v(-8, 0.1, 30), kind: 'still', hp: 400 },
  { name: 'Móvel', c: v(8, 0.1, 22), kind: 'moving', hp: 400 },
  { name: 'Tanque', c: v(0, 0.1, 4), kind: 'tank', hp: 1200 },
  { name: 'Grupo 1', c: v(-6, 0.1, -20), kind: 'group', hp: 300 },
  { name: 'Grupo 2', c: v(0, 0.1, -22), kind: 'group', hp: 300 },
  { name: 'Grupo 3', c: v(6, 0.1, -20), kind: 'group', hp: 300 },
];

/** Monta as caixas de um mapa no mundo (servidor e previsão do aparelho usam o mesmo). */
export function haLoadMap(world: { addStaticBox(c: HaVec, h: HaVec, rot?: HaQuat): unknown }, id: string): HaMap {
  const m = haMap(id);
  for (const b of m.boxes) world.addStaticBox(b.c, b.h, b.rot);
  return m;
}
