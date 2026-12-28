import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  HA_ACT, HA_ARENA_BOXES, HA_COMBAT, HA_PROP_SPAWNS,
  type HaAct, type HaCameraPose, type HaPlayerState, type HaPropState,
} from '@nocap/games/heroarena';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HeroRig, type HeroAvatar, type RigIn } from './HeroRig';
import { HeroModel, loadHeroModel } from './HeroModel';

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
  private readonly heroes = new Map<number, { rig: HeroAvatar; in: RigIn }>();
  private model: GLTF | null = null;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private smaa: SMAAPass | null = null;
  private readonly sun: THREE.DirectionalLight;
  private quality: HeroQuality = 'media';
  private size = { w: 1, h: 1 };
  private readonly props = new Map<number, THREE.Mesh>();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene.background = new THREE.Color(0x9fc4e8);
    this.scene.fog = new THREE.Fog(0x9fc4e8, 60, 140);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();

    const sun = (this.sun = new THREE.DirectionalLight(0xfff1d6, 2.2));
    sun.position.set(-20, 40, 15);
    sun.castShadow = true;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -45; sc.right = sc.top = 45; sc.near = 1; sc.far = 120;
    this.scene.add(sun, new THREE.HemisphereLight(0xcfe3ff, 0x4a5a3a, 0.7));

    const stone = new THREE.MeshStandardMaterial({ color: 0xb9b2a4, roughness: 0.85 });
    const ground = new THREE.MeshStandardMaterial({ color: 0x6f8a5a, roughness: 1 });
    HA_ARENA_BOXES.forEach((b, i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(b.h.x * 2, b.h.y * 2, b.h.z * 2), i === 0 ? ground : stone);
      m.position.set(b.c.x, b.c.y, b.c.z);
      if (b.rot) m.quaternion.set(b.rot.x, b.rot.y, b.rot.z, b.rot.w);
      m.castShadow = i > 0;
      m.receiveShadow = true;
      this.scene.add(m);
    });

    const crate = new THREE.MeshStandardMaterial({ color: 0xc8843a, roughness: 0.7 });
    const car = new THREE.MeshStandardMaterial({ color: 0xd0342c, roughness: 0.35, metalness: 0.6 });
    HA_PROP_SPAWNS.forEach((p, i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(p.h.x * 2, p.h.y * 2, p.h.z * 2), p.h.z > 1 ? car : crate);
      m.castShadow = m.receiveShadow = true;
      m.position.set(p.c.x, p.c.y, p.c.z);
      this.props.set(1000 + i, m);
      this.scene.add(m);
    });

    this.setQuality(readHeroQuality());
    // o modelo carrega em segundo plano: até chegar (ou se falhar) os heróis usam o esqueleto de cubos
    void loadHeroModel().then(
      (g) => { this.model = g; this.swapToModel(); },
      () => undefined,
    );
  }

  /** Troca os heróis de cubos já na cena pelo modelo, quando ele termina de carregar. */
  private swapToModel(): void {
    if (!this.model) return;
    for (const [slot, h] of this.heroes) {
      if (h.rig instanceof HeroModel) continue;
      const next = new HeroModel(this.model, HERO_COLORS[slot % HERO_COLORS.length]!);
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
        this.bloom = new UnrealBloomPass(new THREE.Vector2(this.size.w, this.size.h), 0.3, 0.5, 1.4);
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

  resize(w: number, h: number): void {
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
    this.bloom?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private makeHero(slot: number) {
    const color = HERO_COLORS[slot % HERO_COLORS.length]!;
    const rig: HeroAvatar = this.model ? new HeroModel(this.model, color) : new HeroRig(color);
    this.scene.add(rig.root);
    const h = { rig, in: { speed: 0, vy: 0, grounded: true, act: HA_ACT.none as HaAct, hp: 1 } };
    this.heroes.set(slot, h);
    return h;
  }

  /** Põe (ou cria) o herói da vaga `slot`. `a` traz o que a animação precisa (velocidade, ação, vida). */
  setHeroAt(
    slot: number,
    s: Pick<HaPlayerState, 'x' | 'y' | 'z' | 'yaw'>,
    a?: { vx: number; vy: number; vz: number; grounded: boolean; act?: HaAct; hp?: number },
  ): void {
    const h = this.heroes.get(slot) ?? this.makeHero(slot);
    h.rig.root.position.set(s.x, s.y, s.z);
    h.rig.root.rotation.y = s.yaw;
    if (a) {
      h.in.speed = Math.hypot(a.vx, a.vz);
      h.in.vy = a.vy;
      h.in.grounded = a.grounded;
      h.in.act = a.act ?? HA_ACT.none;
      h.in.hp = (a.hp ?? HA_COMBAT.maxHp) / HA_COMBAT.maxHp;
    }
  }

  /** Tira da cena quem saiu da sala. */
  keepHeroes(slots: Set<number>): void {
    for (const [slot, h] of this.heroes) {
      if (slots.has(slot)) continue;
      this.scene.remove(h.rig.root);
      h.rig.dispose();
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
    this.camera.position.set(cam.pos.x, cam.pos.y, cam.pos.z);
    this.camera.lookAt(cam.look.x, cam.look.y, cam.look.z);
    this.camera.updateMatrixWorld();
    for (const h of this.heroes.values()) {
      h.rig.update(Math.min(dt, 0.05), h.in);
      h.rig.faceCamera(this.camera);
    }
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
    });
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
