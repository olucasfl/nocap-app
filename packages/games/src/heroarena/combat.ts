import type { HaPlayerState, HaVec } from './world';

/** Animação que cada aparelho desenha para um herói (vai no quadro, 1 número). */
/** `cast` = poder de dano (Q), `castDef` = defesa (E), `castMove` = movimento (Shift): cada um tem animação própria. */
export const HA_ACT = { none: 0, punch: 1, hurt: 2, dead: 3, cast: 4, castDef: 5, castMove: 6 } as const;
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

/** Tipos de poder (spec 093, seção do kit). */
export type HaAbilityKind = 'blast' | 'dash' | 'leap' | 'pull' | 'slam' | 'guard' | 'thunder' | 'evade' | 'charge';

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
  /** Se maior que 0, o poder também põe o herói em guarda por tantos ticks, deixando passar só `takes` do dano (0 a 1). */
  duration: number;
  takes: number;
}

const ab = (a: Partial<HaAbility> & Pick<HaAbility, 'kind' | 'name' | 'cd'>): HaAbility =>
  ({ windup: 10, damage: 0, range: 0, radius: 0, knock: 0, knockUp: 0, duration: 0, takes: 0.3, ...a });

/** Posição de cada poder no kit e a tecla que o dispara (`HaInput.ab` = posição + 1). */
export const HA_SLOT = { attack: 0, defense: 1, move: 2 } as const;

/**
 * Classe de um herói: números que mudam o jeito de jogar. `speed` multiplica a corrida, `power` multiplica todo dano
 * que o herói causa. Números de jogo, para ajustar jogando.
 */
export interface HaKit {
  id: 'armadura' | 'tecelao' | 'bastiao' | 'estrondo';
  role: string;
  hp: number;
  speed: number;
  power: number;
  /** [dano (Q), defesa (E), movimento (Shift)]. */
  abilities: [HaAbility, HaAbility, HaAbility];
}

/**
 * Kit de cada herói, pela vaga mod 4 (a mesma conta do visual no navegador). Todos são originais.
 * Tecelão: rápido e frágil. Estrondo: dano alto, médio de lento. Bastião: aguenta e esmaga. Armadura: atirador constante.
 */
/** Nome de cada herói na tela (pt-BR), na ordem de `HA_KITS`. */
export const HA_KIT_NAMES = ['Armadura', 'Tecelão', 'Bastião', 'Estrondo'] as const;

export const HA_KITS: HaKit[] = [
  {
    id: 'armadura', role: 'ATIRADOR', hp: 100, speed: 1, power: 1,
    abilities: [
      ab({ kind: 'blast', name: 'Rajada', cd: 150, windup: 12, damage: 20, range: 22, radius: 0.55, knock: 9, knockUp: 3 }),
      ab({ kind: 'guard', name: 'Escudo de energia', cd: 300, windup: 4, duration: 110, takes: 0.5 }),
      ab({ kind: 'dash', name: 'Impulso', cd: 210, windup: 4, knock: 17, knockUp: 1.5 }),
    ],
  },
  {
    id: 'tecelao', role: 'CAÇADOR', hp: 80, speed: 1.25, power: 1.25,
    abilities: [
      ab({ kind: 'pull', name: 'Fio', cd: 180, windup: 10, damage: 8, range: 15, radius: 0.6, knock: 15, knockUp: 3 }),
      ab({ kind: 'evade', name: 'Esquiva', cd: 240, windup: 2, duration: 36, takes: 0, knock: 9, knockUp: 3 }),
      ab({ kind: 'leap', name: 'Balanço', cd: 150, windup: 4, knock: 14, knockUp: 10 }),
    ],
  },
  {
    id: 'bastiao', role: 'TANQUE', hp: 170, speed: 0.85, power: 0.9,
    abilities: [
      ab({ kind: 'slam', name: 'Impacto', cd: 240, windup: 14, damage: 16, radius: 3.4, knock: 10, knockUp: 6 }),
      ab({ kind: 'guard', name: 'Guarda', cd: 360, windup: 4, duration: 150, takes: 0.3 }),
      ab({ kind: 'charge', name: 'Investida', cd: 210, windup: 6, damage: 14, range: 4, radius: 1.1, knock: 14, knockUp: 3 }),
    ],
  },
  {
    id: 'estrondo', role: 'TROVÃO', hp: 125, speed: 0.92, power: 1.35,
    abilities: [
      ab({ kind: 'thunder', name: 'Trovão', cd: 240, windup: 18, damage: 24, range: 7, radius: 3, knock: 4, knockUp: 9 }),
      ab({ kind: 'slam', name: 'Tempestade', cd: 300, windup: 8, damage: 6, radius: 4, knock: 14, knockUp: 4, duration: 60, takes: 0.6 }),
      ab({ kind: 'leap', name: 'Voo', cd: 180, windup: 4, knock: 11, knockUp: 17 }),
    ],
  },
];

export const haKit = (kit: number): HaKit => HA_KITS[((kit % HA_KITS.length) + HA_KITS.length) % HA_KITS.length]!;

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
