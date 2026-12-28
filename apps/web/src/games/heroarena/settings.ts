import { useSyncExternalStore } from 'react';

/** Opções da Arena de Heróis guardadas no aparelho (spec 093). A qualidade gráfica tem a própria chave, em `HeroScene`. */
export interface HeroSettings {
  /** Sensibilidade do mouse (0,5 a 2). */
  sens: number;
  invertY: boolean;
  /** Campo de visão em graus. */
  fov: number;
  /** Mostra ping e erro de previsão no canto. */
  perf: boolean;
  /** Vibração da tela (balanço) ao tomar dano. */
  shake: boolean;
  /** Tamanho (0,8 a 1,3) e opacidade (0,5 a 1) do HUD. */
  hudScale: number;
  hudOpacity: number;
}

const KEY = 'nocap.heroarena.settings';
const DEFAULTS: HeroSettings = { sens: 1, invertY: false, fov: 65, perf: false, shake: true, hudScale: 1, hudOpacity: 1 };

function read(): HeroSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const v = JSON.parse(raw) as Partial<HeroSettings>;
    return {
      sens: clamp(Number(v.sens ?? DEFAULTS.sens), 0.5, 2),
      invertY: v.invertY === true,
      fov: clamp(Number(v.fov ?? DEFAULTS.fov), 55, 95),
      perf: v.perf === true,
      shake: v.shake !== false,
      hudScale: clamp(Number(v.hudScale ?? 1), 0.8, 1.3),
      hudOpacity: clamp(Number(v.hudOpacity ?? 1), 0.5, 1),
    };
  } catch {
    return DEFAULTS;
  }
}
const clamp = (n: number, a: number, b: number) => (Number.isFinite(n) ? Math.min(Math.max(n, a), b) : a);

let current = read();
const listeners = new Set<() => void>();

export const getHeroSettings = (): HeroSettings => current;
export function setHeroSettings(patch: Partial<HeroSettings>): void {
  current = { ...current, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* sem armazenamento: vale só nesta sessão */ }
  listeners.forEach((l) => l());
}
export function useHeroSettings(): HeroSettings {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, getHeroSettings, getHeroSettings);
}
