import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  HA_ACT, HA_ARENA_BOXES, HA_FX, HA_PROP_SPAWNS, haKit,
  type HaAct, type HaCameraPose, type HaPlayerState, type HaPropState,
} from '@nocap/games/heroarena';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { HeroRig, type HeroAvatar, type RigIn } from './HeroRig';
import { HeroModel, loadHeroModel, type HeroAsset } from './HeroModel';
import { HERO_KINDS, heroGlowColor, heroKindOf, heroTrimColor, type HeroKind } from './HeroGear';
import { decorateArena, makeMaterials, makeSky, worldUV } from './ArenaLook';
import { MapScenery } from './MapScenery';
import { HeroParticles } from './HeroParticles';

/** Qualidade gráfica (spec 093, fase 3). Baixa roda em celular fraco; alta é para computador. */
export type HeroQuality = 'baixa' | 'media' | 'alta';
const QUALITY: Record<HeroQuality, { pixelRatio: number; shadow: number; bloom: boolean; smaa: boolean }> = {
  baixa: { pixelRatio: 1, shadow: 1024, bloom: false, smaa: false },
  media: { pixelRatio: 1.5, shadow: 2048, bloom: true, smaa: false },
  alta: { pixelRatio: 2, shadow: 4096, bloom: true, smaa: true },
};
const QUALITY_KEY = 'nocap.heroarena.quality';
export const readHeroQuality = (): HeroQuality => {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(QUALITY_KEY) : null;
  return v === 'baixa' || v === 'alta' ? v : 'media';
};

const HERO_COLORS = [0x2f5bff, 0xd0342c, 0x2fa84f, 0xff7d26, 0x9d6bff, 0xffd23f, 0x20b2aa, 0xe0559a];

/**
 * Cena da arena de heróis (spec 093, fase 0). Só desenha: lê o estado do mundo (o mesmo que o servidor usa) e o copia
 * para malhas. Cada herói é um `HeroRig` (esqueleto de juntas animado por código); o modelo .glb entra depois sem mudar esta classe.
 */
export class HeroScene {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(65, 1, 0.1, 400);
  private readonly heroes = new Map<number, { rig: HeroAvatar; in: RigIn; bubble: THREE.Mesh | null; guard: boolean; hit: number }>();
  private readonly fx: Array<{ obj: THREE.Mesh; age: number; life: number; grow: number; base: THREE.Vector3; from?: THREE.Vector3; to?: THREE.Vector3; spin?: number; keep?: boolean }> = [];
  private readonly fxGeo = {
    cyl: new THREE.CylinderGeometry(1, 1, 1, 12, 1, true),
    ring: new THREE.TorusGeometry(1, 0.06, 8, 40),
    sphere: new THREE.SphereGeometry(1, 20, 14),
  };
  private model: HeroAsset | null = null;
  /** Qual herói (arte e cor) cada vaga é: vem da sala. Sem aviso, vale a ordem da vaga. */
  private readonly kinds = new Map<number, HeroKind>();
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private smaa: SMAAPass | null = null;
  private readonly sun: THREE.DirectionalLight;
  private quality: HeroQuality = 'media';
  private size = { w: 1, h: 1 };
  private readonly props = new Map<number, THREE.Mesh>();
  private dress: { update: (t: number) => void } | null = null;
  private clock = 0;
  private readonly particles = new HeroParticles();
  private shakeAmp = 0;

  /** Cenário do mapa (spec 094); sem mapa é a arena antiga do teste. */
  private scenery: MapScenery | null = null;
  private readonly mapId: string;

  constructor(canvas: HTMLCanvasElement, mapId = '') {
    this.mapId = mapId;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // fim de tarde: o céu é uma esfera com degradê; a névoa tem a cor do horizonte para a cidade ao fundo sumir nela
    this.scene.background = new THREE.Color(0xb98a78);
    this.scene.fog = new THREE.Fog(0xb98a78, 70, 260);
    this.scene.add(this.particles.points);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();

    const sun = (this.sun = new THREE.DirectionalLight(0xffd9a8, 2.6));
    sun.position.set(-20, 40, 15);
    sun.castShadow = true;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -45; sc.right = sc.top = 45; sc.near = 1; sc.far = 120;
    const hemi = new THREE.HemisphereLight(0x9db8ff, 0x3a3f4a, 0.65);
    this.scene.add(sun, hemi);
    if (mapId) {
      // cada modo tem a sua arena: céu, luz, névoa e materiais vêm do mapa
      this.scenery = new MapScenery(this.scene, mapId, readHeroQuality());
      sun.color.setHex(this.scenery.sunColor);
      sun.intensity = mapId === 'danger' ? 2.4 : 2.2;
      sc.left = sc.bottom = -38; sc.right = sc.top = 38; sc.far = 140;
      if (mapId !== 'danger') { hemi.intensity = 0.22; hemi.color.setHex(0x5a6cff); hemi.groundColor.setHex(0x120a1c); sun.intensity *= 1.15; }
      this.scene.add(sun.target);
    } else {
      this.scene.add(makeSky(sun.position));

      const mats = makeMaterials();
      HA_ARENA_BOXES.forEach((b, i) => {
        const geo = new THREE.BoxGeometry(b.h.x * 2, b.h.y * 2, b.h.z * 2);
        worldUV(geo, new THREE.Vector3(b.c.x, b.c.y, b.c.z), i === 0 ? 4 : 3);
        const m = new THREE.Mesh(geo, i === 0 ? mats.ground : mats.stone);
        m.position.set(b.c.x, b.c.y, b.c.z);
        if (b.rot) m.quaternion.set(b.rot.x, b.rot.y, b.rot.z, b.rot.w);
        m.castShadow = i > 0;
        m.receiveShadow = true;
        this.scene.add(m);
      });

      HA_PROP_SPAWNS.forEach((p, i) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(p.h.x * 2, p.h.y * 2, p.h.z * 2), p.h.z > 1 ? mats.car : mats.crate);
        m.castShadow = m.receiveShadow = true;
        m.position.set(p.c.x, p.c.y, p.c.z);
        this.props.set(1000 + i, m);
        this.scene.add(m);
      });
      this.dress = decorateArena(this.scene);
    }

    this.setQuality(readHeroQuality());
    // o modelo carrega em segundo plano: até chegar (ou se falhar) os heróis usam o esqueleto de cubos
    void loadHeroModel().then(
      (g) => { this.model = g; this.swapToModel(); },
      () => undefined,
    );
  }

  /** Estado do modo vindo do servidor (cor da zona, orbs, onda, zona de morte súbita). */
  setModeView(v: Parameters<MapScenery['setMode']>[0]): void {
    this.scenery?.setMode(v);
  }

  /** Pulso da grade holográfica do treino. */
  pulseGrid(x: number, z: number): void {
    this.scenery?.pulse(x, z, this.clock);
  }

  kindOf(slot: number): HeroKind {
    return this.kinds.get(slot) ?? heroKindOf(slot);
  }

  /** Define qual herói é a vaga (antes de ela aparecer; se já apareceu, é trocado pelo modelo certo). */
  setKind(slot: number, kind: HeroKind): void {
    if (this.kinds.get(slot) === kind) return;
    this.kinds.set(slot, kind);
    const h = this.heroes.get(slot);
    if (h) { this.scene.remove(h.rig.root); h.rig.dispose(); this.heroes.delete(slot); }
  }

  /** Dano em alguém: clarão branco e um tranco no corpo. */
  hitHero(slot: number): void {
    const h = this.heroes.get(slot);
    if (!h) return;
    h.hit = 1;
    h.rig.flash?.();
  }

  /** Onde a cabeça do herói está na tela (px do canvas) e a distância até a câmera; `on` falso = atrás da câmera. */
  headScreen(slot: number, up = 2.25): { x: number; y: number; dist: number; on: boolean } | null {
    const h = this.heroes.get(slot);
    if (!h) return null;
    return this.project(h.rig.root.position.x, h.rig.root.position.y + up, h.rig.root.position.z);
  }

  project(x: number, y: number, z: number): { x: number; y: number; dist: number; on: boolean } {
    const v = new THREE.Vector3(x, y, z);
    const dist = v.distanceTo(this.camera.position);
    v.project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.size.w, y: (-v.y * 0.5 + 0.5) * this.size.h, dist, on: v.z < 1 };
  }

  /** Troca os heróis de cubos já na cena pelo modelo, quando ele termina de carregar. */
  private swapToModel(): void {
    if (!this.model) return;
    for (const [slot, h] of this.heroes) {
      if (h.rig instanceof HeroModel) continue;
      const next = new HeroModel(this.model, this.kindOf(slot));
      next.root.position.copy(h.rig.root.position);
      next.root.rotation.copy(h.rig.root.rotation);
      this.scene.remove(h.rig.root);
      h.rig.dispose();
      this.scene.add(next.root);
      h.rig = next;
    }
  }

  setQuality(q: HeroQuality): void {
    this.quality = q;
    try { localStorage.setItem(QUALITY_KEY, q); } catch { /* sem armazenamento: vale só nesta sessão */ }
    const c = QUALITY[q];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, c.pixelRatio));
    this.sun.shadow.mapSize.set(c.shadow, c.shadow);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    this.smaa = null;
    if (c.bloom || c.smaa) {
      // o composer desenha em HalfFloat e o OutputPass faz o tone mapping no fim (por isso o renderer fica sem ele aqui)
      const comp = new EffectComposer(this.renderer);
      comp.addPass(new RenderPass(this.scene, this.camera));
      if (c.bloom) {
        this.bloom = new UnrealBloomPass(new THREE.Vector2(this.size.w, this.size.h), 0.45, 0.55, 1.1);
        comp.addPass(this.bloom);
      }
      comp.addPass(new OutputPass());
      if (c.smaa) {
        this.smaa = new SMAAPass(this.size.w * this.renderer.getPixelRatio(), this.size.h * this.renderer.getPixelRatio());
        comp.addPass(this.smaa);
      }
      this.composer = comp;
    }
    this.resize(this.size.w, this.size.h);
  }

  getQuality(): HeroQuality { return this.quality; }

  setFov(deg: number): void {
    this.camera.fov = deg;
    this.camera.updateProjectionMatrix();
  }

  /** Balança a câmera (dano). `amp` em metros, some sozinho em ~0,3 s. */
  shake(amp: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
  }

  resize(w: number, h: number): void {
    this.size = { w, h };
    this.particles.setViewportHeight(h * this.renderer.getPixelRatio());
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
    this.bloom?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private makeHero(slot: number) {
    const color = HERO_COLORS[slot % HERO_COLORS.length]!;
    const rig: HeroAvatar = this.model ? new HeroModel(this.model, this.kindOf(slot)) : new HeroRig(color);
    this.scene.add(rig.root);
    const h = { rig, in: { speed: 0, vy: 0, grounded: true, act: HA_ACT.none as HaAct, hp: 1 }, bubble: null as THREE.Mesh | null, guard: false, hit: 0 };
    this.heroes.set(slot, h);
    return h;
  }

  /** Põe (ou cria) o herói da vaga `slot`. `a` traz o que a animação precisa (velocidade, ação, vida). */
  setHeroAt(
    slot: number,
    s: Pick<HaPlayerState, 'x' | 'y' | 'z' | 'yaw'>,
    a?: { vx: number; vy: number; vz: number; grounded: boolean; act?: HaAct; hp?: number; guard?: boolean },
  ): void {
    const h = this.heroes.get(slot) ?? this.makeHero(slot);
    h.rig.root.position.set(s.x, s.y, s.z);
    h.rig.root.rotation.y = s.yaw;
    if (a) {
      h.in.speed = Math.hypot(a.vx, a.vz);
      h.in.vy = a.vy;
      h.in.grounded = a.grounded;
      h.in.act = a.act ?? HA_ACT.none;
      h.in.hp = Math.min(1, (a.hp ?? 100) / haKit(HERO_KINDS.indexOf(this.kindOf(slot))).hp);
      h.guard = !!a.guard;
    }
  }

  /** Efeito de poder vindo do servidor (raio, anel, relâmpago, fio). `who` é a vaga de quem lançou (dá a cor). */
  /** Efeitos da spec 094: Ultimates, teia, balanço, arco elétrico, orbs e parry. */
  private addExtraFx(kind: number, who: number, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): void {
    const k = this.kindOf(who);
    const glow = heroGlowColor(k);
    const mk = (color: number, op = 0.9) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const push = (obj: THREE.Mesh, life: number, grow = 0, extra: { from?: THREE.Vector3; to?: THREE.Vector3; spin?: number; keep?: boolean } = {}) => { this.scene.add(obj); this.fx.push({ obj, age: 0, life, grow, base: obj.scale.clone(), ...extra }); };
    const V = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.y, p.z);
    /** Projétil: esfera brilhante que voa de `p` a `q` e deixa um rastro de luz (fio fino que some rápido). */
    const fly = (p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }, r: number, color: number, life: number, spin = 0, flat = false) => {
      const m = new THREE.Mesh(flat ? this.fxGeo.ring : this.fxGeo.sphere, mk(color, 0.95));
      m.scale.setScalar(r); if (flat) m.rotation.x = Math.PI / 2; m.position.copy(V(p));
      push(m, life, 0, { from: V(p), to: V(q), spin });
      line(p, q, r * 0.35, color, life * 0.8, 0.35);
    };
    const up = new THREE.Vector3(0, 1, 0);
    const line = (p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }, w: number, color: number, life: number, op = 0.9) => {
      const len = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) || 0.01;
      const m = new THREE.Mesh(this.fxGeo.cyl, mk(color, op));
      m.scale.set(w, len, w);
      m.position.set((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
      m.quaternion.setFromUnitVectors(up, new THREE.Vector3(q.x - p.x, q.y - p.y, q.z - p.z).normalize());
      push(m, life);
    };
    const ring = (c: { x: number; y: number; z: number }, r: number, color: number, life: number, op = 0.9) => {
      const m = new THREE.Mesh(this.fxGeo.ring, mk(color, op));
      m.rotation.x = Math.PI / 2; m.position.set(c.x, c.y + 0.08, c.z); m.scale.setScalar(r * 0.3);
      push(m, life, r * 0.7);
    };
    const ball = (c: { x: number; y: number; z: number }, r: number, color: number, life: number) => {
      const m = new THREE.Mesh(this.fxGeo.sphere, mk(color, 0.85));
      m.position.set(c.x, c.y, c.z); m.scale.setScalar(r * 0.4);
      push(m, life, r * 0.8);
    };
    if (kind === HA_FX.ricochet) this.heroes.get(who)?.rig.thrown?.(1.4);
    if (kind === HA_FX.hammer) this.heroes.get(who)?.rig.thrown?.(1.1);
    if (kind === HA_FX.missile) fly(a, b, 0.3, 0xffb04a, 0.35 + Math.random() * 0.1);
    else if (kind === HA_FX.ricochet) { fly(a, b, 0.42, 0xe8f2ff, 0.22, 14, true); ring(b, 1.6, 0xffffff, 0.3); }
    else if (kind === HA_FX.hammer) { fly(a, b, 0.34, glow, Math.hypot(b.x - a.x, b.z - a.z) > 0.1 ? 0.3 : 0.2, 18); ball(b, 0.7, 0xffffff, 0.2); }
    else if (kind === HA_FX.trap) {
      if (b.x < 0) {
        // armadilha disparada: some a que está perto
        for (let i = this.fx.length - 1; i >= 0; i--) { const f = this.fx[i]!; if (f.keep && f.obj.position.distanceTo(V(a)) < 1.2) { f.keep = false; f.age = f.life; } }
        ring(a, 2.6, 0xffffff, 0.4);
      } else {
        const m = new THREE.Mesh(this.fxGeo.ring, mk(0xe8f4ff, 0.55));
        m.rotation.x = Math.PI / 2; m.position.set(a.x, a.y + 0.05, a.z); m.scale.setScalar(2.2);
        push(m, 12, 0, { keep: true });
      }
    }
    else if (kind === HA_FX.web) { line(a, b, 0.03, 0xffffff, 0.7, 0.8); ball(b, 0.5, 0xffffff, 0.5); ring(a, 2.6, glow, 0.5); }
    else if (kind === HA_FX.unibeam) { line(a, b, 1.5, glow, 0.14, 0.35); line(a, b, 0.7, 0xffffff, 0.14, 0.95); ball(a, 1.2, 0xffffff, 0.14); }
    else if (kind === HA_FX.bifrost) {
      line({ x: b.x, y: b.y + 60, z: b.z }, b, 3.2, 0xffe29a, 0.75, 0.55);
      line({ x: b.x, y: b.y + 60, z: b.z }, b, 1.2, 0xffffff, 0.75, 0.95);
      ring(b, 5.6, 0xffd36a, 0.7); ring(b, 3.4, 0xffffff, 0.5); ball(b, 3, 0xffe9b0, 0.4);
    } else if (kind === HA_FX.shock) { ring(a, b.x, 0xffffff, 0.7); ring(a, b.x * 0.65, glow, 0.6); ring(a, b.x * 0.35, 0xffffff, 0.5); }
    else if (kind === HA_FX.swing) { line(a, b, 0.045, 0xffffff, 0.7, 0.85); ball(b, 0.35, 0xffffff, 0.6); }
    else if (kind === HA_FX.arc) {
      // relâmpago em zigue-zague entre os dois pontos
      let prev = a;
      const n = 5;
      for (let i = 1; i <= n; i++) {
        const t = i / n, j = i === n ? 0 : 0.5;
        const p = { x: a.x + (b.x - a.x) * t + (Math.random() - 0.5) * j, y: a.y + (b.y - a.y) * t + (Math.random() - 0.5) * j, z: a.z + (b.z - a.z) * t + (Math.random() - 0.5) * j };
        line(prev, p, 0.07, 0xd8c8ff, 0.22);
        prev = p;
      }
    } else if (kind === HA_FX.orb) { const c = b.x === 0 ? 0x4dff7a : 0xffc84a; ring(a, 3.2, c, 0.6); ball({ x: a.x, y: a.y + 0.8, z: a.z }, 1.4, c, 0.4); }
    else if (kind === HA_FX.parry) { ball(a, 1.1, 0xffffff, 0.3); ring({ x: a.x, y: a.y - 1, z: a.z }, 2, 0xffffff, 0.35); }
  }

  /** Partículas de GPU de cada poder (faíscas, fumaça, poeira, relâmpago): somam-se às malhas de `addFx`. */
  private particleFx(kind: number, who: number, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): void {
    const P = this.particles;
    const glow = heroGlowColor(this.kindOf(who));
    switch (kind) {
      case HA_FX.beam: P.trail(a, b, 0.5, glow, 0.35, 0.16, 0.05, 0.2); P.burst(b, 14, 5, 0xffffff, 0.4, 0.14); break;
      case HA_FX.unibeam: P.trail(a, b, 0.4, 0xbfe8ff, 0.5, 0.3, 0.2, 0.4); P.burst(b, 40, 9, 0x7fd8ff, 0.7, 0.2); break;
      case HA_FX.missile: P.trail(a, b, 0.2, 0x8a8f99, 0.9, 0.34, 0.1, 0.7); P.trail(a, b, 0.25, 0xffb04a, 0.25, 0.18, 0.05, 0); P.burst(b, 22, 6, 0xffb04a, 0.5, 0.18); break;
      case HA_FX.ricochet: for (const c of [0xff3040, 0xffffff, 0x3f7bff]) P.trail(a, b, 0.14, c, 0.55, 0.15, 0.09, 0.05); P.burst(b, 26, 8, 0xffffff, 0.45, 0.14); P.ringBurst(b, 1.6, 20, 0x7fb0ff, 0.35); break;
      case HA_FX.hammer: P.trail(a, b, 0.18, 0x8fc8ff, 0.4, 0.18, 0.12, 0); P.bolt(a, b, 0xcfe8ff, 3); P.bolt({ x: b.x, y: b.y + 0.1, z: b.z }, a, 0x9fd0ff, 2, 0.5); P.burst(b, 30, 9, 0xbfe0ff, 0.5, 0.16); break;
      case HA_FX.bolt: case HA_FX.arc: P.trail(a, b, 0.14, 0xcfe8ff, 0.3, 0.14, 0.3, 0); P.burst(b, 18, 7, 0xffffff, 0.35, 0.14); break;
      case HA_FX.bifrost: {
        // meteoro elétrico: raios do céu, explosão e rachaduras brilhantes no chão que ficam por alguns segundos
        for (let i = 0; i < 6; i++) { const ox = (Math.random() - 0.5) * 9, oz = (Math.random() - 0.5) * 9; P.bolt({ x: b.x + ox * 0.6, y: b.y + 38, z: b.z + oz * 0.6 }, { x: b.x + ox * 0.3, y: b.y + 0.1, z: b.z + oz * 0.3 }, 0xcfe8ff, 2, 0.6, 0.3); }
        P.burst(b, 90, 14, 0xffffff, 0.9, 0.26); P.ringBurst(b, 6, 48, 0x9fd8ff, 0.8);
        for (let i = 0; i < 9; i++) {
          const ang = (i / 9) * Math.PI * 2 + Math.random() * 0.3, r = 3 + Math.random() * 3;
          P.trail({ x: b.x, y: b.y + 0.06, z: b.z }, { x: b.x + Math.cos(ang) * r, y: b.y + 0.06, z: b.z + Math.sin(ang) * r }, 0.22, 0xffd070, 3, 0.22, 0.05, 0);
        }
        break;
      }
      case HA_FX.shock: P.ringBurst(a, Math.max(2, b.x), 64, 0xdfeaff, 0.7); P.burst({ x: a.x, y: a.y + 0.3, z: a.z }, 24, 6, 0xffffff, 0.5); break;
      case HA_FX.web:
        if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) < 0.2) {
          // Ultimate: explosão radial de teia (linhas saindo do peito e anel no chão)
          for (let i = 0; i < 18; i++) { const ang = (i / 18) * Math.PI * 2; P.trail(a, { x: a.x + Math.cos(ang) * 10, y: a.y - 0.6, z: a.z + Math.sin(ang) * 10 }, 0.3, 0xffffff, 0.9, 0.1, 0.02, 0); }
          P.ringBurst({ x: a.x, y: a.y - 1, z: a.z }, 10, 70, 0xe6f4ff, 0.8);
        } else { P.trail(a, b, 0.25, 0xffffff, 0.9, 0.12, 0.05, 0); P.burst(b, 20, 4, 0xffffff, 0.7, 0.1, 2); P.ringBurst({ x: b.x, y: b.y - 1, z: b.z }, 1.4, 20, 0xffffff, 0.6); }
        break;
      case HA_FX.trap: P.ringBurst(a, 2.2, 36, 0xffffff, 0.6); break;
      case HA_FX.parry: P.burst(a, 36, 9, 0xbfe4ff, 0.5, 0.16); P.ringBurst({ x: a.x, y: a.y - 1, z: a.z }, 4, 40, 0xffffff, 0.5); break;
      case HA_FX.ring: P.ringBurst({ x: a.x, y: a.y - 0.2, z: a.z }, Math.max(1, b.x), 28, glow, 0.45); break;
      default: break;
    }
  }

  addFx(kind: number, who: number, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): void {
    this.particleFx(kind, who, a, b);
    if (kind >= 6) { this.addExtraFx(kind, who, a, b); return; }
    const k = this.kindOf(who);
    const color = kind === HA_FX.pull ? heroTrimColor(k) : heroGlowColor(k);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    let mesh: THREE.Mesh;
    let life = 0.3;
    let grow = 0;
    if (kind === HA_FX.beam || kind === HA_FX.pull || kind === HA_FX.bolt) {
      const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 0.01;
      const w = kind === HA_FX.bolt ? 0.28 : kind === HA_FX.pull ? 0.035 : 0.09;
      mesh = new THREE.Mesh(this.fxGeo.cyl, mat);
      mesh.scale.set(w, len, w);
      mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize());
      life = kind === HA_FX.pull ? 0.45 : 0.28;
      if (kind === HA_FX.bolt) {
        // clarão no chão onde o relâmpago cai
        const flash = new THREE.Mesh(this.fxGeo.ring, mat);
        flash.rotation.x = Math.PI / 2;
        flash.position.set(b.x, b.y + 0.05, b.z);
        flash.scale.setScalar(2.4);
        this.scene.add(flash);
        this.fx.push({ obj: flash, age: 0, life: 0.45, grow: 0.6, base: flash.scale.clone() });
      }
    } else {
      // anel no chão: `b.x` traz o raio do impacto (0 = anel pequeno do impulso e da guarda)
      const r = kind === HA_FX.ring && b.x > 0.1 ? b.x : 1.1;
      mesh = new THREE.Mesh(this.fxGeo.ring, mat);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(a.x, a.y + 0.06, a.z);
      mesh.scale.setScalar(r * 0.4);
      life = 0.45;
      grow = r * 0.6;
      this.scene.add(mesh);
      this.fx.push({ obj: mesh, age: 0, life, grow, base: mesh.scale.clone() });
      return;
    }
    this.scene.add(mesh);
    this.fx.push({ obj: mesh, age: 0, life, grow, base: mesh.scale.clone() });
  }

  private updateFx(dt: number): void {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]!;
      f.age += dt;
      const t = f.age / f.life;
      if (t >= 1) {
        this.scene.remove(f.obj);
        (f.obj.material as THREE.Material).dispose();
        this.fx.splice(i, 1);
        continue;
      }
      if (f.from && f.to) { f.obj.position.lerpVectors(f.from, f.to, Math.min(1, t * 1.25)); if (f.spin) f.obj.rotation.z += f.spin * dt; }
      (f.obj.material as THREE.MeshBasicMaterial).opacity = f.keep ? 0.5 + Math.sin(f.age * 6) * 0.15 : 0.9 * (1 - t);
      if (f.grow) f.obj.scale.setScalar(f.base.x + f.grow * t * 1.6);
      else if (f.obj.geometry === this.fxGeo.cyl) { f.obj.scale.x = f.base.x * (1 - t * 0.7); f.obj.scale.z = f.base.z * (1 - t * 0.7); }
    }
  }

  /** Tira da cena quem saiu da sala. */
  keepHeroes(slots: Set<number>): void {
    for (const [slot, h] of this.heroes) {
      if (slots.has(slot)) continue;
      this.scene.remove(h.rig.root);
      h.rig.dispose();
      if (h.bubble) { (h.bubble.material as THREE.Material).dispose(); }
      this.heroes.delete(slot);
    }
  }

  /** Modo de uma pessoa só (a página offline). */
  setHero(s: HaPlayerState): void {
    this.setHeroAt(0, s);
  }

  setProps(list: HaPropState[]): void {
    for (const p of list) {
      const m = this.props.get(p.id);
      if (!m) continue;
      m.position.set(p.x, p.y, p.z);
      m.quaternion.set(p.qx, p.qy, p.qz, p.qw);
    }
  }

  render(cam: HaCameraPose, dt = 1 / 60): void {
    this.clock += dt;
    this.dress?.update(this.clock);
    this.scenery?.update(this.clock, dt);
    if (this.scenery) {
      // a sombra segue o foco da câmera: o mapa é maior que o quadro de sombra
      const l = cam.look;
      this.sun.target.position.set(l.x, l.y, l.z);
      this.sun.position.set(l.x - 22, l.y + 40, l.z + 16);
    }
    const k = this.shakeAmp;
    this.shakeAmp = k > 0.002 ? k * Math.exp(-dt * 9) : 0;
    this.camera.position.set(cam.pos.x + (Math.random() - 0.5) * k, cam.pos.y + (Math.random() - 0.5) * k, cam.pos.z + (Math.random() - 0.5) * k);
    this.camera.lookAt(cam.look.x, cam.look.y, cam.look.z);
    this.camera.updateMatrixWorld();
    this.particles.update(dt);
    for (const [slot, h] of this.heroes) {
      // propulsores da Armadura: jato azul nos pés enquanto voa, corre ou dá o dash
      if (this.kindOf(slot) === 'armadura' && h.in.act !== HA_ACT.dead && (!h.in.grounded || h.in.speed > 2 || h.in.act === HA_ACT.castMove)) {
        const p = h.rig.root.position;
        for (const sx of [-0.14, 0.14]) this.particles.emit(p.x + sx, p.y + 0.12, p.z, (Math.random() - 0.5) * 0.6, -2.5 - Math.random() * 2, (Math.random() - 0.5) * 0.6, 0.32, 0.2, Math.random() < 0.3 ? 0xffffff : 0x4fb8ff, 0);
      }
      h.rig.update(Math.min(dt, 0.05), h.in);
      h.rig.faceCamera(this.camera);
      if (h.hit > 0) {
        h.hit = Math.max(0, h.hit - dt * 6);
        const k = h.hit * h.hit;
        h.rig.root.scale.set(1 + 0.07 * k, 1 - 0.05 * k, 1 + 0.07 * k);
      }
      // bolha da guarda: esfera clara em volta do herói enquanto a guarda durar
      if (h.guard && !h.bubble) {
        h.bubble = new THREE.Mesh(this.fxGeo.sphere, new THREE.MeshBasicMaterial({
          color: heroGlowColor(this.kindOf(slot)), transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending,
        }));
        h.bubble.scale.set(0.85, 1.1, 0.85);
        h.bubble.position.y = 0.95;
        h.rig.root.add(h.bubble);
      }
      if (h.bubble) h.bubble.visible = h.guard;
    }
    this.updateFx(Math.min(dt, 0.05));
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
    });
    this.particles.dispose();
    this.scenery?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
