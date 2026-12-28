import { haKit } from '@nocap/games/heroarena';
import { HERO_KINDS, HERO_NAMES, heroKindOf, type HeroKind } from './HeroGear';

/** Texto e cores de cada herói para menu, sala e HUD (a cor da interface acompanha a cor de brilho do traje). */
export interface HeroInfo {
  kind: HeroKind;
  name: string;
  role: string;
  blurb: string;
  /** Cor de destaque (CSS). */
  color: string;
  /** Segunda cor (CSS), para o degradê do cartão. */
  deep: string;
  abilities: Array<{ key: 'Q' | 'E' | 'Shift'; name: string; text: string }>;
}

const COPY: Record<HeroKind, { role: string; blurb: string; color: string; deep: string; q: string; e: string; m: string }> = {
  armadura: {
    role: 'ATIRADOR',
    blurb: 'Traje de combate que dispara de longe.',
    color: '#5fd8ff',
    deep: '#0c3a52',
    q: 'Raio reto à frente. Para na parede.',
    e: 'Escudo de energia: o dano cai pela metade.',
    m: 'Arrancada a jato para a frente.',
  },
  tecelao: {
    role: 'CAÇADOR',
    blurb: 'Rápido e frágil: puxa, escapa e volta.',
    color: '#22d3d0',
    deep: '#073b3d',
    q: 'Fio que puxa o alvo até você.',
    e: 'Esquiva: intocável por um instante, pula para trás.',
    m: 'Balanço em arco longo para a frente.',
  },
  bastiao: {
    role: 'TANQUE',
    blurb: 'Aguenta o tranco e esmaga quem chega perto.',
    color: '#4cd47f',
    deep: '#0f3a22',
    q: 'Onda no chão que empurra e levanta.',
    e: 'Guarda: o dano que chega cai para 30%.',
    m: 'Investida de escudo que acerta o primeiro à frente.',
  },
  estrondo: {
    role: 'TROVÃO',
    blurb: 'Dano pesado em área, um pouco mais lento.',
    color: '#a58bff',
    deep: '#231a55',
    q: 'Relâmpago cai à frente e acerta uma área.',
    e: 'Tempestade: empurra quem está perto e resiste.',
    m: 'Voo: salto alto e longo.',
  },
};

export function heroInfo(kind: HeroKind): HeroInfo {
  const c = COPY[kind];
  const kit = haKit(HERO_KINDS.indexOf(kind));
  return {
    kind,
    name: HERO_NAMES[kind],
    role: c.role,
    blurb: c.blurb,
    color: c.color,
    deep: c.deep,
    abilities: [
      { key: 'Q', name: kit.abilities[0].name, text: c.q },
      { key: 'E', name: kit.abilities[1].name, text: c.e },
      { key: 'Shift', name: kit.abilities[2].name, text: c.m },
    ],
  };
}

export const heroInfoOf = (slot: number): HeroInfo => heroInfo(heroKindOf(slot));
export const ALL_HEROES: HeroInfo[] = HERO_KINDS.map(heroInfo);
