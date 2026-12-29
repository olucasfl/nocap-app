import { useEffect, useRef, type MutableRefObject } from 'react';

/** Estado dos controles de toque que o laço da partida lê a cada quadro. */
export interface TouchCtl {
  mx: number;
  mz: number;
  /** Arrasto acumulado (px) desde a última leitura: o laço zera depois de usar. */
  lookX: number;
  lookY: number;
  jump: boolean;
  atk: boolean;
  ab: number;
  jumpHeld: boolean;
}
export const newTouchCtl = (): TouchCtl => ({ mx: 0, mz: 0, lookX: 0, lookY: 0, jump: false, atk: false, ab: 0, jumpHeld: false });

/** Aparelho de toque como entrada principal (celular e tablet). */
export const isTouchDevice = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

interface Props {
  ctl: MutableRefObject<TouchCtl>;
  color: string;
  names: [string, string, string];
  onMenu: () => void;
  onBoard: (on: boolean) => void;
}

const STICK_R = 54;

/**
 * Controles de toque da Arena de Heróis: direcional flutuante na metade esquerda (nasce onde o dedo pousa), arrastar na
 * metade direita para olhar, e botões em arco no canto direito (golpe, pulo e os três poderes). O menu e o placar ficam no
 * topo. Alvos de 44 px ou mais; respeita as áreas seguras (docs/MOBILE-GUIDE.md).
 */
export function HeroTouch({ ctl, color, names, onMenu, onBoard }: Props) {
  const stickEl = useRef<HTMLDivElement>(null);
  const knobEl = useRef<HTMLDivElement>(null);
  const zone = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const z = zone.current!;
    let stickId = -1, lookId = -1;
    let ox = 0, oy = 0, lx = 0, ly = 0;
    const c = ctl.current;
    const half = () => z.getBoundingClientRect().width / 2;
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('[data-btn]')) return;
      const rect = z.getBoundingClientRect();
      if (e.clientX - rect.left < half() && stickId < 0) {
        stickId = e.pointerId; ox = e.clientX; oy = e.clientY;
        const s = stickEl.current!;
        s.style.transform = `translate(${ox - rect.left - STICK_R}px, ${oy - rect.top - STICK_R}px)`;
        s.classList.add('on');
        knobEl.current!.style.transform = 'translate(0,0)';
      } else if (lookId < 0) {
        lookId = e.pointerId; lx = e.clientX; ly = e.clientY;
      } else return;
      z.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId === stickId) {
        let dx = e.clientX - ox, dy = e.clientY - oy;
        const d = Math.hypot(dx, dy);
        if (d > STICK_R) { dx = (dx / d) * STICK_R; dy = (dy / d) * STICK_R; }
        knobEl.current!.style.transform = `translate(${dx}px, ${dy}px)`;
        const dead = 0.12;
        const nx = dx / STICK_R, ny = dy / STICK_R;
        c.mx = Math.abs(nx) < dead ? 0 : nx;
        c.mz = Math.abs(ny) < dead ? 0 : -ny;
      } else if (e.pointerId === lookId) {
        c.lookX += e.clientX - lx;
        c.lookY += e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
      }
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId === stickId) { stickId = -1; c.mx = 0; c.mz = 0; stickEl.current!.classList.remove('on'); }
      if (e.pointerId === lookId) lookId = -1;
    };
    z.addEventListener('pointerdown', down);
    z.addEventListener('pointermove', move);
    z.addEventListener('pointerup', up);
    z.addEventListener('pointercancel', up);
    return () => {
      z.removeEventListener('pointerdown', down);
      z.removeEventListener('pointermove', move);
      z.removeEventListener('pointerup', up);
      z.removeEventListener('pointercancel', up);
    };
  }, [ctl]);

  const ICON: Record<string, string> = {
    q: 'M13 2 5 14h6l-1 8 9-13h-6z',
    e: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z',
    s: 'M3 12h14m-5-6 6 6-6 6M20 5v14',
    jmp: 'M12 19V5m-6 6 6-6 6 6',
    atk: 'M6 18 18 6m0 0h-7m7 0v7',
  };
  const btn = (cls: string, label: string, on: () => void, off?: () => void) => (
    <button
      type="button"
      data-btn
      className={`hx-tb ${cls}`}
      onPointerDown={(e) => { e.preventDefault(); on(); }}
      onPointerUp={off}
      onPointerCancel={off}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" aria-hidden><path d={ICON[cls]} /></svg>
      <small>{label}</small>
    </button>
  );

  return (
    <div className="hx-touch" ref={zone} style={{ ['--c' as string]: color }}>
      <div className="hx-stick" ref={stickEl}><div className="hx-knob" ref={knobEl} /></div>
      <div className="hx-tbtns">
        {btn('atk', 'Golpe', () => { ctl.current.atk = true; })}
        {btn('jmp', 'Pulo', () => { ctl.current.jump = true; ctl.current.jumpHeld = true; }, () => { ctl.current.jumpHeld = false; })}
        {btn('q', names[0], () => { ctl.current.ab = 1; })}
        {btn('e', names[1], () => { ctl.current.ab = 2; })}
        {btn('s', names[2], () => { ctl.current.ab = 3; })}
        {btn('r', 'Ultimate', () => { ctl.current.ab = 4; })}
        {btn('v', 'Especial', () => { ctl.current.ab = 5; })}
      </div>
      <button type="button" data-btn className="hx-tmenu" onClick={onMenu} aria-label="Menu">Menu</button>
      <button type="button" data-btn className="hx-tboard" onPointerDown={() => onBoard(true)} onPointerUp={() => onBoard(false)} onPointerCancel={() => onBoard(false)}>Placar</button>
    </div>
  );
}
