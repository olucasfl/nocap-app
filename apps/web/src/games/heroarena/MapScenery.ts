import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { haMap, type HaMap, type HaModeView, type HaTag } from '@nocap/games/heroarena';
import { worldUV } from './ArenaLook';

/**
 * Cenário dos 5 mapas da Arena de Heróis (spec 094): materiais PBR com mapas desenhados por código (cor, normal,
 * rugosidade e oclusão), `clearcoat`, runas emissivas, grades recortadas por `alphaMap`, reflexo planar, luz volumétrica
 * (cones com Fresnel e fade) e partículas. Só desenha: as caixas de colisão vêm de `HaMap.boxes`, as mesmas do servidor.
 */

export type SceneryQuality = 'baixa' | 'media' | 'alta';

let seed = 4242;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!];
}
function tex(c: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Converte uma imagem de alturas (cinza) num mapa de normais (Sobel). `k` é a força do relevo. */
function normalFrom(height: HTMLCanvasElement, k: number): THREE.CanvasTexture {
  const s = height.width;
  const src = height.getContext('2d')!.getImageData(0, 0, s, s).data;
  const [out, g] = canvas(s);
  const img = g.createImageData(s, s);
  const h = (x: number, y: number) => src[(((y + s) % s) * s + ((x + s) % s)) * 4]! / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (h(x + 1, y - 1) + 2 * h(x + 1, y) + h(x + 1, y + 1)) - (h(x - 1, y - 1) + 2 * h(x - 1, y) + h(x - 1, y + 1));
    const dy = (h(x - 1, y + 1) + 2 * h(x, y + 1) + h(x + 1, y + 1)) - (h(x - 1, y - 1) + 2 * h(x, y - 1) + h(x + 1, y - 1));
    let nx = -dx * k, ny = -dy * k, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    nx /= l; ny /= l; nz /= l;
    const i = (y * s + x) * 4;
    img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = (nz * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(out, false);
}

interface PbrSet { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture; aoMap: THREE.Texture }

/** Desenha cor, relevo e rugosidade juntos: `paint` recebe as 3 telas e pinta a mesma coisa em cada uma. */
function pbr(size: number, k: number, paint: (c: CanvasRenderingContext2D, h: CanvasRenderingContext2D, r: CanvasRenderingContext2D, s: number) => void): PbrSet {
  const [cc, cg] = canvas(size), [hc, hg] = canvas(size), [rc, rg] = canvas(size);
  paint(cg, hg, rg, size);
  // oclusão: o relevo escurece as frestas
  const [ac, ag] = canvas(size);
  ag.drawImage(hc, 0, 0);
  ag.globalCompositeOperation = 'source-over';
  const aoTex = tex(ac, false);
  return { map: tex(cc, true), normalMap: normalFrom(hc, k), roughnessMap: tex(rc, false), aoMap: aoTex };
}
const grain = (g: CanvasRenderingContext2D, s: number, n: number, a: number, light = true) => {
  for (let i = 0; i < n; i++) {
    const v = light && rnd() > 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${rnd() * a})`;
    g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
  }
};

/** Pedra rúnica de Asgard: blocos dourados e cinza com juntas fundas e entalhes. */
const stoneRunic = () => pbr(512, 1.6, (c, h, r, s) => {
  c.fillStyle = '#c9a257'; c.fillRect(0, 0, s, s); h.fillStyle = '#808080'; h.fillRect(0, 0, s, s); r.fillStyle = '#2b2b2b'; r.fillRect(0, 0, s, s);
  const n = 4, b = s / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const j = (rnd() - 0.5) * 20;
    c.fillStyle = `rgb(${215 + j},${176 + j},${98 + j})`; c.fillRect(x * b + 3, y * b + 3, b - 6, b - 6);
    h.fillStyle = `rgb(${150 + j},${150 + j},${150 + j})`; h.fillRect(x * b + 3, y * b + 3, b - 6, b - 6);
    r.fillStyle = `rgb(${40 + rnd() * 30},${40 + rnd() * 30},${40 + rnd() * 30})`; r.fillRect(x * b + 3, y * b + 3, b - 6, b - 6);
  }
  grain(c, s, 1500, 0.04);
});
const concreteWet = () => pbr(512, 1.4, (c, h, r, s) => {
  c.fillStyle = '#2c313b'; c.fillRect(0, 0, s, s); h.fillStyle = '#808080'; h.fillRect(0, 0, s, s); r.fillStyle = '#6e6e6e'; r.fillRect(0, 0, s, s);
  // grão fino de concreto: milhares de pontos de 1 px no relevo e na cor, sem manchas grandes
  for (let i = 0; i < 26000; i++) {
    const v = Math.floor(rnd() * 255);
    h.fillStyle = `rgba(${v},${v},${v},${0.18 + rnd() * 0.2})`; h.fillRect(rnd() * s, rnd() * s, 1, 1);
    const w = rnd() > 0.5 ? 255 : 0;
    c.fillStyle = `rgba(${w},${w},${w},${rnd() * 0.07})`; c.fillRect(rnd() * s, rnd() * s, 1, 1);
    r.fillStyle = `rgba(${v},${v},${v},${0.1 + rnd() * 0.1})`; r.fillRect(rnd() * s, rnd() * s, 1, 1);
  }
  // juntas de dilatação
  c.strokeStyle = 'rgba(0,0,0,0.75)'; c.lineWidth = 2; h.strokeStyle = '#2a2a2a'; h.lineWidth = 3;
  for (const g of [c, h]) { g.beginPath(); g.moveTo(0, 1); g.lineTo(s, 1); g.moveTo(1, 0); g.lineTo(1, s); g.stroke(); }
});
const titanium = () => pbr(512, 2.5, (c, h, r, s) => {
  c.fillStyle = '#8a929c'; c.fillRect(0, 0, s, s); h.fillStyle = '#808080'; h.fillRect(0, 0, s, s); r.fillStyle = '#4a4a4a'; r.fillRect(0, 0, s, s);
  // escovado: linhas finas horizontais
  for (let y = 0; y < s; y += 1) {
    const v = 120 + rnd() * 50;
    c.fillStyle = `rgba(${v},${v + 6},${v + 14},0.35)`; c.fillRect(0, y, s, 1);
    h.fillStyle = `rgba(${120 + rnd() * 30},${120},${120},0.5)`; h.fillRect(0, y, s, 1);
  }
  c.strokeStyle = '#2a2f36'; c.lineWidth = 4; h.strokeStyle = '#202020'; h.lineWidth = 6;
  for (const g of [c, h]) g.strokeRect(2, 2, s - 4, s - 4);
  // rebites
  for (const [x, y] of [[16, 16], [s - 16, 16], [16, s - 16], [s - 16, s - 16]] as const) {
    c.fillStyle = '#c0c6cf'; c.beginPath(); c.arc(x, y, 7, 0, 7); c.fill(); h.fillStyle = '#e0e0e0'; h.beginPath(); h.arc(x, y, 7, 0, 7); h.fill();
  }
});
const asphalt = () => pbr(512, 1.4, (c, h, r, s) => {
  c.fillStyle = '#1b1c22'; c.fillRect(0, 0, s, s); h.fillStyle = '#808080'; h.fillRect(0, 0, s, s); r.fillStyle = '#6a6a6a'; r.fillRect(0, 0, s, s);
  // agregado fino do asfalto
  for (let i = 0; i < 34000; i++) {
    const v = Math.floor(rnd() * 255), x = rnd() * s, y = rnd() * s;
    h.fillStyle = `rgba(${v},${v},${v},${0.2 + rnd() * 0.25})`; h.fillRect(x, y, 1 + (rnd() > 0.85 ? 1 : 0), 1);
    const w = rnd() > 0.5 ? 255 : 0;
    c.fillStyle = `rgba(${w},${w},${w},${rnd() * 0.09})`; c.fillRect(x, y, 1, 1);
    r.fillStyle = `rgba(${v},${v},${v},${0.12 + rnd() * 0.12})`; r.fillRect(x, y, 1, 1);
  }
});
const steelRivets = () => pbr(512, 2, (c, h, r, s) => {
  c.fillStyle = '#58463a'; c.fillRect(0, 0, s, s); h.fillStyle = '#808080'; h.fillRect(0, 0, s, s); r.fillStyle = '#6a6a6a'; r.fillRect(0, 0, s, s);
  grain(c, s, 1500, 0.04);
  c.strokeStyle = '#25190f'; c.lineWidth = 5; h.strokeStyle = '#222'; h.lineWidth = 7;
  for (const g of [c, h]) { g.strokeRect(4, 4, s - 8, s - 8); g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.stroke(); }
  for (let x = 24; x < s; x += 56) for (const y of [18, s - 18, s / 2 + 18, s / 2 - 18]) {
    c.fillStyle = '#8a7260'; c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill(); h.fillStyle = '#f0f0f0'; h.beginPath(); h.arc(x, y, 6, 0, 7); h.fill();
  }
  // ferrugem
  for (let i = 0; i < 30; i++) { c.fillStyle = `rgba(150,70,20,${rnd() * 0.25})`; c.fillRect(rnd() * s, rnd() * s, 20 + rnd() * 50, 4 + rnd() * 10); r.fillStyle = '#d0d0d0'; r.fillRect(rnd() * s, rnd() * s, 20 + rnd() * 50, 4 + rnd() * 10); }
});
const labFloor = () => pbr(512, 1.5, (c, h, r, s) => {
  c.fillStyle = '#c9ced6'; c.fillRect(0, 0, s, s); h.fillStyle = '#808080'; h.fillRect(0, 0, s, s); r.fillStyle = '#2a2a2a'; r.fillRect(0, 0, s, s);
  grain(c, s, 3000, 0.05); c.strokeStyle = '#8c93a0'; c.lineWidth = 3; h.strokeStyle = '#303030'; h.lineWidth = 5;
  for (const g of [c, h]) { g.strokeRect(1, 1, s - 2, s - 2); }
});
const glass = () => pbr(256, 1, (c, h, r, s) => {
  c.fillStyle = '#9ec6d8'; c.fillRect(0, 0, s, s); h.fillStyle = '#808080'; h.fillRect(0, 0, s, s); r.fillStyle = '#101010'; r.fillRect(0, 0, s, s);
});

/** Grade industrial: o `alphaMap` recorta os vãos (alphaTest 0,5). */
function gratingAlpha(): THREE.CanvasTexture {
  const [c, g] = canvas(256);
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#fff';
  for (let i = 0; i < 8; i++) { g.fillRect(i * 32, 0, 6, 256); g.fillRect(0, i * 32, 256, 6); }
  return tex(c, false);
}
/** Runas emissivas: símbolos desenhados em preto com brilho. */
function runeEmissive(color: string): THREE.CanvasTexture {
  const [c, g] = canvas(512);
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = color; g.lineWidth = 7; g.lineCap = 'round'; g.shadowColor = color; g.shadowBlur = 12;
  const glyph = (x: number, y: number, k: number) => {
    g.beginPath();
    const o = k % 6;
    if (o === 0) { g.moveTo(x, y - 40); g.lineTo(x, y + 40); g.moveTo(x, y - 20); g.lineTo(x + 28, y - 36); g.moveTo(x, y); g.lineTo(x + 28, y - 16); }
    else if (o === 1) { g.moveTo(x - 24, y - 40); g.lineTo(x + 24, y + 40); g.moveTo(x + 24, y - 40); g.lineTo(x - 24, y + 40); }
    else if (o === 2) { g.moveTo(x - 24, y + 40); g.lineTo(x, y - 40); g.lineTo(x + 24, y + 40); g.moveTo(x - 14, y + 8); g.lineTo(x + 14, y + 8); }
    else if (o === 3) { g.moveTo(x, y - 40); g.lineTo(x + 26, y); g.lineTo(x, y + 40); g.lineTo(x - 26, y); g.closePath(); }
    else if (o === 4) { g.moveTo(x - 24, y - 40); g.lineTo(x - 24, y + 40); g.lineTo(x + 24, y + 10); g.lineTo(x - 24, y - 12); }
    else { g.arc(x, y, 30, 0, 7); g.moveTo(x, y - 30); g.lineTo(x, y + 30); }
    g.stroke();
  };
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) glyph(64 + col * 128, 64 + row * 128, row * 3 + col + 1);
  return tex(c, true);
}
/** Fachada de prédio com janelas acesas (emissivo). */
function windowsEmissive(): THREE.CanvasTexture {
  const [c, g] = canvas(256);
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
  // fileiras alinhadas: cada andar acende por inteiro ou em trechos, em luz quente ou ciano suave
  for (let y = 0; y < 16; y++) {
    const warm = rnd() > 0.35;
    const lit = rnd() > 0.3;
    for (let x = 0; x < 8; x++) {
      if (!lit && rnd() > 0.25) continue;
      g.fillStyle = warm ? '#ffcf8a' : '#8fe6ff';
      g.globalAlpha = 0.55 + rnd() * 0.3;
      g.fillRect(x * 32 + 6, y * 16 + 4, 20, 8);
    }
  }
  g.globalAlpha = 1;
  return tex(c, true);
}
function neonSign(text: string, color: string, bg = '#08060f'): THREE.CanvasTexture {
  const [c, g] = canvas(512);
  g.fillStyle = bg; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = color; g.lineWidth = 10; g.shadowColor = color; g.shadowBlur = 24;
  g.strokeRect(24, 150, 464, 212);
  g.fillStyle = color; g.font = '700 110px Rajdhani, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 258);
  return tex(c, true);
}

// ---------------------------------------------------------------------------------------------------------------
// materiais por mapa e etiqueta
// ---------------------------------------------------------------------------------------------------------------

function standardFrom(set: PbrSet, o: THREE.MeshPhysicalMaterialParameters & { repeat?: number }): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, aoMap: set.aoMap, ...o });
  m.normalScale = new THREE.Vector2(0.2, 0.2);
  return m;
}

type MatTable = Partial<Record<HaTag, THREE.Material>> & { default: THREE.Material };

function materialsFor(id: HaMap['id'], theme: HaMap['theme']): { table: MatTable; tile: Partial<Record<HaTag, number>> } {
  const grate = gratingAlpha();
  if (id === 'bifrost') {
    const st = stoneRunic();
    const gold = new THREE.MeshPhysicalMaterial({ ...{ map: st.map, normalMap: st.normalMap, aoMap: st.aoMap }, color: 0xffe2a0, metalness: 0.95, roughness: 0.12, envMapIntensity: 2.2, clearcoat: 1, clearcoatRoughness: 0.08 });
    gold.normalScale = new THREE.Vector2(0.2, 0.2);
    const stone = standardFrom(st, { color: 0xb59a63, metalness: 0.55, roughness: 0.32, clearcoat: 0.6 });
    const rune = standardFrom(st, { color: 0x9aa0b8, metalness: 0.2, roughness: 0.7, emissive: 0x2a6bff, emissiveMap: runeEmissive('#4aa8ff'), emissiveIntensity: 2.5 });
    return { table: { default: stone, floor: gold, deck: gold, rune, pillar: stone, rail: gold, wall: stone, step: stone }, tile: { floor: 6, deck: 4, step: 3 } };
  }
  if (id === 'torre') {
    const cw = concreteWet(), ti = titanium();
    const wet = standardFrom(cw, { roughness: 1, metalness: 0.05 });
    wet.normalScale.set(0.4, 0.4);
    const plate = standardFrom(ti, { color: 0xd0d6de, metalness: 0.9, roughness: 1, clearcoat: 0.3 });
    const pad = new THREE.MeshStandardMaterial({ color: 0x111418, emissive: theme.accent, emissiveIntensity: 2.2, roughness: 0.4, metalness: 0.6 });
    return { table: { default: plate, floor: wet, deck: plate, pad, crane: plate, rail: plate, pillar: plate, step: wet }, tile: { floor: 3.5, deck: 3 } };
  }
  if (id === 'cruzamento') {
    const as = asphalt(), st = steelRivets(), wi = windowsEmissive(), gl = glass();
    const asph = standardFrom(as, { roughness: 1, metalness: 0.05 });
    asph.normalScale.set(0.4, 0.4);
    const brick = new THREE.MeshPhysicalMaterial({ color: 0x080b16, emissiveMap: wi, emissive: 0xffffff, emissiveIntensity: 1.4, roughness: 0.1, metalness: 0.9, clearcoat: 1, clearcoatRoughness: 0.05 });
    const car = new THREE.MeshPhysicalMaterial({ color: 0x1e2430, metalness: 0.85, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05 });
    const glassM = standardFrom(gl, { color: 0x9ed8ff, metalness: 0.1, roughness: 0.05, clearcoat: 1, transmission: 0, transparent: true, opacity: 0.55 });
    const steel = standardFrom(st, { roughness: 0.6, metalness: 0.8 });
    const pad = new THREE.MeshStandardMaterial({ color: 0x120a1c, emissive: 0xff3fa8, emissiveIntensity: 2.2 });
    return { table: { default: steel, floor: asph, building: brick, roof: steel, car, pillar: steel, crane: steel, pad, deck: steel, step: asph, wall: glassM }, tile: { floor: 3.5, building: 9 } };
  }
  if (id === 'reator') {
    const st = steelRivets();
    const steel = standardFrom(st, { roughness: 0.75, metalness: 0.65 });
    const grating = new THREE.MeshStandardMaterial({ color: 0x3a3a40, metalness: 0.9, roughness: 0.4, alphaMap: grate, alphaTest: 0.5, side: THREE.DoubleSide });
    const core = new THREE.MeshPhysicalMaterial({ color: 0x2a2a30, metalness: 1, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x401400, emissiveIntensity: 0.6 });
    return { table: { default: steel, floor: steel, deck: steel, wall: steel, core, rune: grating, pillar: steel, crane: steel, step: steel }, tile: { floor: 4, wall: 5 } };
  }
  const lf = labFloor(), ti = titanium();
  const floor = standardFrom(lf, { roughness: 1, metalness: 0.3, clearcoat: 0.6 });
  const wall = standardFrom(ti, { color: 0xe6e9ee, metalness: 0.4, roughness: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2e36, metalness: 0.7, roughness: 0.35 });
  return { table: { default: wall, floor, wall, tower: dark, pillar: dark, deck: dark, crane: wall, pad: new THREE.MeshStandardMaterial({ color: 0x111418, emissive: theme.accent, emissiveIntensity: 2.2 }) }, tile: { floor: 8 } };
}

// ---------------------------------------------------------------------------------------------------------------
// efeitos
// ---------------------------------------------------------------------------------------------------------------

/** Cone de luz volumétrica: Fresnel nas bordas, fade na base e no topo, aditivo. */
function lightCone(color: number, radius: number, height: number): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { c: { value: new THREE.Color(color) }, k: { value: 0.1 }, t: { value: 0 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vY = position.y; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vV; varying float vY; uniform vec3 c; uniform float k; uniform float t;
      void main(){
        float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
        float fade = smoothstep(-0.5, -0.1, vY / ${height.toFixed(1)}) * (1.0 - smoothstep(0.1, 0.5, vY / ${height.toFixed(1)}));
        float flick = 0.85 + 0.15 * sin(t * 1.7 + vY * 0.3);
        gl_FragColor = vec4(c * f * (0.25 + fade * 0.6) * flick * k, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 28, 1, true), mat);
  m.frustumCulled = false;
  return m;
}

/** Hologramas e anéis: cilindro translúcido com listras que sobem. */
function hologram(radius: number, height: number): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { c: { value: new THREE.Color(0xffffff) }, t: { value: 0 }, pulse: { value: 0 } },
    vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `varying vec3 vP; varying vec3 vN; varying vec3 vV; uniform vec3 c; uniform float t; uniform float pulse;
      void main(){
        float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float scan = 0.55 + 0.45 * sin(vP.y * 9.0 - t * 3.0);
        float up = 1.0 - smoothstep(0.0, ${height.toFixed(1)}, vP.y + ${(height / 2).toFixed(1)});
        float a = (0.25 + f * 0.9) * scan * (0.35 + up) * (0.8 + 0.4 * pulse * sin(t * 9.0));
        gl_FragColor = vec4(c * a * 1.6, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 48, 1, true), mat);
}

/** Reflexo planar translúcido: o `Reflector` com o alfa da mistura mais baixo, para a PBR do piso aparecer por baixo. */
function planarReflection(w: number, d: number, quality: SceneryQuality, tint: number, strength: number): Reflector | null {
  if (quality === 'baixa') return null;
  const size = quality === 'alta' ? 1024 : 512;
  // `ReflectorShader` existe em tempo de execução, só falta no tipo
  const base = (Reflector as unknown as { ReflectorShader: { fragmentShader: string } }).ReflectorShader;
  const shader = {
    ...base,
    fragmentShader: base.fragmentShader.replace('gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );', `gl_FragColor = vec4( base.rgb * 0.0 + color * ${strength.toFixed(2)}, ${strength.toFixed(2)} );`),
  };
  const r = new Reflector(new THREE.PlaneGeometry(w, d), { textureWidth: size, textureHeight: size, color: tint, clipBias: 0.003, shader });
  r.rotation.x = -Math.PI / 2;
  const mat = r.material as THREE.ShaderMaterial;
  mat.transparent = true;
  mat.depthWrite = false;
  return r;
}

function pointsCloud(n: number, area: { x: number; y: number; z: number }, color: number, size: number, additive = true): THREE.Points {
  const g = new THREE.BufferGeometry();
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { p[i * 3] = (rnd() - 0.5) * area.x; p[i * 3 + 1] = rnd() * area.y; p[i * 3 + 2] = (rnd() - 0.5) * area.z; }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0.8, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}

/** Céu de cada mapa: nebulosa cósmica (Bifrost), noite de cidade, neon, forja e estúdio. */
function skyFor(id: HaMap['id'], theme: HaMap['theme']): THREE.Mesh {
  const frag: Record<string, string> = {
    bifrost: `
      float n(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
      float noise(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(mix(n(i),n(i+vec3(1,0,0)),f.x),mix(n(i+vec3(0,1,0)),n(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(n(i+vec3(0,0,1)),n(i+vec3(1,0,1)),f.x),mix(n(i+vec3(0,1,1)),n(i+vec3(1,1,1)),f.x),f.y),f.z); }
      vec3 sky(vec3 d){
        float a = noise(d*3.0)*0.6 + noise(d*7.0)*0.3 + noise(d*15.0)*0.1;
        vec3 neb = mix(vec3(0.05,0.02,0.18), vec3(0.30,0.07,0.38), smoothstep(0.4,0.85,a));
        neb = mix(neb, vec3(0.05,0.22,0.5), smoothstep(0.6,0.95,noise(d*4.0+7.0)) * 0.6);
        float st = step(0.996, n(floor(d*220.0)));
        float hz = pow(1.0-abs(d.y), 6.0);
        return neb + vec3(st) + vec3(1.0,0.7,0.3) * hz * 0.22;
      }`,
    torre: `vec3 sky(vec3 d){ float h=clamp(d.y,-0.1,1.0); vec3 c = mix(vec3(0.08,0.12,0.2), vec3(0.01,0.02,0.06), smoothstep(0.0,0.6,h)); float st=step(0.997,fract(sin(dot(floor(d*240.0),vec3(12.9,78.2,37.7)))*43758.5)); return c + vec3(st)*smoothstep(0.3,0.9,h); }`,
    cruzamento: `vec3 sky(vec3 d){ float h=clamp(d.y,-0.1,1.0); vec3 c = mix(vec3(0.16,0.04,0.2), vec3(0.015,0.01,0.06), smoothstep(0.0,0.5,h)); return c; }`,
    reator: `vec3 sky(vec3 d){ float h=clamp(d.y,-0.1,1.0); return mix(vec3(0.25,0.08,0.02), vec3(0.03,0.015,0.01), smoothstep(0.0,0.5,h)); }`,
    danger: `vec3 sky(vec3 d){ float h=clamp(d.y,-0.1,1.0); return mix(vec3(0.86,0.88,0.92), vec3(0.62,0.66,0.74), smoothstep(0.0,0.8,h)); }`,
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; ${frag[id]} void main(){ gl_FragColor = vec4(sky(normalize(vP)), 1.0);
      #include <colorspace_fragment>
    }`,
  });
  void theme;
  const m = new THREE.Mesh(new THREE.SphereGeometry(330, 32, 16), mat);
  m.frustumCulled = false;
  m.renderOrder = -1;
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// cenário
// ---------------------------------------------------------------------------------------------------------------

export class MapScenery {
  readonly map: HaMap;
  readonly group = new THREE.Group();
  /** Luz do sol para a cena ajustar. */
  readonly sunColor: number;
  private readonly tickers: Array<(t: number, dt: number) => void> = [];
  private readonly disposables: Array<{ dispose(): void }> = [];
  private holo: THREE.Mesh | null = null;
  private orbMeshes: THREE.Group[] = [];
  private cones: THREE.Mesh[] = [];
  private zone: THREE.Mesh | null = null;
  private core: THREE.Group | null = null;
  private cars = 0;
  private readonly addedGeos: THREE.Object3D[] = [];
  private waveK = 0;
  private holoColor = new THREE.Color(0xffffff);
  private heat: THREE.Points | null = null;

  constructor(readonly scene: THREE.Scene, mapId: string, readonly quality: SceneryQuality) {
    this.map = haMap(mapId);
    const m = this.map;
    this.sunColor = m.theme.sun;
    const { table, tile } = materialsFor(m.id, m.theme);

    // sol, névoa e fundo do mapa
    const deep: Record<string, number> = { bifrost: 0x0b0716, torre: 0x070912, cruzamento: 0x0b0716, reator: 0x120805 };
    const fogCol = deep[m.id] ?? m.theme.fog;
    scene.background = new THREE.Color(fogCol);
    scene.fog = m.id === 'danger' ? new THREE.Fog(m.theme.fog, m.theme.fogNear, m.theme.fogFar) : new THREE.FogExp2(fogCol, m.id === 'reator' ? 0.011 : m.id === 'cruzamento' ? 0.01 : 0.008);
    const sky = skyFor(m.id, m.theme);
    this.group.add(sky);

    // caixas de colisão desenhadas com o material da etiqueta
    m.boxes.forEach((b, i) => {
      if (b.tag === 'car') { this.addCar(b); return; }
      if (b.tag === 'core') { this.addCorePedestal(b); return; }
      const geo = new THREE.BoxGeometry(b.h.x * 2, b.h.y * 2, b.h.z * 2);
      worldUV(geo, new THREE.Vector3(b.c.x, b.c.y, b.c.z), tile[b.tag] ?? 3);
      geo.setAttribute('uv1', geo.attributes.uv!.clone());
      const mesh = new THREE.Mesh(geo, table[b.tag] ?? table.default);
      mesh.position.set(b.c.x, b.c.y, b.c.z);
      if (b.rot) mesh.quaternion.set(b.rot.x, b.rot.y, b.rot.z, b.rot.w);
      mesh.castShadow = b.tag !== 'floor' && b.tag !== 'pad';
      mesh.receiveShadow = true;
      mesh.userData.i = i;
      this.group.add(mesh);
    });
    this.disposables.push(...Object.values(table).filter(Boolean) as THREE.Material[]);

    this.dress(m);
    scene.add(this.group);
  }

  /** Carro composto no lugar da caixa de colisão: chassi, cabine com vidro, rodas, faróis e lanternas emissivos. */
  private addCar(b: HaMap['boxes'][number]): void {
    const long = b.h.x > b.h.z; // eixo comprido do carro
    const L = Math.max(b.h.x, b.h.z) * 2, W = Math.min(b.h.x, b.h.z) * 2;
    const hues = [0x8a0f1c, 0x143a7a, 0x1d6b4a, 0x202531, 0xb87a14, 0x6b2a8a];
    const body = new THREE.MeshPhysicalMaterial({ color: hues[this.cars++ % hues.length]!, metalness: 0.85, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
    const glassM = new THREE.MeshPhysicalMaterial({ color: 0x0c1824, metalness: 0.95, roughness: 0.04, clearcoat: 1, envMapIntensity: 2 });
    const tire = new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.9 });
    const rimM = new THREE.MeshStandardMaterial({ color: 0xc8ccd4, metalness: 1, roughness: 0.25 });
    const head = new THREE.MeshBasicMaterial({ color: 0xfff1c4, toneMapped: false });
    const tail = new THREE.MeshBasicMaterial({ color: 0xff2a2a, toneMapped: false });
    this.disposables.push(body, glassM, tire, rimM, head, tail);
    const car = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, cast = true) => {
      const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.castShadow = cast; car.add(mesh); return mesh;
    };
    // carro modelado ao longo de +Z (comprimento L, largura W), 1,8 m de altura total (cabe na caixa de colisão)
    add(new THREE.BoxGeometry(W, 0.55, L), body, 0, 0.62, 0);
    add(new THREE.BoxGeometry(W * 0.9, 0.2, L * 0.34), body, 0, 0.99, L * 0.3); // capô
    const cab = add(new THREE.BoxGeometry(W * 0.86, 0.5, L * 0.42), glassM, 0, 1.2, -L * 0.08);
    cab.scale.set(1, 1, 1);
    add(new THREE.BoxGeometry(W * 0.8, 0.06, L * 0.34), body, 0, 1.47, -L * 0.08); // teto
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const t = add(new THREE.CylinderGeometry(0.36, 0.36, 0.28, 20), tire, sx * (W / 2 - 0.05), 0.36, sz * L * 0.32);
      t.rotation.z = Math.PI / 2;
      const r = add(new THREE.CylinderGeometry(0.2, 0.2, 0.3, 14), rimM, sx * (W / 2 - 0.04), 0.36, sz * L * 0.32, false);
      r.rotation.z = Math.PI / 2;
    }
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.3, 0.14, 0.06), head, sx * W * 0.32, 0.72, L / 2 + 0.01, false);
      add(new THREE.BoxGeometry(0.3, 0.12, 0.06), tail, sx * W * 0.32, 0.74, -L / 2 - 0.01, false);
    }
    car.position.set(b.c.x, b.c.y - b.h.y, b.c.z);
    car.rotation.y = long ? Math.PI / 2 : 0;
    this.group.add(car);
    this.addedGeos.push(car);
  }

  /** Núcleo do reator: a caixa de colisão não é desenhada; vira um pedestal baixo com campo de contenção translúcido, para os anéis e a esfera aparecerem. */
  private addCorePedestal(b: HaMap['boxes'][number]): void {
    const metal = new THREE.MeshPhysicalMaterial({ color: 0x2a2a30, metalness: 1, roughness: 0.15, clearcoat: 1, emissive: 0x401400, emissiveIntensity: 0.6 });
    const field = new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    this.disposables.push(metal, field);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(b.h.x * 0.95, b.h.x * 1.05, 1.4, 32), metal);
    base.position.set(b.c.x, 0.7, b.c.z); base.castShadow = base.receiveShadow = true;
    const fld = new THREE.Mesh(new THREE.CylinderGeometry(b.h.x * 0.9, b.h.x * 0.9, b.h.y * 1.6, 32, 1, true), field);
    fld.position.set(b.c.x, 1.4 + b.h.y * 0.8, b.c.z);
    this.group.add(base, fld);
    this.addedGeos.push(base, fld);
  }

  // ---- decoração por mapa ----
  private dress(m: HaMap): void {
    const t = m.theme;
    if (m.id === 'bifrost') {
      // reflexo planar no piso dourado (o ceu cosmico aparece nele)
      const refl = planarReflection(32, 76, this.quality, 0xffe2a0, 0.38);
      if (refl) { refl.position.set(0, 0.012, 0); this.group.add(refl); }
      // feixes arco-íris/dourados descendo no centro: fecham na morte súbita
      const cols = [0xffc84a, 0xff6ad5, 0x4ad0ff, 0x7dff9a];
      cols.forEach((c, i) => {
        const cone = lightCone(c, 5.5, 60);
        const a = (i / cols.length) * Math.PI * 2;
        cone.position.set(Math.cos(a) * 6, 26, Math.sin(a) * 6);
        cone.userData.base = { x: Math.cos(a) * 6, z: Math.sin(a) * 6, r: 5.5 };
        this.cones.push(cone);
        this.group.add(cone);
      });
      // faixa de energia azul nas bordas
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.1, 76), new THREE.MeshBasicMaterial({ color: 0x5ab4ff }));
      for (const x of [-15.4, 15.4]) { const s = strip.clone(); s.position.set(x, 0.06, 0); this.group.add(s); }
      this.group.add(pointsCloud(this.quality === 'baixa' ? 80 : 260, { x: 70, y: 40, z: 90 }, 0xffd88a, 0.22));
      // zona de morte súbita: cilindro vermelho translúcido que fecha
      const zone = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 40, 64, 1, true), new THREE.MeshBasicMaterial({ color: 0xff3a3a, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      zone.position.y = 18; zone.visible = false; this.zone = zone; this.group.add(zone);
    } else if (m.id === 'torre') {
      const c = m.point!.c;
      // holograma da zona de captura (a cor muda com o estado)
      const holo = hologram(m.point!.r, 7);
      holo.position.set(c.x, c.y + 3.5, c.z);
      this.holo = holo;
      this.group.add(holo);
      const ring = new THREE.Mesh(new THREE.RingGeometry(m.point!.r - 0.35, m.point!.r, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(c.x, c.y + 0.03, c.z); ring.userData.ring = true;
      this.group.add(ring);
      this.holoRing = ring;
      // poças planares no fosso e no terraço
      const pit = planarReflection(24, 24, this.quality, 0x8aa8ff, 0.3);
      if (pit) { pit.position.set(0, c.y + 0.01, 0); this.group.add(pit); }
      const top = planarReflection(80, 80, this.quality === 'alta' ? 'media' : 'baixa', 0x6a7a99, 0.22);
      if (top) { top.position.set(0, 0.012, 0); this.group.add(top); }
      this.addSkyline(t, 12);
      const rain = pointsCloud(this.quality === 'baixa' ? 400 : 1600, { x: 90, y: 40, z: 90 }, 0xaec8ff, 0.07, false);
      this.tickers.push((_t, dt) => {
        const p = rain.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i++) { let y = p.getY(i) - dt * 28; if (y < 0) y += 40; p.setY(i, y); }
        p.needsUpdate = true;
      });
      this.group.add(rain);
      // faíscas dos guindastes
      this.heat = pointsCloud(80, { x: 8, y: 6, z: 8 }, 0xffb14a, 0.15);
      this.heat.position.set(34, 12, 34);
      this.group.add(this.heat);
      this.addFloodlights([[-34, 22, -34], [34, 22, -34], [-34, 22, 34], [34, 22, 34]], 0x9fc8ff, 0xa8d8ff);
    } else if (m.id === 'cruzamento') {
      const wet = planarReflection(92, 92, this.quality, 0xff7ad9, 0.28);
      if (wet) { wet.position.set(0, 0.012, 0); this.group.add(wet); }
      // outdoors neon nas fachadas voltadas ao centro
      const signs: Array<[number, number, number, string, string]> = [
        [-17.6, 4.5, -30, 'NEON', '#ff3fa8'], [17.6, 4.5, -30, 'DINER', '#35e6ff'], [-17.6, 4.5, 30, 'HERO', '#ffd23f'], [17.6, 4.5, 30, 'BAR', '#7dff9a'],
      ];
      signs.forEach(([x, y, z, txt, col], i) => {
        const mat = new THREE.MeshBasicMaterial({ map: neonSign(txt, col), toneMapped: false });
        const map = mat.map!; map.repeat.set(1, 0.5); map.offset.set(0, 0.25);
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 5), mat);
        const dir = x < 0 ? 1 : -1;
        sign.position.set(x + dir * 0.25, y, z);
        sign.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
        // moldura de metal escuro e dois tubos de luz no topo e na base
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5.6, 10.6), new THREE.MeshStandardMaterial({ color: 0x14161c, metalness: 0.9, roughness: 0.35 }));
        frame.position.set(x + dir * 0.0, y, z);
        const tubeM = new THREE.MeshBasicMaterial({ color: new THREE.Color(col), toneMapped: false });
        const tube = (dy: number) => { const t = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 10.2), tubeM); t.position.set(x + dir * 0.3, y + dy, z); return t; };
        this.group.add(frame, sign, tube(2.8), tube(-2.8));
        const l = new THREE.PointLight(new THREE.Color(col), 18, 28, 2);
        l.position.set(x + (x < 0 ? 2 : -2), y, z);
        if (i % 2 === 0 || this.quality === 'alta') this.group.add(l);
      });
      this.addFloodlights([[-14, 15.5, 14], [14, 15.5, -14], [14, 15.5, 14], [-14, 15.5, -14]], 0xffd8a0, 0xffe0b0);
      // hidrantes e vapor dos bueiros
      const steam = pointsCloud(this.quality === 'baixa' ? 60 : 180, { x: 1.4, y: 5, z: 1.4 }, 0xd8d8f0, 0.5, false);
      const steam2 = steam.clone(); steam2.position.set(-22, 0, 8); steam.position.set(20, 0, -10);
      this.group.add(steam, steam2);
      this.tickers.push((_t, dt) => { for (const s of [steam, steam2]) { const p = s.geometry.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { let y = p.getY(i) + dt * 1.6; if (y > 5) y -= 5; p.setY(i, y); } p.needsUpdate = true; } });
      // orbs fixos: cura (verde) e carga de Ultimate (dourado)
      m.orbs.forEach((o, i) => {
        const g = new THREE.Group();
        const col = i % 2 === 0 ? 0x4dff7a : 0xffc84a;
        g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 2), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 3, roughness: 0.2 })));
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.04, 8, 32), new THREE.MeshBasicMaterial({ color: col }));
        ring.rotation.x = Math.PI / 2; g.add(ring);
        g.add(lightCone(col, 0.9, 6));
        g.position.set(o.x, o.y + 0.7, o.z);
        this.orbMeshes.push(g);
        this.group.add(g);
      });
    } else if (m.id === 'reator') {
      // núcleo: esfera de plasma e anéis metálicos giratórios com clearcoat
      const core = new THREE.Group();
      const plasma = new THREE.Mesh(new THREE.SphereGeometry(1.7, 32, 24), new THREE.MeshStandardMaterial({ color: 0xff7a2a, emissive: 0xff5a10, emissiveIntensity: 3, roughness: 0.3 }));
      plasma.name = 'plasma';
      core.add(plasma);
      const ringMat = new THREE.MeshPhysicalMaterial({ color: 0x8a909c, metalness: 1, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 });
      for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(2.4 + i * 0.5, 0.17, 16, 64), ringMat); r.rotation.set(i * 1.0, i * 0.6, 0); r.name = `ring${i}`; core.add(r); }
      const light = new THREE.PointLight(0xff6a1a, 40, 60, 2); light.name = 'coreLight'; core.add(light);
      core.position.set(0, 5.2, 0);
      this.core = core;
      this.group.add(core);
      // portais de invasão
      m.portals.forEach((p) => {
        const portal = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.22, 12, 40), new THREE.MeshStandardMaterial({ color: 0x4fd0ff, emissive: 0x4fd0ff, emissiveIntensity: 3 }));
        portal.position.set(p.x * 1.06, 2.6, p.z * 1.06);
        portal.lookAt(0, 2.6, 0);
        this.group.add(portal);
        const l = new THREE.PointLight(0x4fd0ff, 14, 16, 2); l.position.set(p.x * 0.95, 2.6, p.z * 0.95); if (this.quality !== 'baixa') this.group.add(l);
      });
      // cinzas e brasas
      this.heat = pointsCloud(this.quality === 'baixa' ? 150 : 600, { x: 66, y: 24, z: 66 }, 0xff9a3a, 0.14);
      this.group.add(this.heat);
      const ash = pointsCloud(this.quality === 'baixa' ? 100 : 400, { x: 66, y: 24, z: 66 }, 0x8a7a70, 0.12, false);
      this.group.add(ash);
      this.tickers.push((_t, dt) => {
        for (const [pts, up] of [[this.heat!, 1.2 + this.waveK], [ash, -0.6]] as const) {
          const p = pts.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < p.count; i++) { let y = p.getY(i) + dt * up; if (y > 24) y -= 24; if (y < 0) y += 24; p.setY(i, y); }
          p.needsUpdate = true;
        }
      });
      this.cones.push(lightCone(0xff7a2a, 3, 30)); this.cones[0]!.position.set(0, 20, 0); this.group.add(this.cones[0]!);
      m.orbs.forEach((o, i) => {
        const g = new THREE.Group();
        const col = i % 2 === 0 ? 0x4dff7a : 0xffc84a;
        g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 2), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 3 })));
        g.position.set(o.x, o.y + 0.7, o.z); this.orbMeshes.push(g); this.group.add(g);
      });
    } else {
      // Danger Room: grade holográfica que pulsa, marcas de distância e luz de estúdio
      const grid = new THREE.Mesh(new THREE.PlaneGeometry(60, 120), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
        uniforms: { t: { value: 0 }, p: { value: new THREE.Vector3(0, 0, 0) }, pt: { value: -10 }, c: { value: new THREE.Color(t.accent) } },
        vertexShader: 'varying vec2 vU; varying vec3 vW; void main(){ vU = position.xy; vW = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `varying vec2 vU; varying vec3 vW; uniform float t; uniform vec3 p; uniform float pt; uniform vec3 c;
          void main(){
            vec2 g = abs(fract(vW.xz / 2.0 - 0.5) - 0.5) / fwidth(vW.xz / 2.0);
            float line = 1.0 - min(min(g.x, g.y), 1.0);
            float d = distance(vW.xz, p.xz);
            float wave = smoothstep(2.0, 0.0, abs(d - (t - pt) * 14.0)) * step(0.0, t - pt) * step(t - pt, 1.6);
            float a = line * (0.18 + wave * 1.4) + wave * 0.15;
            gl_FragColor = vec4(c * a, 1.0);
            #include <colorspace_fragment>
          }`,
      }));
      grid.rotation.x = -Math.PI / 2; grid.position.y = 0.02;
      this.gridMat = grid.material as THREE.ShaderMaterial;
      this.group.add(grid);
      // corredor de distância: faixas e números no chão
      m.marks.forEach((d) => {
        const z = 54 - d;
        const bar = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.35), new THREE.MeshBasicMaterial({ color: 0x3fe0ff, toneMapped: false }));
        bar.rotation.x = -Math.PI / 2; bar.position.set(0, 0.04, z); this.group.add(bar);
        const [c, g] = canvas(256);
        g.fillStyle = '#3fe0ff'; g.font = '700 150px Rajdhani, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(`${d}m`, 128, 128);
        const lab = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ map: tex(c, true), transparent: true, toneMapped: false, depthWrite: false }));
        lab.rotation.x = -Math.PI / 2; lab.position.set(-9, 0.05, z - 2.4); this.group.add(lab);
      });
      const refl = planarReflection(60, 120, this.quality, 0xffffff, 0.22);
      if (refl) { refl.position.set(0, 0.012, 0); this.group.add(refl); }
      // painéis de luz de estúdio no teto
      for (let i = 0; i < 6; i++) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(10, 3), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
        panel.rotation.x = Math.PI / 2; panel.position.set(i % 2 ? 12 : -12, 13.5, 40 - Math.floor(i / 2) * 36); this.group.add(panel);
      }
    }
  }

  private gridMat: THREE.ShaderMaterial | null = null;
  private holoRing: THREE.Mesh | null = null;

  /** Postes com cone de luz volumétrica. */
  private addFloodlights(spots: Array<[number, number, number]>, light: number, cone: number): void {
    for (const [x, y, z] of spots) {
      const c = lightCone(cone, 4.6, y + 2);
      c.position.set(x, y / 2, z);
      this.cones.push(c);
      this.group.add(c);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8), new THREE.MeshBasicMaterial({ color: light, toneMapped: false }));
      lamp.position.set(x, y + 0.2, z);
      this.group.add(lamp);
    }
  }

  /** Horizonte de metrópole: prédios longe com janelas emissivas. */
  private addSkyline(t: HaMap['theme'], n: number): void {
    const wi = windowsEmissive();
    const mat = new THREE.MeshStandardMaterial({ color: 0x070a14, emissiveMap: wi, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.1, metalness: 0.9 });
    void t;
    for (let i = 0; i < n * 4; i++) {
      const a = (i / (n * 4)) * Math.PI * 2 + rnd() * 0.1;
      const d = 95 + rnd() * 40;
      const h = 30 + rnd() * 90, w = 8 + rnd() * 14;
      const geo = new THREE.BoxGeometry(w, h, w);
      worldUV(geo, new THREE.Vector3(0, 0, 0), 14);
      const b = new THREE.Mesh(geo, mat);
      b.position.set(Math.cos(a) * d, h / 2 - 12, Math.sin(a) * d);
      this.group.add(b);
    }
  }

  // ---- estado do modo ----
  /** Atualiza o que muda com o jogo: cor da zona, orbs, onda, zona de morte súbita, pulso do treino. */
  setMode(m: HaModeView | undefined): void {
    if (!m) return;
    if (m.hp && this.holo) {
      // Neutro branco, time azul ciano, time vermelho carmesim, disputa âmbar pulsante
      const col = m.hp.contested ? 0xffb02e : m.hp.owner === 0 ? 0x22d8ff : m.hp.owner === 1 ? 0xdc143c : 0xffffff;
      this.holoColor.setHex(col);
      const u = (this.holo.material as THREE.ShaderMaterial).uniforms;
      (u.c!.value as THREE.Color).copy(this.holoColor);
      u.pulse!.value = m.hp.contested ? 1 : 0;
      (this.holoRing!.material as THREE.MeshBasicMaterial).color.copy(this.holoColor);
    }
    if (m.orbs) m.orbs.forEach((o, i) => { const g = this.orbMeshes[i]; if (g) g.visible = o[4] === 1; });
    if (m.wv) this.waveK = Math.min(4, m.wv.n * 0.35);
    if (m.rd && this.zone) {
      this.zone.visible = m.rd.ph === 2;
      if (m.rd.ph === 2) this.zone.scale.set(m.rd.zr, 1, m.rd.zr);
      // os feixes dourados se fecham na morte súbita
      const k = m.rd.ph === 2 ? Math.max(0.05, m.rd.zr / this.map.radius) : 1;
      for (const c of this.cones) c.scale.set(k, 1, k);
    }
  }

  /** Pulso radial na grade do treino (ao pisar ou usar poder). */
  pulse(x: number, z: number, t: number): void {
    if (!this.gridMat) return;
    (this.gridMat.uniforms.p!.value as THREE.Vector3).set(x, 0, z);
    this.gridMat.uniforms.pt!.value = t;
  }

  update(t: number, dt: number): void {
    for (const f of this.tickers) f(t, dt);
    for (const c of this.cones) { const u = (c.material as THREE.ShaderMaterial).uniforms; u.t!.value = t; }
    if (this.holo) { (this.holo.material as THREE.ShaderMaterial).uniforms.t!.value = t; this.holo.rotation.y = t * 0.4; }
    if (this.gridMat) this.gridMat.uniforms.t!.value = t;
    this.orbMeshes.forEach((g, i) => { g.rotation.y = t * 1.4 + i; g.position.y += Math.sin(t * 2 + i) * 0.003; });
    if (this.core) {
      this.core.children.forEach((c, i) => { if (c.name.startsWith('ring')) c.rotation.z += dt * (0.6 + i * 0.4); });
      const plasma = this.core.getObjectByName('plasma') as THREE.Mesh;
      const k = 1 + Math.sin(t * 3) * 0.04 * (1 + this.waveK);
      plasma.scale.setScalar(k);
      (plasma.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.6 + this.waveK * 0.7 + Math.sin(t * 5) * 0.5;
      (this.core.getObjectByName('coreLight') as THREE.PointLight).intensity = 36 + this.waveK * 18;
    }
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) x.dispose();
      if ((o as Reflector).dispose && o instanceof Reflector) (o as Reflector).dispose();
    });
    for (const d of this.disposables) d.dispose();
  }
}
