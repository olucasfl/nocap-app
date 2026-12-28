const URL_ =
  'https://fonts.googleapis.com/css2?family=Rajdhani:wght@500;600;700&family=Saira+Stencil+One&display=swap';

/** Carrega as fontes do tema da Arena de Heróis uma vez (as mesmas famílias que o app já usa nas telas de jogo). */
export function ensureHeroFonts(): void {
  if (typeof document === 'undefined' || document.querySelector('link[data-ha-fonts]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = URL_;
  l.setAttribute('data-ha-fonts', '1');
  document.head.appendChild(l);
}
