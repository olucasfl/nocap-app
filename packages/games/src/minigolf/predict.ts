import { GOLF_BALL_RADIUS, type GolfLevel, type V3 } from './physics';

/**
 * As bolas do buraco no aparelho (spec 082). O SERVIDOR é o único que simula: o aparelho só mostra os quadros dele,
 * interpolados um pouquinho no passado (como o Fut Fox e o Ping Fox!). Sem física local não existe divergência: bola
 * batendo em bola, parede, moinho, tudo é o que o servidor calculou, então nada "teleporta" por correção.
 * A minha tacada toca o som na hora e a bola começa a andar assim que o primeiro quadro com ela rolando chega.
 */
export const GOLF_NET = {
  /** Quanto o desenho fica atrás do quadro mais novo (s): cobre ~3 quadros (~31 por segundo) e o tremor da rede. */
  DELAY: 0.1,
  /** Teto da extrapolação quando o próximo quadro atrasa (s). */
  MAX_EXTRAPOLATE: 0.25,
  /** Salto maior que isto (m) entre dois quadros seguidos é teletransporte de verdade (voltou ao ponto da tacada): não interpola. */
  JUMP: 0.9,
  /** Quantos quadros ficam guardados por bola. */
  KEEP: 24,
} as const;

/** Estado enviado pelo servidor: 0 pronta, 1 rolando, 2 no buraco, 3 sem tacadas. */
export interface GolfNetBall {
  pos: V3;
  vel: V3;
  st: number;
  /** Idade do quadro ao chegar (s). */
  age: number;
}

interface Sample {
  /** Hora do quadro no relógio local (s). */
  at: number;
  pos: V3;
  vel: V3;
  st: number;
}
interface Entry {
  samples: Sample[];
  pos: V3;
  vel: V3;
  st: number;
}

const hermite = (p0: number, v0: number, p1: number, v1: number, u: number, h: number) => {
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * v0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * v1;
};

export class GolfNetWorld {
  private readonly balls = new Map<number, Entry>();
  /** Tempo local (s). */
  private lt = 0;
  /** Relógio da fase (move as peças móveis), em segundos do servidor. */
  clock = 0;

  constructor(
    readonly level: GolfLevel,
    readonly collide: boolean = true,
  ) {}

  has(slot: number): boolean {
    return this.balls.has(slot);
  }
  pos(slot: number): V3 | null {
    return this.balls.get(slot)?.pos ?? null;
  }
  vel(slot: number): V3 | null {
    return this.balls.get(slot)?.vel ?? null;
  }
  /** Último estado do servidor para esta bola (0 se ainda não veio nenhum). */
  status(slot: number): number {
    return this.balls.get(slot)?.st ?? 0;
  }
  /** Não há previsão local: sempre falso (a mira só depende do estado do servidor). */
  predicting(_slot: number): boolean {
    return false;
  }
  slots(): number[] {
    return [...this.balls.keys()];
  }

  /** Um quadro do servidor para a bola `slot`. */
  apply(slot: number, b: GolfNetBall): void {
    let e = this.balls.get(slot);
    const s: Sample = { at: this.lt - Math.min(0.4, Math.max(0, b.age)), pos: [...b.pos] as V3, vel: [...b.vel] as V3, st: b.st };
    if (!e) {
      e = { samples: [], pos: [...b.pos] as V3, vel: [...b.vel] as V3, st: b.st };
      this.balls.set(slot, e);
    }
    e.st = b.st;
    const last = e.samples[e.samples.length - 1];
    // um quadro mais velho que o último guardado não serve (chegou fora de ordem)
    if (last && s.at <= last.at) s.at = last.at + 0.001;
    e.samples.push(s);
    if (e.samples.length > GOLF_NET.KEEP) e.samples.shift();
  }

  /** A minha tacada: não prevê nada aqui; o servidor devolve a bola andando no próximo quadro. */
  shoot(slot: number, _dir: [number, number], _power: number): boolean {
    const e = this.balls.get(slot);
    return !!e && e.st < 2;
  }

  /** Avança `dt` segundos reais e põe cada bola onde o servidor a tinha `DELAY` segundos atrás. */
  advance(dt: number, serverClock: number): void {
    this.clock = serverClock;
    this.lt += Math.min(0.1, Math.max(0, dt));
    const rt = this.lt - GOLF_NET.DELAY;
    for (const e of this.balls.values()) this.place(e, rt);
  }

  private place(e: Entry, rt: number) {
    const s = e.samples;
    const n = s.length;
    if (n === 0) return;
    const first = s[0]!;
    const last = s[n - 1]!;
    // no buraco ou sem tacadas: a posição do servidor é a final
    if (last.st >= 2 && rt >= last.at) {
      e.pos = [...last.pos] as V3;
      e.vel = [0, 0, 0];
      return;
    }
    if (rt <= first.at) {
      e.pos = [...first.pos] as V3;
      e.vel = [...first.vel] as V3;
      return;
    }
    if (rt >= last.at) {
      const age = Math.min(GOLF_NET.MAX_EXTRAPOLATE, rt - last.at);
      const moving = last.st === 1 || Math.hypot(last.vel[0], last.vel[2]) > 0.1;
      e.pos = moving ? [last.pos[0] + last.vel[0] * age, last.pos[1], last.pos[2] + last.vel[2] * age] : ([...last.pos] as V3);
      e.vel = [...last.vel] as V3;
      return;
    }
    let i = n - 2;
    while (i > 0 && s[i]!.at > rt) i--;
    const a = s[i]!;
    const b = s[i + 1]!;
    const h = b.at - a.at;
    if (Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2]) > GOLF_NET.JUMP + Math.hypot(a.vel[0], a.vel[2]) * h) {
      // voltou ao ponto da tacada (fora do campo, água): fica onde estava até chegar a hora do salto
      const to = rt >= b.at - 0.001 ? b : a;
      e.pos = [...to.pos] as V3;
      e.vel = [...to.vel] as V3;
      return;
    }
    const u = Math.min(1, Math.max(0, (rt - a.at) / h));
    e.pos = [
      hermite(a.pos[0], a.vel[0], b.pos[0], b.vel[0], u, h),
      a.pos[1] + (b.pos[1] - a.pos[1]) * u,
      hermite(a.pos[2], a.vel[2], b.pos[2], b.vel[2], u, h),
    ];
    e.vel = [a.vel[0] + (b.vel[0] - a.vel[0]) * u, a.vel[1] + (b.vel[1] - a.vel[1]) * u, a.vel[2] + (b.vel[2] - a.vel[2]) * u];
  }

  /** Há algo desenhado em cima de outra bola? (diagnóstico e testes) */
  minGap(): number {
    let m = Infinity;
    const arr = [...this.balls.values()].filter((e) => e.st < 2);
    for (let i = 0; i < arr.length; i++)
      for (let j = i + 1; j < arr.length; j++) {
        const a = arr[i]!.pos;
        const b = arr[j]!.pos;
        m = Math.min(m, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
      }
    return m - GOLF_BALL_RADIUS * 2;
  }
}
