import * as THREE from 'three';

/**
 * Partículas da Arena de Heróis: um único `THREE.Points` com um anel de N partículas. A CPU só escreve nascimento,
 * posição, velocidade, vida e cor quando uma partícula nasce; o movimento (velocidade, gravidade, arrasto), o
 * desbotar e o tamanho por distância são calculados no shader, a cada pixel de tela, na GPU. Sem dependência externa.
 * Mistura aditiva e `toneMapped: false`: o bloom da cena pega o brilho.
 */
const N = 6000;
const VERT = /* glsl */ `
attribute vec3 vel; attribute vec4 meta; attribute vec3 col; // meta: nascimento, vida, tamanho, gravidade
uniform float uTime; uniform float uPx;
varying vec3 vCol; varying float vA;
void main() {
  float t = uTime - meta.x;
  float k = t / meta.y;
  if (t < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float drag = 1.0 - exp(-3.0 * t); // arrasto: a partícula freia rápido
  vec3 p = position + vel * (drag / 3.0) + vec3(0.0, -meta.w * t * t * 0.5, 0.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = meta.z * uPx * (1.0 - k * 0.6) / max(0.2, -mv.z);
  vCol = col; vA = (1.0 - k) * (1.0 - k);
}`;
const FRAG = /* glsl */ `
varying vec3 vCol; varying float vA;
void main() {
  vec2 d = gl_PointCoord - 0.5; float r = length(d);
  if (r > 0.5) discard;
  float soft = smoothstep(0.5, 0.0, r);
  gl_FragColor = vec4(vCol * (1.0 + soft * 1.5), soft * vA);
}`;

export class HeroParticles {
  readonly points: THREE.Points;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos = new Float32Array(N * 3);
  private readonly vel = new Float32Array(N * 3);
  private readonly meta = new Float32Array(N * 4);
  private readonly col = new Float32Array(N * 3);
  private readonly mat: THREE.ShaderMaterial;
  private head = 0;
  private time = 0;
  private readonly c = new THREE.Color();

  constructor() {
    for (let i = 0; i < N; i++) this.meta[i * 4] = -1e6;
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('vel', new THREE.BufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('meta', new THREE.BufferAttribute(this.meta, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('col', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      uniforms: { uTime: { value: 0 }, uPx: { value: 600 } },
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
  }

  /** Altura da tela em pixels (para o tamanho dos pontos acompanhar a resolução). */
  setViewportHeight(h: number): void { this.mat.uniforms.uPx!.value = h * 0.5; }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: number, gravity = 0): void {
    const i = this.head;
    this.head = (this.head + 1) % N;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.meta[i * 4] = this.time; this.meta[i * 4 + 1] = life; this.meta[i * 4 + 2] = size; this.meta[i * 4 + 3] = gravity;
    this.c.setHex(color);
    this.col[i * 3] = this.c.r; this.col[i * 3 + 1] = this.c.g; this.col[i * 3 + 2] = this.c.b;
  }

  /** Explosão esférica: `n` faíscas saindo de `p` a até `speed` m/s. */
  burst(p: { x: number; y: number; z: number }, n: number, speed: number, color: number, life = 0.6, size = 0.16, gravity = 4): void {
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), s = speed * (0.35 + Math.random() * 0.65);
      this.emit(p.x, p.y, p.z, r * Math.cos(a) * s, u * s, r * Math.sin(a) * s, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8), color, gravity);
    }
  }

  /** Anel de poeira/energia no plano do chão, expandindo até `radius` em `life` segundos. */
  ringBurst(c: { x: number; y: number; z: number }, radius: number, n: number, color: number, life = 0.6): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, s = radius / (life * 0.33);
      this.emit(c.x, c.y + 0.1, c.z, Math.cos(a) * s, 0.8 + Math.random(), Math.sin(a) * s, life, 0.22, color, 1);
    }
  }

  /** Rastro ao longo do segmento a→b: partículas paradas que vão sumindo (fumaça, plasma, relâmpago). */
  trail(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, spacing: number, color: number, life = 0.5, size = 0.2, jitter = 0.15, rise = 0.6): void {
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), n = Math.min(160, Math.max(2, Math.floor(len / spacing)));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      this.emit(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t,
        (Math.random() - 0.5) * jitter * 4, rise * (0.3 + Math.random()), (Math.random() - 0.5) * jitter * 4, life * (0.6 + Math.random() * 0.6), size * (0.7 + Math.random() * 0.6), color, -0.5);
    }
  }

  /** Relâmpago ramificado: linha em zigue-zague de `a` a `b` com ramos que se abrem para os lados. */
  bolt(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, color: number, branches = 3, life = 0.35, size = 0.2, depth = 0): void {
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1;
    const segs = Math.max(4, Math.min(24, Math.round(len / 0.8)));
    let prev = { ...a };
    const pts = [prev];
    for (let i = 1; i <= segs; i++) {
      const t = i / segs, j = (1 - Math.abs(t - 0.5) * 0.4) * len * 0.03;
      prev = i === segs ? { ...b } : { x: a.x + (b.x - a.x) * t + (Math.random() - 0.5) * j * 2, y: a.y + (b.y - a.y) * t + (Math.random() - 0.5) * j * 2, z: a.z + (b.z - a.z) * t + (Math.random() - 0.5) * j * 2 };
      this.trail(pts[pts.length - 1]!, prev, 0.18, color, life, size, 0.02, 0);
      pts.push(prev);
    }
    this.burst(b, 10, 5, 0xffffff, 0.3, 0.12);
    if (depth > 0) return;
    for (let k = 0; k < branches; k++) {
      const at = pts[1 + Math.floor(Math.random() * (pts.length - 2))]!;
      const e = { x: at.x + (Math.random() - 0.5) * len * 0.5, y: at.y + (Math.random() - 0.7) * len * 0.3, z: at.z + (Math.random() - 0.5) * len * 0.5 };
      this.bolt(at, e, color, 0, life * 0.8, size * 0.7, 1);
    }
  }

  update(dt: number): void {
    this.time += dt;
    this.mat.uniforms.uTime!.value = this.time;
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('vel') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('meta') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('col') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void { this.geo.dispose(); this.mat.dispose(); }
}
