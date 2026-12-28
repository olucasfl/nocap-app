import * as THREE from 'three';

/** Um pedaço de pano preso a um osso: a linha de cima segue o osso e o resto cai e balança (spec 093, identidade dos heróis). */
export interface ClothSpec {
  bone: string;
  /** Pontos de prender, no espaço do osso (esquerda para a direita). */
  anchors: THREE.Vector3[];
  rows: number;
  /** Comprimento (m) da linha de cima até a barra, com o herói em escala 1. */
  length: number;
  color: number;
  /** Brilho (fitas de seda) ou 0 para pano comum. */
  emissive?: number;
  /** 0 a 1: quanto o pano resiste a dobrar (capa curta rígida = alto). */
  stiff?: number;
}

const GRAVITY = -9;

/**
 * Pano por integração de Verlet: partículas no espaço do mundo, ligadas por molas rígidas (distância fixa). A linha de
 * cima é presa ao osso a cada quadro; o resto só cai, arrasta no ar e é empurrado para fora do corpo (uma cápsula
 * em volta do herói), então corrida, pulo e giro fazem a capa voar sem animação feita à mão.
 */
export class HeroCloth {
  readonly mesh: THREE.Mesh;
  private readonly cols: number;
  private readonly rows: number;
  private readonly pos: THREE.Vector3[];
  private readonly prev: THREE.Vector3[];
  private readonly segV: number;
  private readonly segH: number[];
  private readonly attr: THREE.BufferAttribute;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly spec: ClothSpec, private readonly bone: THREE.Object3D, private readonly root: THREE.Object3D, private readonly scale: number) {
    this.cols = spec.anchors.length;
    this.rows = spec.rows;
    root.updateMatrixWorld(true);
    const top = spec.anchors.map((a) => bone.localToWorld(a.clone()));
    this.segV = (spec.length * scale) / (this.rows - 1);
    this.segH = top.slice(1).map((p, i) => p.distanceTo(top[i]!));
    this.pos = [];
    this.prev = [];
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const p = top[c]!.clone();
        p.y -= r * this.segV;
        this.pos.push(p);
        this.prev.push(p.clone());
      }
    }
    this.geo = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(new Float32Array(this.pos.length * 3), 3);
    this.geo.setAttribute('position', this.attr);
    const colors = new Float32Array(this.pos.length * 3);
    const base = new THREE.Color(spec.color);
    for (let r = 0; r < this.rows; r++) {
      const k = 1 - 0.45 * (r / (this.rows - 1)); // barra mais escura
      for (let c = 0; c < this.cols; c++) {
        const i = (r * this.cols + c) * 3;
        colors[i] = base.r * k; colors[i + 1] = base.g * k; colors[i + 2] = base.b * k;
      }
    }
    this.geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const idx: number[] = [];
    for (let r = 0; r < this.rows - 1; r++) {
      for (let c = 0; c < this.cols - 1; c++) {
        const a = r * this.cols + c, b = a + 1, d = a + this.cols, e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    }
    this.geo.setIndex(idx);
    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true, side: THREE.DoubleSide, roughness: 0.8, metalness: 0.05,
      emissive: spec.emissive ?? 0, emissiveIntensity: spec.emissive ? 1.4 : 0,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    root.add(this.mesh);
    this.write();
  }

  update(dtRaw: number): void {
    const dt = Math.min(dtRaw, 1 / 30);
    if (dt <= 0) return;
    this.root.updateMatrixWorld(true);
    const { cols, rows, pos, prev } = this;
    // linha de cima: segue o osso
    const tops: THREE.Vector3[] = [];
    for (let c = 0; c < cols; c++) tops.push(this.bone.localToWorld(this.spec.anchors[c]!.clone()));
    // primeiro quadro, nascer de novo ou teleporte: o pano recomeça pendurado (senão fica esticado até onde estava)
    if (tops[0]!.distanceTo(pos[0]!) > 1.5) {
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const p = pos[r * cols + c]!.copy(tops[c]!);
        p.y -= r * this.segV;
        prev[r * cols + c]!.copy(p);
      }
    }
    for (let c = 0; c < cols; c++) { prev[c]!.copy(tops[c]!); pos[c]!.copy(tops[c]!); }
    const drag = 0.965;
    for (let i = cols; i < pos.length; i++) {
      const p = pos[i]!, q = prev[i]!;
      const vx = (p.x - q.x) * drag, vy = (p.y - q.y) * drag, vz = (p.z - q.z) * drag;
      q.copy(p);
      p.x += vx; p.y += vy + GRAVITY * dt * dt; p.z += vz;
    }
    const iters = 3 + Math.round((this.spec.stiff ?? 0) * 3);
    const foot = this.root.getWorldPosition(this.tmp).clone();
    for (let it = 0; it < iters; it++) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          if (r < rows - 1) this.link(i, i + cols, this.segV, r === 0);
          if (c < cols - 1) this.link(i, i + 1, this.segH[c]!, r === 0);
        }
      }
      // fora do corpo: cápsula vertical em volta do eixo do herói
      for (let i = cols; i < pos.length; i++) {
        const p = pos[i]!;
        if (p.y < foot.y + 0.1 || p.y > foot.y + 1.75) continue;
        const dx = p.x - foot.x, dz = p.z - foot.z;
        const d = Math.hypot(dx, dz);
        const R = 0.21 * this.scale;
        if (d < R && d > 1e-4) { p.x = foot.x + (dx / d) * R; p.z = foot.z + (dz / d) * R; }
      }
      // chão
      for (let i = cols; i < pos.length; i++) if (pos[i]!.y < foot.y + 0.03) pos[i]!.y = foot.y + 0.03;
    }
    this.write();
  }

  /** Mola de distância fixa entre duas partículas; a linha de cima não se mexe. */
  private link(a: number, b: number, rest: number, topRow: boolean): void {
    const A = this.pos[a]!, B = this.pos[b]!;
    const dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z;
    const d = Math.hypot(dx, dy, dz) || 1e-6;
    const diff = (d - rest) / d;
    const pinA = a < this.cols, pinB = b < this.cols;
    if (pinA && pinB) return;
    const wA = pinA ? 0 : pinB ? 1 : 0.5, wB = pinB ? 0 : pinA ? 1 : 0.5;
    if (topRow && !pinA && !pinB) { /* horizontal na linha de cima não acontece (as duas são presas) */ }
    A.x += dx * diff * wA; A.y += dy * diff * wA; A.z += dz * diff * wA;
    B.x -= dx * diff * wB; B.y -= dy * diff * wB; B.z -= dz * diff * wB;
  }

  private write(): void {
    const arr = this.attr.array as Float32Array;
    for (let i = 0; i < this.pos.length; i++) {
      const v = this.root.worldToLocal(this.tmp.copy(this.pos[i]!));
      arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z;
    }
    this.attr.needsUpdate = true;
    this.geo.computeVertexNormals();
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.root.remove(this.mesh);
  }
}
