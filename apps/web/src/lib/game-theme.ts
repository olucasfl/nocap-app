import { GAME_LANDING } from '@/components/GameLanding';

/** As cores de cada jogo de sala (as mesmas das telas próprias deles); jogos sem tela própria usam azul e noite. */
const THEME: Record<string, { a: string; b: string }> = {
  golf: { a: '#b8f03a', b: '#0a1510' },
  foxshot: { a: '#ff7d26', b: '#1a1208' },
  color: { a: '#ff5a4d', b: '#1b0f12' },
  time: { a: '#ffd23f', b: '#18140a' },
  eco: { a: '#33c27f', b: '#0a1812' },
  impostor: { a: '#ff6a2b', b: '#14120f' },
  foxcap: { a: '#2f5bff', b: '#0b0e17' },
};

export function themeOf(game: string): { a: string; b: string } {
  const land = (GAME_LANDING as Record<string, { a: string; b: string } | undefined>)[game];
  return land ?? THEME[game] ?? { a: '#2f5bff', b: '#0b0e17' };
}

/** As variáveis CSS do tema, para pôr no `style` do elemento de cima da tela. */
export function themeVars(game: string): Record<string, string> {
  const t = themeOf(game);
  return { '--rp-a': t.a, '--rp-b': t.b };
}
