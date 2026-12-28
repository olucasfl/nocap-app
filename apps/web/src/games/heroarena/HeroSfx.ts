import { audioKit } from '@/lib/sfx';

/** Sons da Arena de Heróis, sintetizados no Web Audio do app (respeita o mudo). Curtos, para não cansar. */
function burst(kind: 'noise' | 'tone', o: { f0: number; f1?: number; dur: number; peak: number; type?: OscillatorType; delay?: number; filter?: number }) {
  const k = audioKit();
  if (!k || k.muted()) return;
  const { ctx, out } = k;
  const t = ctx.currentTime + (o.delay ?? 0);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.peak, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  if (kind === 'tone') {
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + o.dur + 0.02);
  } else {
    const src = ctx.createBufferSource();
    src.buffer = k.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    f.Q.value = o.filter ?? 1.2;
    src.connect(f).connect(g).connect(out);
    src.start(t);
    src.stop(t + o.dur + 0.02);
  }
}

export const heroSfx = {
  /** Golpe no ar. */
  swing: () => burst('noise', { f0: 700, f1: 2400, dur: 0.12, peak: 0.12 }),
  /** Acertei alguém. */
  hit: (heavy = false) => {
    burst('tone', { f0: heavy ? 150 : 210, f1: 60, dur: 0.14, peak: 0.32, type: 'triangle' });
    burst('noise', { f0: 1800, f1: 500, dur: 0.1, peak: 0.16 });
  },
  /** Levei dano. */
  hurt: () => burst('tone', { f0: 120, f1: 55, dur: 0.22, peak: 0.34, type: 'sawtooth' }),
  /** Poder: um som por função (dano, defesa, movimento). */
  power: (slot: 0 | 1 | 2) => {
    if (slot === 0) {
      burst('tone', { f0: 880, f1: 180, dur: 0.28, peak: 0.2, type: 'sawtooth' });
      burst('noise', { f0: 3000, f1: 600, dur: 0.25, peak: 0.1 });
    } else if (slot === 1) {
      burst('tone', { f0: 330, f1: 520, dur: 0.3, peak: 0.18, type: 'square' });
      burst('tone', { f0: 495, f1: 780, dur: 0.3, peak: 0.1, type: 'sine', delay: 0.03 });
    } else burst('noise', { f0: 400, f1: 3200, dur: 0.34, peak: 0.16, filter: 0.8 });
  },
  /** Derrotei alguém. */
  kill: () => {
    burst('tone', { f0: 523, dur: 0.12, peak: 0.18, type: 'square' });
    burst('tone', { f0: 784, dur: 0.2, peak: 0.18, type: 'square', delay: 0.1 });
  },
};
