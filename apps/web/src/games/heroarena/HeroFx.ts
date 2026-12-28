/**
 * Camada de efeitos de tela da partida: números de dano flutuando, placas dos inimigos, arco de dano e abates.
 * Feita com elementos criados e movidos direto (sem React), porque muda a cada quadro. Só `transform` e `opacity` animam;
 * com `prefers-reduced-motion` os números só aparecem e somem.
 */
interface Plate { el: HTMLDivElement; fill: HTMLElement; trail: HTMLElement; name: HTMLElement; seen: number }

export class HeroFx {
  private readonly plates = new Map<number, Plate>();
  private readonly sums = new Map<number, { el: HTMLElement; sum: number; at: number }>();
  private readonly arc: HTMLDivElement;
  private arcTimer = 0;
  private readonly marker: HTMLDivElement;
  private markerTimer = 0;

  constructor(private readonly root: HTMLElement) {
    this.arc = document.createElement('div');
    this.arc.className = 'hx-arc';
    this.marker = document.createElement('div');
    this.marker.className = 'hx-marker';
    root.append(this.arc, this.marker);
  }

  /** Número de dano em cima do alvo; vários golpes seguidos no mesmo alvo somam (em ~0,6 s). */
  damage(slot: number, amount: number, x: number, y: number, color: string): void {
    const now = performance.now();
    const cur = this.sums.get(slot);
    if (cur && now - cur.at < 600 && cur.el.isConnected) {
      cur.sum += amount;
      cur.at = now;
      cur.el.textContent = String(cur.sum);
      cur.el.style.setProperty('--s', String(Math.min(1.9, 1 + cur.sum / 60)));
      cur.el.classList.remove('go');
      void cur.el.offsetWidth; // reinicia a animação
      cur.el.classList.add('go');
      return;
    }
    const el = document.createElement('div');
    el.className = 'hx-dmg go';
    el.textContent = String(amount);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.color = color;
    el.style.setProperty('--s', String(Math.min(1.9, 1 + amount / 60)));
    el.addEventListener('animationend', () => { el.remove(); if (this.sums.get(slot)?.el === el) this.sums.delete(slot); });
    this.root.append(el);
    this.sums.set(slot, { el, sum: amount, at: now });
    this.hitMarker();
  }

  /** Linha no feed de abates (canto de cima à esquerda); some sozinha. */
  feed(killer: string, victim: string, color: string, mine: boolean): void {
    let box = this.root.querySelector('.hx-feed');
    if (!box) { box = document.createElement('div'); box.className = 'hx-feed'; this.root.append(box); }
    const el = document.createElement('div');
    el.className = `row${mine ? ' mine' : ''}`;
    el.style.setProperty('--c', color);
    const a = document.createElement('b'); a.textContent = killer;
    const m = document.createElement('span'); m.textContent = 'derrotou';
    const v = document.createElement('b'); v.textContent = victim;
    el.append(a, m, v);
    el.addEventListener('animationend', () => el.remove());
    box.prepend(el);
    while (box.children.length > 4) box.lastElementChild?.remove();
  }

  /** X na mira por um instante: acertei. */
  hitMarker(): void {
    this.marker.classList.add('on');
    clearTimeout(this.markerTimer);
    this.markerTimer = window.setTimeout(() => this.marker.classList.remove('on'), 140);
  }

  /** Arco vermelho na borda apontando de onde veio o dano (`angle` em rad, 0 = à frente, positivo = à direita). */
  hurtFrom(angle: number): void {
    this.arc.style.transform = `rotate(${angle}rad)`;
    this.arc.classList.remove('on');
    void this.arc.offsetWidth;
    this.arc.classList.add('on');
    clearTimeout(this.arcTimer);
    this.arcTimer = window.setTimeout(() => this.arc.classList.remove('on'), 700);
  }

  /** Placa de nome e vida em cima de um inimigo. `on` falso (atrás da câmera) ou longe demais esconde. */
  plate(slot: number, name: string, color: string, frac: number, x: number, y: number, dist: number, on: boolean): void {
    let p = this.plates.get(slot);
    if (!p) {
      const el = document.createElement('div');
      el.className = 'hx-plate3';
      el.innerHTML = '<span class="nm"></span><i class="tr"></i><i class="fl"></i>';
      this.root.append(el);
      p = { el, fill: el.querySelector('.fl')!, trail: el.querySelector('.tr')!, name: el.querySelector('.nm')!, seen: 0 };
      this.plates.set(slot, p);
    }
    p.seen = performance.now();
    // fora da tela (ou atrás da câmera) a placa some: antes ela ficava a centenas de pixels da borda, invisível mas presente
    const inView = x > 70 && x < window.innerWidth - 70 && y > 30 && y < window.innerHeight + 20;
    const show = on && inView && dist < 55 && frac > 0;
    p.el.style.opacity = show ? String(Math.max(0.35, 1 - dist / 70)) : '0';
    p.el.style.visibility = show ? 'visible' : 'hidden'; // fora da tela não ocupa nem entra na leitura de tela
    const sc = Math.max(0.6, Math.min(1.1, 14 / dist + 0.35));
    p.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%) scale(${sc})`;
    if (p.name.textContent !== name) p.name.textContent = name;
    p.el.style.setProperty('--c', color);
    p.fill.style.transform = `scaleX(${frac})`;
    p.trail.style.transform = `scaleX(${frac})`;
  }

  /** Tira as placas de quem saiu da sala. */
  prune(keep: Set<number>): void {
    for (const [slot, p] of this.plates) if (!keep.has(slot)) { p.el.remove(); this.plates.delete(slot); }
  }

  dispose(): void {
    clearTimeout(this.arcTimer);
    clearTimeout(this.markerTimer);
    this.root.replaceChildren();
  }
}
