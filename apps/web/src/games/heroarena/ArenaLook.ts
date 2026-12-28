import * as THREE from 'three';

/**
 * Visual da arena (spec 093, fase 3): céu de fim de tarde, chão e muros com textura desenhada por código, faixas de luz,
 * cidade ao fundo e partículas no ar. Nada daqui muda a física: as caixas de colisão continuam as de `HA_ARENA_BOXES`.
 */

let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function speckle(g: CanvasRenderingContext2D, s: number, n: number, alpha: number): void {
  for (let i = 0; i < n; i++) {
    const v = rnd() > 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${rnd() * alpha})`;
    g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
  }
}

/** Piso de concreto escuro com juntas de placa e uma linha de luz azul tênue. */
const floorTex = () => canvasTex(512, (g, s) => {
  g.fillStyle = '#3b4252'; g.fillRect(0, 0, s, s);
  speckle(g, s, 5000, 0.12);
  g.strokeStyle = 'rgba(8,12,22,0.85)'; g.lineWidth = 4;
  g.strokeRect(2, 2, s - 4, s - 4);
  g.strokeStyle = 'rgba(120,150,210,0.18)'; g.lineWidth = 1;
  g.strokeRect(8, 8, s - 16, s - 16);
  g.beginPath(); g.moveTo(s / 2, 8); g.lineTo(s / 2, s - 8); g.moveTo(8, s / 2); g.lineTo(s - 8, s / 2); g.stroke();
});

/** Muros e blocos: painéis de concreto azulado com parafusos. */
const wallTex = () => canvasTex(512, (g, s) => {
  g.fillStyle = '#7d8799'; g.fillRect(0, 0, s, s);
  speckle(g, s, 6000, 0.16);
  g.strokeStyle = 'rgba(25,32,48,0.8)'; g.lineWidth = 5; g.strokeRect(2, 2, s - 4, s - 4);
  g.lineWidth = 2; g.strokeStyle = 'rgba(25,32,48,0.5)';
  g.beginPath(); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.stroke();
  g.fillStyle = 'rgba(20,26,40,0.7)';
  for (const [x, y] of [[20, 20], [s - 20, 20], [20, s - 20], [s - 20, s - 20]] as const) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
});

const crateTex = () => canvasTex(256, (g, s) => {
  g.fillStyle = '#b8782f'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(60,30,5,${0.08 + rnd() * 0.12})`; g.fillRect(0, (i * s) / 6, s, 3); }
  speckle(g, s, 1500, 0.2);
  g.strokeStyle = '#3a2410'; g.lineWidth = 14; g.strokeRect(7, 7, s - 14, s - 14);
  g.beginPath(); g.moveTo(14, 14); g.lineTo(s - 14, s - 14); g.moveTo(s - 14, 14); g.lineTo(14, s - 14); g.lineWidth = 10; g.stroke();
});

const hazardTex = () => canvasTex(128, (g, s) => {
  g.fillStyle = '#16181f'; g.fillRect(0, 0, s, s);
  g.fillStyle = '#ffc21a';
  for (let i = -2; i < 6; i++) { g.beginPath(); g.moveTo(i * 32, s); g.lineTo(i * 32 + 16, s); g.lineTo(i * 32 + 48, 0); g.lineTo(i * 32 + 32, 0); g.fill(); }
});

const emblemTex = () => canvasTex(1024, (g, s) => {
  g.clearRect(0, 0, s, s);
  g.translate(s / 2, s / 2);
  const ring = (r: number, w: number, col: string) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); };
  ring(480, 10, 'rgba(255,194,26,0.9)');
  ring(450, 3, 'rgba(47,196,255,0.8)');
  ring(300, 6, 'rgba(47,196,255,0.7)');
  g.strokeStyle = 'rgba(255,194,26,0.85)'; g.lineWidth = 14; g.lineJoin = 'miter';
  g.beginPath();
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 - Math.PI / 2; g.lineTo(Math.cos(a) * 200, Math.sin(a) * 200); }
  g.closePath(); g.stroke();
  g.fillStyle = 'rgba(255,194,26,0.9)';
  g.beginPath(); g.moveTo(0, -90); g.lineTo(80, 60); g.lineTo(0, 20); g.lineTo(-80, 60); g.closePath(); g.fill();
  for (let i = 0; i < 24; i++) {
    g.save(); g.rotate((i / 24) * Math.PI * 2); g.fillStyle = 'rgba(47,196,255,0.7)'; g.fillRect(-4, -480, 8, i % 2 ? 22 : 40); g.restore();
  }
}, true);

const windowsTex = () => canvasTex(256, (g, s) => {
  g.fillStyle = '#0a0f1c'; g.fillRect(0, 0, s, s);
  for (let y = 6; y < s; y += 14) for (let x = 6; x < s; x += 12) {
    if (rnd() < 0.38) { g.fillStyle = rnd() < 0.7 ? '#ffd27a' : '#7fd0ff'; g.globalAlpha = 0.5 + rnd() * 0.5; g.fillRect(x, y, 6, 8); g.globalAlpha = 1; }
  }
});

/** Reescreve as UVs de uma caixa para o mundo (a textura repete a cada `tile` metros em qualquer tamanho de caixa). */
export function worldUV(geo: THREE.BoxGeometry, center: THREE.Vector3, tile: number): void {
  const pos = geo.attributes.position!;
  const nor = geo.attributes.normal!;
  const uv = geo.attributes.uv!;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + center.x, y = pos.getY(i) + center.y, z = pos.getZ(i) + center.z;
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, x / tile, z / tile);
    else if (ax >= az) uv.setXY(i, z / tile, y / tile);
    else uv.setXY(i, x / tile, y / tile);
  }
  uv.needsUpdate = true;
}

export interface ArenaMaterials { ground: THREE.Material; stone: THREE.Material; crate: THREE.Material; car: THREE.Material }

export function makeMaterials(): ArenaMaterials {
  return {
    ground: new THREE.MeshStandardMaterial({ map: floorTex(), roughness: 0.92, metalness: 0.05 }),
    stone: new THREE.MeshStandardMaterial({ map: wallTex(), roughness: 0.85, metalness: 0.05 }),
    crate: new THREE.MeshStandardMaterial({ map: crateTex(), roughness: 0.75 }),
    car: new THREE.MeshStandardMaterial({ color: 0xd0342c, roughness: 0.3, metalness: 0.65 }),
  };
}

/** Céu em degradê de fim de tarde com o sol baixo na direção da luz da cena. */
export function makeSky(sunDir: THREE.Vector3): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: sunDir.clone().normalize() } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      varying vec3 vP; uniform vec3 sun;
      void main(){
        float h = clamp(vP.y, -0.1, 1.0);
        vec3 horizon = vec3(0.96, 0.62, 0.42);
        vec3 mid = vec3(0.42, 0.50, 0.78);
        vec3 top = vec3(0.07, 0.12, 0.30);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.28, h));
        c = mix(c, top, smoothstep(0.22, 0.9, h));
        float s = max(dot(normalize(vP), sun), 0.0);
        c += vec3(1.0, 0.75, 0.45) * pow(s, 14.0) * 0.55 + vec3(1.0, 0.9, 0.7) * pow(s, 400.0) * 3.0;
        float st = step(0.9975, fract(sin(dot(floor(vP.xz * 260.0 + vP.y * 90.0), vec2(12.9898, 78.233))) * 43758.5453));
        c += vec3(st) * smoothstep(0.45, 0.9, h) * 0.8;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 16), mat);
  m.frustumCulled = false;
  m.renderOrder = -1;
  return m;
}

/** Enfeites fora da física: faixas de luz, perigo no pé dos muros, emblema no chão, cidade ao fundo e poeira no ar. */
export function decorateArena(scene: THREE.Scene): { update: (t: number) => void } {
  const glow = (hex: number, k = 3) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), toneMapped: false });

  // emblema no centro do chão
  const em = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), new THREE.MeshBasicMaterial({ map: emblemTex(), transparent: true, depthWrite: false, opacity: 0.55, toneMapped: false }));
  em.rotation.x = -Math.PI / 2;
  em.position.y = 0.02;
  scene.add(em);

  // muros do perímetro (as caixas reais ficam em y de -3 a 3): faixa de luz no alto e faixa de perigo no pé, do lado de dentro
  const hz = hazardTex();
  for (const [x, z, rot, len] of [[0, -39.9, 0, 80], [0, 39.9, Math.PI, 80], [-39.9, 0, Math.PI / 2, 80], [39.9, 0, -Math.PI / 2, 80]] as const) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.14), glow(0x2fc4ff, 3.2));
    strip.position.set(x, 4.2, z); strip.rotation.y = rot;
    const t = hz.clone(); t.needsUpdate = true; t.repeat.set(len / 2.4, 1);
    const base = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.9), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
    base.position.set(x, 0.45, z); base.rotation.y = rot;
    scene.add(strip, base);
  }

  // cidade distante
  const win = windowsTex();
  const bm = new THREE.MeshBasicMaterial({ map: win, color: 0xffffff, fog: true });
  const city = new THREE.Group();
  for (let i = 0; i < 70; i++) {
    const a = (i / 70) * Math.PI * 2 + rnd() * 0.05;
    const r = 120 + rnd() * 45;
    const w = 8 + rnd() * 14, d = 8 + rnd() * 14, h = 22 + rnd() * 70;
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv!;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * (w / 14), uv.getY(k) * (h / 14));
    const b = new THREE.Mesh(geo, bm);
    b.position.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r);
    b.rotation.y = rnd() * Math.PI;
    city.add(b);
  }
  scene.add(city);

  // poeira e brasas flutuando
  const N = 160;
  const pos = new Float32Array(N * 3);
  const base = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { base[i * 3] = (rnd() - 0.5) * 80; base[i * 3 + 1] = rnd() * 14; base[i * 3 + 2] = (rnd() - 0.5) * 80; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffd9a0, size: 0.09, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  dust.frustumCulled = false;
  scene.add(dust);
  const update = (t: number) => {
    for (let i = 0; i < N; i++) {
      pos[i * 3] = base[i * 3]! + Math.sin(t * 0.15 + i) * 1.5;
      pos[i * 3 + 1] = (base[i * 3 + 1]! + t * (0.2 + (i % 5) * 0.05)) % 14;
      pos[i * 3 + 2] = base[i * 3 + 2]! + Math.cos(t * 0.12 + i * 1.7) * 1.5;
    }
    geo.attributes.position!.needsUpdate = true;
  };
  update(0);
  return { update };
}
