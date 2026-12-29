import * as THREE from 'three';
import { HA_ACT } from '@nocap/games/heroarena';
import type { HeroKind } from './HeroGear';
import type { RigIn } from './HeroRig';

/**
 * Pintura e peças dos heróis (spec 094). Tudo é calculado uma vez por arquivo (`prepareSkin`) e depois por herói em campo
 * (`dressProps`). As marcas do traje (aranha do Tecelão, olhos da máscara, estrela do Bastião) são decalques projetados
 * no espaço do corpo, na pose de ligação: fazem parte do tecido e acompanham a pele, não flutuam.
 */
export interface Disposable { dispose(): void }
export interface SkinInfo {
  head: THREE.Box3;
  torso: THREE.Box3;
  /** Altura e centro do corpo (espaço do personagem, pés em y = 0). */
  body: THREE.Box3;
}

export interface Props {
  update(dt: number, t: number, i: RigIn, s: { act: number; dead: boolean; hide: boolean }): void;
  jets(k: number, ground: number): void;
  glow(k: number): void;
  dispose(): void;
}

export interface PropCtx {
  bone: (n: string) => THREE.Object3D;
  owned: Disposable[];
  hand: { L: THREE.Object3D; R: THREE.Object3D };
  chest: THREE.Object3D;
  head: THREE.Object3D;
  hips: THREE.Object3D;
  feet: THREE.Object3D[];
  lowerLeg: { L: THREE.Object3D; R: THREE.Object3D };
  upperArm: { L: THREE.Object3D; R: THREE.Object3D };
  lowerArm: { L: THREE.Object3D; R: THREE.Object3D };
  upperLeg: { L: THREE.Object3D; R: THREE.Object3D };
}

// ---- regiões do corpo ----------------------------------------------------------------------------------------------
const REG = ['head', 'hand', 'boot', 'forearm', 'shoulder', 'arm', 'pelvis', 'thigh', 'shin', 'torso'] as const;
type Region = (typeof REG)[number];
function regionOf(name: string): Region {
  const n = name.toLowerCase();
  if (/head|neck|hair|jaw|eye/.test(n)) return 'head';
  if (/hand|palm|finger|thumb|index|middle(?!_spine)|ring|pinky|wrist/.test(n)) return 'hand';
  if (/foot|toe|heel/.test(n)) return 'boot';
  if (/forearm|lowerarm|elbow/.test(n)) return 'forearm';
  if (/shoulder/.test(n)) return 'shoulder';
  if (/upperarm|^arm|arm[lr]?$|(left|right)arm/.test(n)) return 'arm';
  if (/hips|pelvis/.test(n)) return 'pelvis';
  if (/thigh|upleg|upperleg/.test(n)) return 'thigh';
  if (/shin|lowerleg|^leg|(left|right)leg|leg[lr]?$/.test(n)) return 'shin';
  return 'torso';
}
const regId = (r: Region) => REG.indexOf(r);

const SKIN = 0xe3b08a;
interface PalCtx { ny: number; face: boolean; back: boolean }
type Pal = (g: Region, p: PalCtx) => number;
const PAL: Partial<Record<HeroKind, Pal>> = {
  // (a divisão vermelho/azul do Tecelão é refeita por pixel no shader, para a linha da cintura ficar reta)
  tecelao: (g, p) => ({ head: 0xb80f1c, hand: 0xb80f1c, boot: 0xb80f1c, forearm: 0xb80f1c, shoulder: 0xb80f1c, arm: 0xb80f1c, pelvis: 0x16339a, thigh: 0x16339a, shin: p.ny < 0.14 ? 0xb80f1c : 0x16339a, torso: p.ny > 0.52 ? 0xb80f1c : 0x16339a })[g],
  bastiao: (g, p) => {
    if (g === 'head') return p.face ? SKIN : 0x15307f;
    if (g === 'torso') return p.ny < 0.56 && p.ny > 0.4 ? (Math.floor((p.ny - 0.4) * 62) % 2 ? 0xe9e9e9 : 0xb3121f) : 0x15307f;
    return ({ hand: 0x5a3417, boot: 0x4a2a14, forearm: 0x15307f, shoulder: 0x15307f, arm: 0x15307f, pelvis: 0x15307f, thigh: 0x15307f, shin: 0x15307f, head: 0, torso: 0 })[g];
  },
  estrondo: (g) => {
    if (g === 'head') return 0xe3b94a;
    if (g === 'torso') return 0x25324c;
    return ({ hand: 0x3a2a1a, boot: 0x4a3524, forearm: 0x9aa4b8, shoulder: 0x25324c, arm: 0x25324c, pelvis: 0x3a2a1f, thigh: 0x25324c, shin: 0x25324c, head: 0, torso: 0 })[g];
  },
};

const tmpV = new THREE.Vector3();

/** Escala o arquivo para a altura do jogo, pinta por região e grava o espaço do corpo na pose de ligação. */
export function prepareSkin(root: THREE.Object3D, kind: HeroKind, height: number, width: number): SkinInfo {
  // o robô tem cabeça enorme (alvo fácil demais): encolhe a cabeça antes de medir o corpo
  // cabeças um pouco achatadas no eixo Y: tiram o aspecto alongado e equilibram com os ombros
  const headBone = kind === 'bastiao' || kind === 'estrondo' ? root.getObjectByName('Head') : null;
  if (headBone) headBone.scale.y *= 0.9;
  root.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(root, true);
  const s = height / Math.max(1e-6, box.max.y - box.min.y);
  root.scale.set(root.scale.x * s * width, root.scale.y * s, root.scale.z * s * width);
  root.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(root, true);
  root.position.set(root.position.x - (box.max.x + box.min.x) / 2, root.position.y - box.min.y, root.position.z - (box.max.z + box.min.z) / 2);
  root.updateMatrixWorld(true);
  const body = new THREE.Box3().setFromObject(root, true);

  const region = new Map<THREE.Mesh, Region[]>();
  const regBox: Record<string, THREE.Box3> = {};
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  let n = 0;
  for (const m of meshes) {
    const geo = m.geometry;
    const pos = geo.getAttribute('position');
    const count = pos.count;
    const regs: Region[] = new Array<Region>(count);
    const bp = new Float32Array(count * 3);
    const ri = new Float32Array(count);
    const sk = m as THREE.SkinnedMesh;
    if (sk.isSkinnedMesh) {
      sk.updateMatrixWorld(true);
      sk.skeleton.update();
      const si = geo.getAttribute('skinIndex'), sw = geo.getAttribute('skinWeight');
      for (let i = 0; i < count; i++) {
        let bi = 0, bw = -1;
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = si.getComponent(i, k); } }
        regs[i] = regionOf(sk.skeleton.bones[bi]?.name ?? 'torso');
        sk.getVertexPosition(i, tmpV).applyMatrix4(sk.matrixWorld);
        bp[i * 3] = tmpV.x; bp[i * 3 + 1] = tmpV.y; bp[i * 3 + 2] = tmpV.z;
        ri[i] = regId(regs[i]!);
      }
    } else {
      const r = regionOf(m.parent?.name ?? m.name);
      for (let i = 0; i < count; i++) {
        tmpV.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        bp[i * 3] = tmpV.x; bp[i * 3 + 1] = tmpV.y; bp[i * 3 + 2] = tmpV.z;
        regs[i] = r; ri[i] = regId(r);
      }
    }
    for (let i = 0; i < count; i++) (regBox[regs[i]!] ??= new THREE.Box3()).expandByPoint(tmpV.set(bp[i * 3]!, bp[i * 3 + 1]!, bp[i * 3 + 2]!));
    geo.setAttribute('bpos', new THREE.BufferAttribute(bp, 3));
    geo.setAttribute('regi', new THREE.BufferAttribute(ri, 1));
    region.set(m, regs);
    m.userData.parity = ++n;
  }
  const head = regBox.head ?? new THREE.Box3();
  const torso = regBox.torso ?? new THREE.Box3();
  const pal = PAL[kind];
  const cx = (head.max.x + head.min.x) / 2, cz = (head.max.z + head.min.z) / 2;
  for (const m of meshes) {
    const geo = m.geometry;
    const count = geo.getAttribute('position').count;
    const bp = geo.getAttribute('bpos');
    const regs = region.get(m)!;
    const col = new Float32Array(count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const y = bp.getY(i);
      let hex: number;
      if (kind === 'armadura') hex = regs[i] === 'hand' ? 0xd8a526 : 0x4a0a10; // malha por baixo das placas
      else {
        const g = regs[i]!;
        const hy = (y - head.min.y) / Math.max(1e-6, head.max.y - head.min.y);
        const front = bp.getZ(i) - cz > 0;
        const face = front && hy < 0.7 && Math.abs(bp.getX(i) - cx) < (head.max.x - head.min.x) * 0.42;
        hex = pal?.(g, { ny: (y - body.min.y) / (body.max.y - body.min.y), face, back: !front || hy > 0.8 }) ?? 0x888888;
      }
      c.setHex(hex);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // Estrondo (rosto): tira o elmo do modelo; a cabeça é refeita em `dressProps`
    if (kind === 'estrondo' && (m as THREE.SkinnedMesh).isSkinnedMesh) {
      const idx = geo.index ? Array.from(geo.index.array) : Array.from({ length: count }, (_, i) => i);
      const yCut = head.min.y + (head.max.y - head.min.y) * 0.12;
      const out: number[] = [];
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i]!, b = idx[i + 1]!, d = idx[i + 2]!;
        if ((bp.getY(a) + bp.getY(b) + bp.getY(d)) / 3 <= yCut) out.push(a, b, d);
      }
      geo.setIndex(out);
    }
  }
  return { head, torso, body };
}

// ---- texturas procedurais -------------------------------------------------------------------------------------------
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function rnd(seed: number) { let x = seed; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; }

function drawSpider(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#080808'; g.strokeStyle = '#080808'; g.lineCap = 'round';
  g.beginPath(); g.ellipse(w / 2, h * 0.36, w * 0.055, h * 0.1, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(w / 2, h * 0.58, w * 0.075, h * 0.15, 0, 0, Math.PI * 2); g.fill();
  g.lineWidth = w * 0.022;
  for (const sx of [-1, 1]) {
    for (const [y0, cy, ex, ey] of [[0.3, 0.12, 0.42, 0.04], [0.38, 0.28, 0.46, 0.22], [0.5, 0.5, 0.45, 0.62], [0.6, 0.78, 0.36, 0.95]] as const) {
      g.beginPath();
      g.moveTo(w / 2 + sx * w * 0.04, h * y0);
      g.quadraticCurveTo(w / 2 + sx * w * ex * 0.95, h * cy, w / 2 + sx * w * ex * 0.9, h * ey + (ey > 0.5 ? 0 : 0));
      g.stroke();
    }
  }
}
function drawEyes(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.clearRect(0, 0, w, h);
  for (const sx of [-1, 1]) {
    const draw = (scale: number, color: string) => {
      g.fillStyle = color;
      g.beginPath();
      g.save();
      g.translate(w / 2 + sx * w * 0.24, h / 2);
      g.scale(sx * scale, scale);
      g.rotate(0.14);
      g.moveTo(-w * 0.17, h * 0.1);
      g.quadraticCurveTo(-w * 0.06, -h * 0.42, w * 0.19, -h * 0.28);
      g.quadraticCurveTo(w * 0.14, h * 0.32, -w * 0.1, h * 0.34);
      g.quadraticCurveTo(-w * 0.2, h * 0.3, -w * 0.17, h * 0.1);
      g.fill();
      g.restore();
    };
    draw(1.14, '#050505');
    draw(0.92, '#f6f8ff');
  }
}
function drawStar(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#f2f2f2';
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = (i % 2 ? 0.17 : 0.43) * Math.min(w, h);
    const x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a) * r;
    if (i) g.lineTo(x, y); else g.moveTo(x, y);
  }
  g.closePath(); g.fill();
}
function metalMaps(): { col: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const R = rnd(7);
  const col = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#8d96a6'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const y = R() * h, l = 40 + R() * 220, x = R() * w; g.strokeStyle = `rgba(${R() > 0.5 ? '255,255,255' : '40,46,60'},${0.04 + R() * 0.09})`; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (R() - 0.5) * 2); g.stroke(); }
    g.strokeStyle = '#2d3342'; g.lineWidth = 14; g.strokeRect(24, 24, w - 48, h - 48);
    g.strokeStyle = '#c9d0de'; g.lineWidth = 3; g.strokeRect(34, 34, w - 68, h - 68);
    g.fillStyle = '#242a38'; g.font = '700 150px serif'; g.textAlign = 'center'; g.fillText('ᚦᛟᚱ', w / 2, h / 2 + 50);
  });
  const R2 = rnd(11);
  const bump = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const y = R2() * h, l = 40 + R2() * 220, x = R2() * w; g.strokeStyle = `rgba(${R2() > 0.5 ? '255,255,255' : '0,0,0'},${0.05 + R2() * 0.1})`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y); g.stroke(); }
    g.strokeStyle = '#000'; g.lineWidth = 14; g.strokeRect(24, 24, w - 48, h - 48);
    g.fillStyle = '#000'; g.font = '700 150px serif'; g.textAlign = 'center'; g.fillText('ᚦᛟᚱ', w / 2, h / 2 + 50);
  }, false);
  return { col, bump };
}
function leatherTex(): THREE.CanvasTexture {
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#5a3a1e'; g.fillRect(0, 0, w, h);
    for (let i = -h; i < h * 2; i += 18) {
      g.strokeStyle = '#2a190b'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, i); g.lineTo(w, i + w * 0.7); g.stroke();
      g.strokeStyle = '#8a5d33'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, i + 6); g.lineTo(w, i + 6 + w * 0.7); g.stroke();
    }
  });
}

// ---- material do traje: tecido por posição + decalques --------------------------------------------------------------
interface Decal { tex: THREE.Texture; rect: THREE.Vector4; reg: number; side: number }
const decalCache = new Map<HeroKind, Decal[]>();
function decalsFor(kind: HeroKind, info: SkinInfo): Decal[] {
  const hit = decalCache.get(kind);
  if (hit) return hit;
  const out: Decal[] = [];
  const t = info.torso, h = info.head;
  const tcx = (t.min.x + t.max.x) / 2;
  if (kind === 'tecelao') {
    const ty = t.min.y + (t.max.y - t.min.y) * 0.7;
    out.push({ tex: canvasTex(256, 256, drawSpider), rect: new THREE.Vector4(tcx, ty, 0.17, 0.17), reg: regId('torso'), side: 1 });
    out.push({ tex: canvasTex(256, 256, drawSpider), rect: new THREE.Vector4(tcx, ty, 0.16, 0.16), reg: regId('torso'), side: -1 });
    out.push({ tex: canvasTex(512, 256, drawEyes), rect: new THREE.Vector4((h.min.x + h.max.x) / 2, h.min.y + (h.max.y - h.min.y) * 0.58, (h.max.x - h.min.x) * 0.62, (h.max.y - h.min.y) * 0.3), reg: regId('head'), side: 1 });
  } else if (kind === 'bastiao') {
    out.push({ tex: canvasTex(256, 256, drawStar), rect: new THREE.Vector4(tcx, t.min.y + (t.max.y - t.min.y) * 0.72, 0.11, 0.11), reg: regId('torso'), side: 1 });
  }
  decalCache.set(kind, out);
  return out;
}

export function makeSuitMaterial(kind: HeroKind, src: THREE.Material, info: SkinInfo): THREE.MeshPhysicalMaterial {
  void src;
  const robot = kind === 'armadura';
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: robot ? 0.2 : kind === 'estrondo' ? 0.5 : 0.58,
    metalness: robot ? 0.92 : kind === 'estrondo' ? 0.25 : 0.05,
    clearcoat: robot ? 1 : kind === 'tecelao' ? 0.25 : 0,
    clearcoatRoughness: 0.1,
    sheen: robot ? 0 : 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x88aaff),
  });
  m.userData.suit = true;
  const decals = decalsFor(kind, info);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWaist = { value: info.torso.min.y + 0.03 };
    sh.uniforms.uAnkle = { value: info.body.min.y + (info.body.max.y - info.body.min.y) * 0.14 };
    decals.forEach((d, i) => { sh.uniforms[`uDt${i}`] = { value: d.tex }; sh.uniforms[`uDr${i}`] = { value: d.rect }; sh.uniforms[`uDs${i}`] = { value: new THREE.Vector2(d.reg, d.side) }; });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 bpos; attribute float regi; varying vec3 vBP; varying float vReg;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = bpos; vReg = regi;');
    const decalsDecl = decals.map((_, i) => `uniform sampler2D uDt${i}; uniform vec4 uDr${i}; uniform vec2 uDs${i};`).join('\n');
    const decalsUse = decals.map((_, i) => `
      { float on = step(abs(vReg - uDs${i}.x), .5) * step(.3, fn.z * uDs${i}.y);
        vec2 e = (vBP.xy - uDr${i}.xy) / uDr${i}.zw * .5 + .5;
        if (on > 0. && e.x > 0. && e.x < 1. && e.y > 0. && e.y < 1.) { vec4 d = texture2D(uDt${i}, e); diffuseColor.rgb = mix(diffuseColor.rgb, d.rgb, d.a); } }`).join('\n');
    const split = kind !== 'tecelao' ? '' : `
      { float rg = floor(vReg + .5); vec3 red = vec3(.72, .06, .11), blue = vec3(.09, .2, .6);
        bool isRed = rg < 5.5 || vBP.y > uWaist;
        float bootTop = step(7.5, rg) * step(rg, 8.5) * step(vBP.y, uAnkle);
        diffuseColor.rgb = pow((isRed || bootTop > .5) ? red : blue, vec3(2.2)); }`;
    const pattern = robot ? '' : `
      float line = 0.;
      { vec3 nn = abs(fn); vec2 uv2 = nn.z > nn.x && nn.z > nn.y ? vBP.xy : (nn.x > nn.y ? vBP.zy : vBP.xz);
        float f = ${kind === 'tecelao' ? '26.0' : '22.0'}; float a = (uv2.x + uv2.y) * f, b = (uv2.x - uv2.y) * f;
        float l1 = abs(fract(a) - .5), l2 = abs(fract(b) - .5);
        line = smoothstep(${kind === 'tecelao' ? '.40' : '.43'}, .5, max(l1, l2));
        float seam = smoothstep(.47, .5, abs(fract(vBP.y * 5.0) - .5));
        diffuseColor.rgb *= ${kind === 'tecelao' ? 'mix(1.0, .38, line * .9)' : 'mix(1.0, .5, line * .75) * mix(1.0, .55, seam * .8)'}; }`;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vBP; varying float vReg; uniform float uWaist; uniform float uAnkle;\n${decalsDecl}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${split}\n vec3 fn = normalize(cross(dFdx(vBP), dFdy(vBP)));\n${pattern}\n${decalsUse}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${robot ? '' : 'normal = normalize(normal - vec3(dFdx(line), dFdy(line), 0.) * 0.22);'}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${robot ? '' : 'roughnessFactor = clamp(roughnessFactor * (0.8 + 0.4 * line), .2, 1.0);'}`);
  };
  m.customProgramCacheKey = () => `suit-${kind}`;
  return m;
}

// ---- peças presas aos ossos ----------------------------------------------------------------------------------------
const mat = (color: number, o: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, metalness: 0.6, clearcoat: 0.6, ...o });
const glowMat = (color: number, op = 1) => new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: op < 1, opacity: op, depthWrite: false, blending: op < 1 ? THREE.AdditiveBlending : THREE.NormalBlending });
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function dressProps(kind: HeroKind, model: THREE.Object3D, c: PropCtx): Props {
  const holder = model.parent!.parent!;
  model.updateMatrixWorld(true);
  holder.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(holder.matrixWorld).invert();
  // caixas por região, na pose de repouso, no espaço do personagem
  const boxes: Record<string, THREE.Box3> = {};
  const lows: Record<string, THREE.Vector3> = {};
  const meshes: THREE.Mesh[] = [];
  model.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry.getAttribute('regi')) meshes.push(m); });
  const v = new THREE.Vector3();
  const cx = 0;
  for (const m of meshes) {
    const sk = m as THREE.SkinnedMesh;
    if (sk.isSkinnedMesh) sk.skeleton.update();
    const ri = m.geometry.getAttribute('regi');
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < ri.count; i++) {
      const r = REG[ri.getX(i)]!;
      if (sk.isSkinnedMesh) sk.getVertexPosition(i, v); else v.fromBufferAttribute(pos, i);
      v.applyMatrix4(m.matrixWorld).applyMatrix4(inv);
      const key = (r === 'hand' || r === 'forearm' || r === 'arm' || r === 'boot' || r === 'thigh' || r === 'shin') ? r + (v.x > cx ? '-' : '+') : r;
      (boxes[r] ??= new THREE.Box3()).expandByPoint(v);
      if (key !== r) (boxes[key] ??= new THREE.Box3()).expandByPoint(v);
      if (r === 'shin') { const k = 'shin' + (v.x > cx ? '-' : '+'); if (!lows[k] || v.y < lows[k]!.y) lows[k] = v.clone(); }
    }
  }
  // chaves: 'X+' é o lado de x < 0 (direita do herói); 'X-' é o lado de x > 0 (esquerda do herói)
  const hh = (b: THREE.Box3) => ({ min: b.min, max: b.max, cx: (b.min.x + b.max.x) / 2, cy: (b.min.y + b.max.y) / 2, cz: (b.min.z + b.max.z) / 2, w: b.max.x - b.min.x, h: b.max.y - b.min.y, d: b.max.z - b.min.z });
  const tor = hh(boxes.torso ?? new THREE.Box3());
  const hd = hh(boxes.head ?? new THREE.Box3());
  const pel = hh(boxes.pelvis ?? boxes.torso ?? new THREE.Box3());
  const owned = c.owned;
  const track = <T extends Disposable>(x: T): T => { owned.push(x); return x; };
  const root = new THREE.Group();
  holder.add(root);
  const parts: THREE.Mesh[] = [];
  const put = (obj: THREE.Object3D, bone: THREE.Object3D) => { root.add(obj); bone.attach(obj); obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; parts.push(m); } }); };
  const G = (g: THREE.BufferGeometry) => track(g);
  const M = <T extends THREE.Material>(x: T) => track(x);
  const star = (R: number, color: number, depth: number, o: THREE.MeshPhysicalMaterialParameters = {}) => {
    const sh = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5; const rad = i % 2 ? R * 0.4 : R; if (i) sh.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); else sh.moveTo(Math.cos(a) * rad, Math.sin(a) * rad); }
    sh.closePath();
    return new THREE.Mesh(G(new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false })), M(mat(color, { metalness: 0.2, roughness: 0.4, ...o })));
  };
  const cyl = (rt: number, rb: number, h: number, color: number, o: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.Mesh(G(new THREE.CylinderGeometry(rt, rb, h, 20)), M(mat(color, o)));
  const ell = (x: number, y: number, z: number, rx: number, rz: number, h: number, color: number, o: THREE.MeshPhysicalMaterialParameters = {}) => {
    const m = new THREE.Mesh(G(new THREE.CylinderGeometry(1, 1, h, 40, 1, true)), M(mat(color, { side: THREE.DoubleSide, ...o })));
    m.scale.set(rx, 1, rz); m.position.set(x, y, z); return m;
  };
  const along = (a: THREE.Vector3, b: THREE.Vector3, rad: number, material: THREE.Material) => {
    const d = b.clone().sub(a); const L = d.length();
    const m = new THREE.Mesh(G(new THREE.CylinderGeometry(rad, rad, L, 12)), material);
    m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); return m;
  };
  const leather = leatherTex(); owned.push(leather);
  const leatherMat = (r = 1) => { void r; return M(mat(0x5a3417, { metalness: 0.05, roughness: 0.5, clearcoat: 0.25 })); };
  const side = (r: string, s: 'L' | 'R') => boxes[r + (s === 'L' ? '-' : '+')];

  const glows: THREE.MeshBasicMaterial[] = [];
  const jetNodes: THREE.Group[] = [];
  let shield: THREE.Group | null = null;
  let hammer: THREE.Group | null = null;
  const shieldState = { rot: V(), vel: V(), init: false };

  if (kind === 'armadura') {
    // armadura segmentada montada sobre o corpo humanoide: placas presas aos ossos, acabamento metálico de carro
    const RED = 0xb3121f, GOLD = 0xd8a526;
    const plate = (color: number, o: THREE.MeshPhysicalMaterialParameters = {}) => M(mat(color, { metalness: 0.92, roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.08, ...o }));
    const blk = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, bone: THREE.Object3D, rx = 0) => {
      const m = new THREE.Mesh(G(new THREE.BoxGeometry(w, h, d)), plate(color)); m.position.set(x, y, z); m.rotation.x = rx; put(m, bone); return m;
    };
    const ball = (r: number, x: number, y: number, z: number, color: number, bone: THREE.Object3D, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(G(new THREE.SphereGeometry(r, 20, 14)), plate(color)); m.scale.set(sx, sy, sz); m.position.set(x, y, z); put(m, bone); return m;
    };
    // capacete + viseira dourada com olhos acesos
    const sh = Math.min(hd.h, 0.3); // o osso da cabeça inclui o pescoço: o crânio são os ~0,23 m de cima
    const skullY = hd.max.y - 0.15, skullZ = hd.cz, sw = Math.max(hd.w, 0.17), sd = Math.max(hd.d, 0.2);
    ball(1, hd.cx, skullY, skullZ, RED, c.head, sw * 0.68, 0.135, sd * 0.62);
    blk(sw * 0.74, 0.115, 0.03, hd.cx, skullY - 0.015, skullZ + sd * 0.55, GOLD, c.head, -0.08);
    blk(sw * 0.34, 0.07, 0.035, hd.cx, skullY - 0.105, skullZ + sd * 0.5, GOLD, c.head, 0.3);
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(G(new THREE.PlaneGeometry(sw * 0.27, 0.022)), M(glowMat(0xbfffff))); e.position.set(hd.cx + sx * sw * 0.2, skullY + 0.005, skullZ + sd * 0.55 + 0.018); e.rotation.z = -sx * 0.2; put(e, c.head);
    }
    void sh;
    // peitoral angulado + reator + placas do abdômen
    blk(tor.w * 1.0, tor.h * 0.34, tor.d * 1.1, tor.cx, tor.cy + tor.h * 0.24, tor.cz + 0.012, RED, c.chest, -0.06);
    for (let k = 0; k < 3; k++) blk(tor.w * (0.62 - k * 0.07), tor.h * 0.09, tor.d * 1.02, tor.cx, tor.cy - tor.h * 0.02 - k * tor.h * 0.11, tor.cz + 0.01, k % 2 ? RED : GOLD, c.chest);
    const rz = tor.cz + tor.d * 0.55 + 0.04;
    const rc = new THREE.Mesh(G(new THREE.CircleGeometry(0.052, 32)), M(glowMat(0xc8f6ff))); glows.push(rc.material as THREE.MeshBasicMaterial);
    rc.position.set(tor.cx, tor.cy + tor.h * 0.24, rz); put(rc, c.chest);
    const halo = new THREE.Mesh(G(new THREE.RingGeometry(0.056, 0.082, 32)), plate(GOLD, { metalness: 1 })); halo.position.set(tor.cx, tor.cy + tor.h * 0.24, rz - 0.002); put(halo, c.chest);
    put(ell(pel.cx, pel.max.y - 0.02, pel.cz, pel.w / 2 + 0.018, pel.d / 2 + 0.02, 0.07, GOLD, { metalness: 0.92, roughness: 0.22 }), c.hips);
    const flame = (p: THREE.Vector3, R: number, L: number, bone: THREE.Object3D) => {
      const g = new THREE.Group();
      const core = new THREE.Mesh(G(new THREE.ConeGeometry(R, L, 20, 1, true)), M(glowMat(0xcdefff, 0.85))); core.rotation.x = Math.PI; core.position.y = -L / 2; g.add(core);
      const outer = new THREE.Mesh(G(new THREE.ConeGeometry(R * 1.9, L * 1.6, 20, 1, true)), M(glowMat(0x2f9bff, 0.35))); outer.rotation.x = Math.PI; outer.position.y = -L * 0.8; g.add(outer);
      const ring = new THREE.Mesh(G(new THREE.CircleGeometry(R * 1.2, 24)), M(glowMat(0x7fd8ff))); ring.rotation.x = Math.PI / 2; g.add(ring);
      g.position.copy(p); g.userData.base = g.scale.clone(); put(g, bone); jetNodes.push(g);
    };
    for (const s of ['L', 'R'] as const) {
      const ab = side('arm', s), fb = side('forearm', s), hb = side('hand', s), th = side('thigh', s), sn = side('shin', s), bt = side('boot', s);
      if (ab) {
        const q = hh(ab);
        ball(Math.max(0.075, q.w * 0.62), q.cx, ab.max.y - 0.025, q.cz, RED, c.upperArm[s], 1, 0.85, 1);
        put(ell(q.cx, q.cy - 0.02, q.cz, q.w / 2 + 0.014, q.d / 2 + 0.014, q.h * 0.62, RED, { metalness: 0.92, roughness: 0.22 }), c.upperArm[s]);
      }
      if (fb) { const q = hh(fb); put(ell(q.cx, q.cy, q.cz, q.w / 2 + 0.02, q.d / 2 + 0.02, q.h * 0.8, GOLD, { metalness: 0.92, roughness: 0.22 }), c.lowerArm[s]); }
      if (hb) {
        const q = hh(hb);
        blk(q.w * 1.1, q.h * 0.9, q.d * 1.15, q.cx, q.cy, q.cz, GOLD, c.hand[s]);
        flame(V(q.cx, hb.min.y + 0.01, q.cz), 0.045, 0.3, c.hand[s]);
      }
      if (th) { const q = hh(th); put(ell(q.cx, q.cy + 0.02, q.cz, q.w / 2 + 0.016, q.d / 2 + 0.016, q.h * 0.7, RED, { metalness: 0.92, roughness: 0.22 }), c.upperLeg[s]); }
      if (th && sn) { const q = hh(th); ball(0.058, q.cx, th.min.y + 0.01, q.cz + q.d * 0.3, GOLD, c.lowerLeg[s], 1, 1, 0.8); }
      if (sn) { const q = hh(sn); put(ell(q.cx, q.cy, q.cz, q.w / 2 + 0.02, q.d / 2 + 0.02, q.h * 0.8, GOLD, { metalness: 0.92, roughness: 0.22 }), c.lowerLeg[s]); }
      if (bt) {
        const q = hh(bt);
        blk(q.w * 1.12, q.h * 0.8, q.d * 0.72, q.cx, bt.min.y + q.h * 0.42, q.cz - q.d * 0.08, RED, c.lowerLeg[s]);
        blk(q.w * 1.0, q.h * 0.4, q.d * 0.28, q.cx, bt.min.y + q.h * 0.26, q.cz + q.d * 0.34, RED, c.lowerLeg[s], 0.55); // ponta chanfrada
        const lw = lows['shin' + (s === 'L' ? '-' : '+')];
        flame(V(q.cx, bt.min.y + 0.005, lw ? lw.z : q.cz), 0.06, 0.45, c.lowerLeg[s]);
      }
    }
  }

  if (kind === 'tecelao') {
    const bt = hh(boxes.torso ?? new THREE.Box3());
    put(ell(bt.cx, bt.min.y + 0.035, bt.cz, bt.w / 2 + 0.012, bt.d / 2 + 0.012, 0.06, 0x0e2370, { metalness: 0.1, roughness: 0.5 }), c.hips);
    const buckle = new THREE.Mesh(G(new THREE.BoxGeometry(0.05, 0.04, 0.01)), M(mat(0xd6dbe6))); buckle.position.set(bt.cx, bt.min.y + 0.035, bt.cz + bt.d / 2 + 0.016); put(buckle, c.hips);
    for (const s of ['L', 'R'] as const) {
      const hb = side('hand', s); if (!hb) continue;
      const f = hh(hb); const sgn = s === 'L' ? 1 : -1;
      const w = new THREE.Group();
      const body = cyl(0.026, 0.029, 0.08, 0xc7cfdc, { metalness: 0.9, roughness: 0.25 }); body.rotation.z = Math.PI / 2; w.add(body);
      const nozzle = cyl(0.008, 0.013, 0.04, 0x2a303b); nozzle.rotation.x = Math.PI / 2; nozzle.position.z = 0.048; w.add(nozzle);
      const btn = new THREE.Mesh(G(new THREE.SphereGeometry(0.008, 8, 6)), M(glowMat(0xff3030))); btn.position.y = 0.024; w.add(btn);
      const strap = cyl(0.029, 0.029, 0.025, 0x111111, { metalness: 0 }); strap.rotation.z = Math.PI / 2; strap.position.x = -sgn * 0.045; w.add(strap);
      w.position.set(f.cx - sgn * Math.max(0.05, f.w * 0.3), f.cy, f.cz);
      put(w, c.lowerArm[s]);
    }
    for (const s of ['L', 'R'] as const) { const b = side('boot', s); if (!b) continue; const q = hh(b); put(ell(q.cx, b.max.y - 0.04, q.cz, q.w / 2 + 0.012, q.d / 2 + 0.012, 0.06, 0x0e2370, { metalness: 0.1, roughness: 0.5 }), c.lowerLeg[s]); }
  }

  if (kind === 'bastiao') {
    put(ell(tor.cx, tor.min.y + 0.09, tor.cz, tor.w / 2 + 0.02, tor.d / 2 + 0.02, 0.07, 0x5a3417, { metalness: 0.05, roughness: 0.5 }), c.hips);
    const bk = new THREE.Mesh(G(new THREE.BoxGeometry(0.06, 0.05, 0.012)), M(mat(0xd0d4de, { metalness: 0.95, roughness: 0.25 }))); bk.position.set(tor.cx, tor.min.y + 0.09, tor.cz + tor.d / 2 + 0.028); put(bk, c.hips);
    for (const sx of [-1, 1]) {
      const pch = new THREE.Mesh(G(new THREE.BoxGeometry(0.07, 0.075, 0.045)), leatherMat(0.4)); pch.position.set(pel.cx + sx * (pel.w / 2 * 0.92), pel.min.y + pel.h * 0.55, pel.cz + pel.d * 0.2); put(pch, c.hips);
      const lid = new THREE.Mesh(G(new THREE.BoxGeometry(0.075, 0.03, 0.05)), M(mat(0x3b2210, { metalness: 0.05 }))); lid.position.set(pch.position.x, pch.position.y + 0.04, pch.position.z); put(lid, c.hips);
    }
    for (const sx of [-1, 1]) {
      const a = V(tor.cx + sx * tor.w * 0.28, tor.cy + tor.h * 0.46, tor.cz + tor.d / 2 + 0.006), b = V(tor.cx - sx * tor.w * 0.12, tor.min.y + 0.1, tor.cz + tor.d / 2 + 0.02);
      put(along(a, b, 0.014, M(mat(0x5a3417, { metalness: 0.05, roughness: 0.5 }))), c.chest);
    }
    for (const s of ['L', 'R'] as const) {
      const ab = side('arm', s); if (ab) { const q = hh(ab); const band = new THREE.Mesh(G(new THREE.SphereGeometry(Math.max(0.045, q.w * 0.26), 14, 10)), M(mat(0xf0f0f0, { metalness: 0.05, roughness: 0.6 }))); band.scale.set(1, 0.35, 1); band.position.set(q.cx, ab.max.y - 0.01, q.cz); put(band, c.upperArm[s]); }
      const hb = side('hand', s), fb = side('forearm', s);
      if (hb && fb) {
        const hc = hh(hb), fc = hh(fb); const a = V(fc.cx, fc.cy, fc.cz), b = V(hc.cx, hc.cy, hc.cz); const mid = a.clone().lerp(b, 0.35);
        put(along(mid.clone().lerp(a, 0.6), mid.clone().lerp(b, 0.5), 0.052, leatherMat(1)), c.lowerArm[s]);
        put(along(a.clone(), a.clone().lerp(b, 0.1), 0.065, M(mat(0x3b2210, { metalness: 0.05 }))), c.lowerArm[s]);
      }
      const sb = side('shin', s);
      if (sb) {
        const q = hh(sb); const rr = Math.max(q.w, q.d) / 2 + 0.012; const y0 = sb.min.y;
        put(ell(q.cx, y0 + 0.1, q.cz, rr, rr, 0.2, 0x4a2a14, { metalness: 0.05, roughness: 0.55 }), c.lowerLeg[s]);
        put(ell(q.cx, y0 + 0.2, q.cz, rr + 0.004, rr + 0.004, 0.02, 0xcfd3dc, { metalness: 0.9 }), c.lowerLeg[s]);
      }
      const th = side('thigh', s), sh = side('shin', s);
      if (th && sh) { const q = hh(th); const pad = new THREE.Mesh(G(new THREE.SphereGeometry(0.05, 16, 10)), M(mat(0x0f2468, { metalness: 0.15, roughness: 0.45 }))); pad.scale.set(1, 1.1, 0.5); pad.position.set(q.cx, (th.min.y + sh.max.y) / 2, q.cz + q.d / 2 + 0.01); put(pad, c.lowerLeg[s]); }
    }
    const A = new THREE.Mesh(G(new THREE.BoxGeometry(0.05, 0.04, 0.008)), M(mat(0xf6f6f6, { metalness: 0.2 }))); A.position.set(hd.cx, hd.cy + hd.h * 0.28, hd.cz + hd.d / 2 + 0.004); put(A, c.head);
    for (const sx of [-1, 1]) { const w = new THREE.Mesh(G(new THREE.BoxGeometry(0.012, 0.045, 0.09)), M(mat(0xf6f6f6, { metalness: 0.3 }))); w.position.set(hd.cx + sx * (hd.w / 2 + 0.004), hd.cy + hd.h * 0.1, hd.cz); w.rotation.z = sx * 0.35; put(w, c.head); }
    // escudo: segue o antebraço esquerdo (posição e direção calculadas a cada quadro, com mola), sempre rente ao braço
    shield = new THREE.Group();
    const R = 0.32;
    ([[R, 0xb3121f, 0], [R * 0.8, 0xf2f2f2, 0.006], [R * 0.6, 0xb3121f, 0.012], [R * 0.42, 0x15307f, 0.018]] as const).forEach(([rr, cc, z]) => {
      const d = new THREE.Mesh(G(new THREE.CylinderGeometry(rr, rr, 0.028, 48)), M(mat(cc, { metalness: 0.9, roughness: 0.22 }))); d.rotation.x = Math.PI / 2; d.position.z = z; shield!.add(d);
    });
    const rim = new THREE.Mesh(G(new THREE.TorusGeometry(R, 0.014, 8, 64)), M(mat(0xc9ced9, { metalness: 1, roughness: 0.15 }))); shield.add(rim);
    const stt = star(R * 0.34, 0xf4f4f4, 0.012, { metalness: 0.6 }); stt.position.z = 0.03; shield.add(stt);
    // alça de braço e punho, por dentro do escudo
    const strap = new THREE.Mesh(G(new THREE.TorusGeometry(0.055, 0.012, 6, 16)), M(mat(0x3b2210, { metalness: 0.05 }))); strap.position.z = -0.035; shield.add(strap);
    root.add(shield);
    parts.push(...(shield.children as THREE.Mesh[]));
    shield.traverse((o) => { o.frustumCulled = false; (o as THREE.Mesh).castShadow = true; });
  }

  if (kind === 'estrondo') {
    // rosto no lugar do elmo
    const R3 = { x: hd.w * 0.36, y: hd.h * 0.4, z: hd.d * 0.4 };
    const cy = hd.cy, cz = hd.cz;
    const skin = M(new THREE.MeshPhysicalMaterial({ color: 0xe0ac86, roughness: 0.55, metalness: 0, sheen: 0.4, sheenColor: new THREE.Color(0xffc8a8) }));
    const sph = (rx: number, ry: number, rz: number, x: number, y: number, z: number, material: THREE.Material, detail = 24) => { const m = new THREE.Mesh(G(new THREE.SphereGeometry(1, detail, Math.round(detail * 0.75))), material); m.scale.set(rx, ry, rz); m.position.set(x, y, z); put(m, c.head); return m; };
    sph(R3.x, R3.y, R3.z, hd.cx, cy, cz, skin, 32);
    sph(R3.x * 0.85, R3.y * 0.55, R3.z * 0.9, hd.cx, cy - R3.y * 0.55, cz + R3.z * 0.08, skin);
    for (const sx of [-1, 1]) sph(0.01, 0.026, 0.02, hd.cx + sx * R3.x, cy, cz, skin, 10);
    const fz = cz + R3.z * 0.92;
    const eyeW = M(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.2 })), iris = M(new THREE.MeshBasicMaterial({ color: 0x3f8fe6 })), pup = M(new THREE.MeshBasicMaterial({ color: 0x050505 }));
    const hairM = M(new THREE.MeshPhysicalMaterial({ color: 0xe6bd4c, roughness: 0.75, metalness: 0, sheen: 1, sheenColor: new THREE.Color(0xfff0a0) }));
    for (const sx of [-1, 1]) {
      const ex = hd.cx + sx * R3.x * 0.45, ey = cy + R3.y * 0.1;
      sph(0.017, 0.0136, 0.0085, ex, ey, fz, eyeW, 12);
      sph(0.0105, 0.0105, 0.005, ex, ey, fz + 0.008, iris, 10);
      sph(0.005, 0.005, 0.005, ex, ey, fz + 0.012, pup, 8);
      const br = new THREE.Mesh(G(new THREE.BoxGeometry(0.048, 0.01, 0.012)), M(mat(0xc9962e, { metalness: 0, roughness: 0.8 }))); br.position.set(ex, ey + 0.03, fz + 0.004); br.rotation.z = -sx * 0.14; put(br, c.head);
    }
    const nose = new THREE.Mesh(G(new THREE.BoxGeometry(0.02, 0.05, 0.03)), skin); nose.position.set(hd.cx, cy - R3.y * 0.08, fz + 0.012); nose.rotation.x = -0.15; put(nose, c.head);
    const mouth = new THREE.Mesh(G(new THREE.BoxGeometry(0.045, 0.008, 0.012)), M(mat(0xa85a4a, { metalness: 0, roughness: 0.6 }))); mouth.position.set(hd.cx, cy - R3.y * 0.42, fz + 0.003); put(mouth, c.head);
    sph(R3.x * 0.62, R3.y * 0.3, R3.z * 0.4, hd.cx, cy - R3.y * 0.68, cz + R3.z * 0.62, hairM, 20);
    const mus = new THREE.Mesh(G(new THREE.BoxGeometry(0.06, 0.012, 0.015)), hairM); mus.position.set(hd.cx, cy - R3.y * 0.32, fz + 0.003); put(mus, c.head);
    const hair = new THREE.Mesh(G(new THREE.SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.5)), hairM); hair.scale.set(R3.x * 1.06, R3.y * 1.1, R3.z * 1.1); hair.position.set(hd.cx, cy + R3.y * 0.2, cz - R3.z * 0.18); put(hair, c.head);
    const mane = new THREE.Mesh(G(new THREE.CylinderGeometry(R3.x * 1.0, R3.x * 0.75, R3.y * 1.5, 18, 1, true)), M(new THREE.MeshPhysicalMaterial({ color: 0xe6bd4c, roughness: 0.75, sheen: 1, sheenColor: new THREE.Color(0xfff0a0), side: THREE.DoubleSide }))); mane.position.set(hd.cx, cy - R3.y * 0.5, cz - R3.z * 0.6); put(mane, c.head);
    // peitoral
    for (const [dx, dy] of [[-0.11, 0.1], [0.11, 0.1], [0, -0.03]] as const) {
      const d = cyl(0.055, 0.055, 0.02, 0xcfd6e6, { metalness: 0.95, roughness: 0.2 }); d.rotation.x = Math.PI / 2; d.position.set(tor.cx + dx, tor.cy + tor.h * 0.1 + dy, tor.cz + tor.d / 2 + 0.012); put(d, c.chest);
      const rv = new THREE.Mesh(G(new THREE.CylinderGeometry(0.02, 0.02, 0.024, 12)), M(new THREE.MeshPhysicalMaterial({ color: 0x88c8ff, emissive: 0x2aa0ff, emissiveIntensity: 1.5 }))); rv.rotation.x = Math.PI / 2; rv.position.copy(d.position); rv.position.z += 0.004; put(rv, c.chest);
    }
    const chain = new THREE.Mesh(G(new THREE.TorusGeometry(tor.w * 0.42, 0.008, 6, 24, Math.PI)), M(mat(0xcfd6e6, { metalness: 1, roughness: 0.2 }))); chain.position.set(tor.cx, tor.cy + tor.h * 0.42, tor.cz + tor.d / 2 + 0.01); chain.rotation.z = Math.PI; put(chain, c.chest);
    // Mjolnir
    const hb = side('hand', 'R');
    const hq = hb ? hh(hb) : null;
    hammer = new THREE.Group();
    const mm = metalMaps(); owned.push(mm.col, mm.bump);
    const metal = M(new THREE.MeshPhysicalMaterial({ map: mm.col, metalness: 0.55, roughness: 0.38, clearcoat: 0.3, color: 0xd5dbe8 }));
    const lt = leatherTex(); lt.repeat.set(1, 3); owned.push(lt);
    const handle = new THREE.Mesh(G(new THREE.CylinderGeometry(0.024, 0.024, 0.62, 16)), M(new THREE.MeshPhysicalMaterial({ map: lt, roughness: 0.6, metalness: 0.05 }))); handle.position.y = 0.05; hammer.add(handle);
    const hm = new THREE.Mesh(G(new THREE.BoxGeometry(0.42, 0.2, 0.2)), metal); hm.position.y = 0.43; hammer.add(hm);
    for (const sx of [-1, 1]) { const cap = new THREE.Mesh(G(new THREE.BoxGeometry(0.03, 0.22, 0.22)), M(mat(0xaab3c6, { metalness: 0.5, roughness: 0.35 }))); cap.position.set(sx * 0.225, 0.43, 0); hammer.add(cap); }
    const pommel = new THREE.Mesh(G(new THREE.SphereGeometry(0.03, 12, 8)), M(mat(0x39404f, { metalness: 0.95 }))); pommel.position.y = -0.27; hammer.add(pommel);
    const loop = new THREE.Mesh(G(new THREE.TorusGeometry(0.03, 0.006, 6, 16)), M(new THREE.MeshStandardMaterial({ color: 0x4a2a14 }))); loop.position.y = -0.31; hammer.add(loop);
    // o martelo pende ao longo da mão: cabo para baixo, cabeça embaixo (peso no chão) ou para cima na mão
    hammer.position.set(hq ? hq.cx : 0.7, hq ? hq.cy - 0.02 : 1.2, hq ? hq.cz : 0);
    hammer.rotation.set(0, Math.PI / 2, 0); // cabeça de lado, para a face de runas ficar visível
    put(hammer, c.hand.R);
  }

  return {
    update(dt, t, i, s) {
      if (shield) {
        // O escudo é segurado no antebraço esquerdo: o centro fica rente ao braço, com a face para fora (braço solto) ou
        // para a frente (guarda). A direção da face tem uma mola: balança com a corrida e com a troca de pose.
        const sh = shield, st = shieldState;
        const elbow = root.worldToLocal(c.lowerArm.L.getWorldPosition(new THREE.Vector3()));
        const hand = root.worldToLocal(c.hand.L.getWorldPosition(new THREE.Vector3()));
        const fore = hand.clone().sub(elbow);
        const L = Math.max(0.05, fore.length());
        const d = fore.clone().divideScalar(L);
        const guard = s.act === HA_ACT.castDef ? 1 : 0;
        const want = V(1 - guard * 0.9, 0, 0.55 + guard * 0.8);
        want.x += Math.min(0.5, i.speed * 0.04);
        want.y = -Math.sin(t * 9) * 0.03 * Math.min(1, i.speed) + (guard ? 0.15 : 0);
        want.normalize();
        // mola de segunda ordem na direção da face
        if (!st.init) { st.rot.copy(want); st.vel.set(0, 0, 0); st.init = true; }
        const k = 160, damp2 = 14;
        st.vel.addScaledVector(want.clone().sub(st.rot), k * dt).multiplyScalar(Math.max(0, 1 - damp2 * dt));
        st.rot.addScaledVector(st.vel, dt).normalize();
        const face = st.rot.clone().addScaledVector(d, -st.rot.dot(d)).normalize(); // perpendicular ao antebraço
        const up = d.clone().multiplyScalar(-1).add(V(0, 1, 0)).normalize();
        const upO = up.addScaledVector(face, -up.dot(face)).normalize();
        const right = new THREE.Vector3().crossVectors(upO, face);
        sh.matrix.makeBasis(right, upO, face);
        sh.quaternion.setFromRotationMatrix(sh.matrix);
        // o escudo fica à frente do braço (a face aponta para fora; as costas ficam coladas no antebraço)
        sh.position.copy(elbow).addScaledVector(d, L * 0.8).addScaledVector(face, 0.075);
        sh.visible = !s.dead && !s.hide;
      }
      if (hammer) hammer.visible = !s.dead && !s.hide;
    },
    jets(k, ground) {
      for (const g of jetNodes) { const b = g.userData.base as THREE.Vector3; g.scale.set(b.x * k * ground, b.y * k * ground * 1.2, b.z * k * ground); }
    },
    glow(k) { for (const g of glows) g.color.setScalar(0.7 + k * 0.4); },
    dispose() { root.removeFromParent(); parts.length = 0; },
  };
}
