import { HA_KITS } from '@nocap/games/heroarena';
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
  abilities: Array<{ key: 'Q' | 'E'; name: string; text: string }>;
}

const COPY: Record<HeroKind, { role: string; blurb: string; color: string; deep: string; q: string; e: string }> = {
  armadura: {
    role: 'ATIRADOR',
    blurb: 'Traje de combate que dispara de longe e foge rápido.',
    color: '#5fd8ff',
    deep: '#0c3a52',
    q: 'Raio reto à frente. Para na parede.',
    e: 'Dispara para a frente num impulso.',
  },
  tecelao: {
    role: 'CAÇADOR',
    blurb: 'Ágil, puxa quem foge e sobe onde ninguém alcança.',
    color: '#ff4f93',
    deep: '#4a0f2c',
    q: 'Fio que puxa o alvo até você.',
    e: 'Pulo alto para fugir ou cair em cima.',
  },
  bastiao: {
    role: 'TANQUE',
    blurb: 'Aguenta o tranco e esmaga quem chega perto.',
    color: '#f2c14b',
    deep: '#4a3410',
    q: 'O dano que chega cai para 30% por um tempo.',
    e: 'Onda em volta que empurra e levanta.',
  },
  estrondo: {
    role: 'TROVÃO',
    blurb: 'Dano pesado em área, de quem sabe esperar o momento.',
    color: '#a58bff',
    deep: '#231a55',
    q: 'Relâmpago cai à frente e acerta uma área.',
    e: 'Arrancada veloz para cima do inimigo.',
  },
};

export function heroInfo(kind: HeroKind): HeroInfo {
  const c = COPY[kind];
  const kit = HA_KITS[HERO_KINDS.indexOf(kind)]!;
  return {
    kind,
    name: HERO_NAMES[kind],
    role: c.role,
    blurb: c.blurb,
    color: c.color,
    deep: c.deep,
    abilities: [
      { key: 'Q', name: kit[0]!.name, text: c.q },
      { key: 'E', name: kit[1]!.name, text: c.e },
    ],
  };
}

export const heroInfoOf = (slot: number): HeroInfo => heroInfo(heroKindOf(slot));
export const ALL_HEROES: HeroInfo[] = HERO_KINDS.map(heroInfo);
