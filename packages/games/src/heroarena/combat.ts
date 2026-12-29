import type { HaPlayerState, HaVec } from './world';

/** Animação que cada aparelho desenha para um herói (vai no quadro, 1 número). */
/** `cast` = poder de dano (Q), `castDef` = defesa (E), `castMove` = movimento (Shift): cada um tem animação própria. */
export const HA_ACT = { none: 0, punch: 1, hurt: 2, dead: 3, cast: 4, castDef: 5, castMove: 6, ult: 7, stun: 8 } as const;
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
export type HaAbilityKind = 'blast' | 'dash' | 'leap' | 'pull' | 'slam' | 'guard' | 'thunder' | 'evade' | 'charge' | 'web360' | 'unibeam' | 'bifrost' | 'shock' | 'missiles' | 'hammer' | 'ricochet' | 'trap';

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
  /** Lentidão (ticks) e prisão/atordoamento (ticks) que o poder põe em quem acerta. */
  slow: number;
  stun: number;
  /** Janela de aparar (ticks, desde o início da guarda): dano que chega nela volta para quem bateu. */
  parry: number;
  /** Texto curto do poder na tela (pt-BR). */
  desc: string;
}

const ab = (a: Partial<HaAbility> & Pick<HaAbility, 'kind' | 'name' | 'cd'>): HaAbility =>
  ({ windup: 10, damage: 0, range: 0, radius: 0, knock: 0, knockUp: 0, duration: 0, takes: 0.3, slow: 0, stun: 0, parry: 0, desc: '', ...a });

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
  /** Ultimate (R): carrega com dano causado e recebido e com o tempo. */
  ult: HaAbility;
  /** Poder especial (V ou botão direito): Micro-mísseis, Martelo que volta, Escudo ricochete, Armadilha de teia. */
  special: HaAbility;
  /** Função na equipe e a passiva, em texto (pt-BR). */
  title: string;
  passive: string;
}

/**
 * Kit de cada herói, pela vaga mod 4 (a mesma conta do visual no navegador). Todos são originais.
 * Tecelão: rápido e frágil. Estrondo: dano alto, médio de lento. Bastião: aguenta e esmaga. Armadura: atirador constante.
 */
/** Nome de cada herói na tela (pt-BR), na ordem de `HA_KITS`. */
export const HA_KIT_NAMES = ['Armadura', 'Tecelão', 'Bastião', 'Estrondo'] as const;

export const HA_KITS: HaKit[] = [
  {
    id: 'armadura', role: 'ATIRADOR', title: 'Artilheiro aéreo', hp: 100, speed: 1, power: 1,
    passive: 'Propulsão tática: toque no pulo já no ar para um dash aéreo direcional, e no ar os poderes recarregam bem mais rápido. Sobrecarga do reator: cada poder que acerta dá +8% de dano, até 3 vezes.',
    abilities: [
      ab({ kind: 'blast', name: 'Rajada repulsora', cd: 150, windup: 12, damage: 20, range: 22, radius: 0.55, knock: 9, knockUp: 3, desc: 'Disparo veloz em linha reta.' }),
      ab({ kind: 'guard', name: 'Escudo de energia', cd: 300, windup: 4, duration: 110, takes: 0.5, desc: 'Reduz pela metade o dano que chega.' }),
      ab({ kind: 'dash', name: 'Voo supersônico', cd: 210, windup: 4, knock: 17, knockUp: 1.5, desc: 'Impulso rápido para a frente.' }),
    ],
    special: ab({ kind: 'missiles', name: 'Micro-mísseis', cd: 360, windup: 10, damage: 9, range: 26, radius: 6, knock: 5, knockUp: 3, desc: 'Salva de 4 mísseis que perseguem os inimigos à frente.' }),
    ult: ab({ kind: 'unibeam', name: 'Unibeam máximo', cd: 0, windup: 48, damage: 9, range: 40, radius: 1.3, knock: 3, knockUp: 1, duration: 66, desc: 'Carrega o reator por 0,8 s e dispara um feixe contínuo que atravessa a arena.' }),
  },
  {
    id: 'tecelao', role: 'CAÇADOR', title: 'Assassino de mobilidade', hp: 80, speed: 1.25, power: 1.25,
    passive: 'Sentido Aranha: alerta na tela quando alguém ataca pelas suas costas; salto duplo acrobático no ar; depois do balanço ganha +15% de velocidade por 2 s.',
    abilities: [
      ab({ kind: 'pull', name: 'Teia', cd: 180, windup: 10, damage: 8, range: 15, radius: 0.6, knock: 15, knockUp: 3, slow: 90, desc: 'Teia que puxa e deixa o alvo lento. No ar vira chute mergulhado em área.' }),
      ab({ kind: 'evade', name: 'Esquiva', cd: 240, windup: 2, duration: 36, takes: 0, knock: 9, knockUp: 3, desc: 'Pula para trás e fica intocável.' }),
      ab({ kind: 'leap', name: 'Balanço de teia', cd: 150, windup: 4, knock: 14, knockUp: 10, desc: 'Prende a teia no ponto alto mais próximo e balança.' }),
    ],
    special: ab({ kind: 'trap', name: 'Armadilha de teia', cd: 420, windup: 8, range: 3, radius: 2.2, stun: 60, slow: 150, desc: 'Planta uma teia no chão: quem pisar fica preso e lento.' }),
    ult: ab({ kind: 'web360', name: 'Tempestade de teias', cd: 0, windup: 14, damage: 26, radius: 10, knock: 3, knockUp: 9, stun: 90, slow: 150, desc: 'Salta e dispara teias em 360°, prendendo todos num raio de 10 m.' }),
  },
  {
    id: 'bastiao', role: 'TANQUE', title: 'Vanguarda tática', hp: 170, speed: 0.85, power: 0.9,
    passive: 'Defesa inabalável: leva 15% menos dano de frente e regenera escudo fora de combate; aparar um golpe solta uma onda de choque que empurra quem está perto.',
    abilities: [
      ab({ kind: 'slam', name: 'Impacto de escudo', cd: 240, windup: 14, damage: 16, radius: 3.4, knock: 10, knockUp: 6, desc: 'Golpe no chão que empurra quem está em volta.' }),
      ab({ kind: 'guard', name: 'Postura defensiva', cd: 360, windup: 4, duration: 150, takes: 0.3, parry: 24, desc: 'Ergue o escudo; nos primeiros 0,4 s reflete o golpe de volta.' }),
      ab({ kind: 'charge', name: 'Investida de escudo', cd: 210, windup: 6, damage: 14, range: 4, radius: 1.1, knock: 14, knockUp: 3, desc: 'Corre com o escudo à frente empurrando quem estiver no caminho.' }),
    ],
    special: ab({ kind: 'ricochet', name: 'Escudo ricochete', cd: 330, windup: 10, damage: 14, range: 18, radius: 10, knock: 6, knockUp: 3, slow: 40, desc: 'Arremessa o escudo: ele salta entre até 3 inimigos.' }),
    ult: ab({ kind: 'shock', name: 'Onda de choque estelar', cd: 0, windup: 16, damage: 22, radius: 9, knock: 22, knockUp: 7, desc: 'Golpeia o chão: onda que arremessa inimigos e dá escudo extra aos aliados.' }),
  },
  {
    id: 'estrondo', role: 'TROVÃO', title: 'Bruiser de controle de área', hp: 125, speed: 0.92, power: 1.35,
    passive: 'Condutor de tempestade: cada soco que acerta carrega o martelo; no 3º o soco vem eletrificado (+30%) e solta um arco em cadeia entre até 3 inimigos.',
    abilities: [
      ab({ kind: 'thunder', name: 'Trovão', cd: 240, windup: 18, damage: 24, range: 7, radius: 3, knock: 4, knockUp: 9, stun: 24, desc: 'Raio que cai logo à frente.' }),
      ab({ kind: 'slam', name: 'Campo eletromagnético', cd: 300, windup: 8, damage: 6, radius: 4, knock: 14, knockUp: 4, duration: 60, takes: 0.6, slow: 60, desc: 'Cúpula elétrica que empurra, freia e protege.' }),
      ab({ kind: 'leap', name: 'Voo do martelo', cd: 180, windup: 4, knock: 11, knockUp: 17, desc: 'Lança-se ao céu girando o martelo.' }),
    ],
    special: ab({ kind: 'hammer', name: 'Martelo que volta', cd: 300, windup: 12, damage: 16, range: 16, radius: 1.2, knock: 8, knockUp: 4, desc: 'Arremessa o martelo em linha reta e ele volta, acertando de novo.' }),
    ult: ab({ kind: 'bifrost', name: 'Impacto da Bifrost', cd: 0, windup: 36, damage: 38, range: 11, radius: 5.5, knock: 12, knockUp: 10, stun: 75, desc: 'Sobe aos céus e desaba no ponto alvo com um raio colossal que atordoa.' }),
  },
];

export const haKit = (kit: number): HaKit => HA_KITS[((kit % HA_KITS.length) + HA_KITS.length) % HA_KITS.length]!;

/** Dano que passa quando o herói está na guarda. */
export const HA_GUARD_TAKES = 0.3;
/** Quantos ticks um efeito visual fica no quadro (o aparelho descarta repetidos pelo número). */
export const HA_EVENT_TICKS = 40;
/** Animação de lançar um poder dura isto (ticks). */
export const HA_CAST_ANIM = 24;

/** Ultimate: carga de 0 a 100. Ganha com dano causado, dano recebido e tempo. */
export const HA_ULT = { max: 100, perDealt: 0.55, perTaken: 0.3, perTick: 0.012, kill: 8 } as const;

/** Efeitos que o servidor manda para o aparelho desenhar (raio, anel, relâmpago, aura). */
export const HA_FX = { beam: 1, ring: 2, bolt: 3, aura: 4, pull: 5, web: 6, unibeam: 7, bifrost: 8, shock: 9, swing: 10, arc: 11, orb: 12, parry: 13, missile: 14, trap: 15, hammer: 16, ricochet: 17 } as const;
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
