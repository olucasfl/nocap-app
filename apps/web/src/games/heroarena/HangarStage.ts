import * as THREE from 'three';
import { HA_ACT } from '@nocap/games/heroarena';
import { HeroModel, loadHeroModel, type HeroAsset } from './HeroModel';
import { HERO_KINDS, heroGlowColor, type HeroKind } from './HeroGear';

/**
 * Palco do hangar (como a garagem do Fox GP): o herói escolhido gira num pedestal e dá para arrastar para virar,
 * com inércia; sem mexer, ele volta a girar sozinho. Cena própria e leve, sem a arena.
 */
export class HangarStage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  private readonly spot: THREE.SpotLight;
  private readonly rim: THREE.PointLight;
  private readonly ring: THREE.Mesh;
  private asset: HeroAsset | null = null;
  private hero: HeroModel | null = null;
  private kind: HeroKind = 'armadura';
  private yaw = 0.5;
  private vel = 0;
  private dragging = false;
  private idleFor = 0;
  private raf = 0;
  private last = 0;
  private disposed = false;
  private readonly disposers: Array<() => void> = [];

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.setClearColor(0x000000, 0);
    this.scene.add(new THREE.HemisphereLight(0x9fb4e8, 0x121826, 0.9));
    this.spot = new THREE.SpotLight(0xffffff, 60, 12, 0.5, 0.6, 1.5);
    this.spot.position.set(1.5, 4.5, 3);
    this.spot.castShadow = true;
    this.scene.add(this.spot, this.spot.target);
    this.rim = new THREE.PointLight(0x2fc4ff, 14, 8, 1.6);
    this.rim.position.set(-2.2, 1.6, -1.8);
    this.scene.add(this.rim);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.05, 0.12, 48),
      new THREE.MeshStandardMaterial({ color: 0x141b2c, metalness: 0.7, roughness: 0.35 }),
    );
    base.position.y = -0.06;
    base.receiveShadow = true;
    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.98, 0.018, 8, 64),
      new THREE.MeshBasicMaterial({ color: 0x2fc4ff }),
    );
    this.ring.rotation.x = Math.PI / 2;
    this.scene.add(base, this.ring);

    this.camera.position.set(0, 1.25, 5.2);
    this.camera.lookAt(0, 0.95, 0);

    let lastX = 0;
    const down = (e: PointerEvent) => { this.dragging = true; lastX = e.clientX; this.vel = 0; canvas.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      if (!this.dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      this.yaw += dx * 0.011;
      this.vel = dx * 0.011 * 60;
      this.idleFor = 0;
    };
    const up = () => { this.dragging = false; };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    this.disposers.push(() => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
    });

    void loadHeroModel().then((a) => {
      if (this.disposed) return;
      this.asset = a;
      this.build();
    });
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      this.frame(Math.min((now - this.last) / 1000, 0.05));
      this.last = now;
    };
    this.raf = requestAnimationFrame(loop);
  }

  setKind(kind: HeroKind): void {
    if (kind === this.kind && this.hero) return;
    this.kind = kind;
    const c = new THREE.Color(heroGlowColor(kind));
    (this.ring.material as THREE.MeshBasicMaterial).color.copy(c);
    this.rim.color.copy(c);
    if (this.asset) this.build();
  }

  private build(): void {
    if (!this.asset) return;
    if (this.hero) { this.scene.remove(this.hero.root); this.hero.dispose(); }
    this.hero = new HeroModel(this.asset, this.kind);
    this.hero.barOn = false;
    this.scene.add(this.hero.root);
    this.hero.root.scale.setScalar(0.01);
    this.grow = 0;
  }

  private grow = 1;

  resize(): void {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Aperta o gatilho de uma pose de poder para ver a animação (usado ao tocar no cartão do poder). */
  private frame(dt: number): void {
    this.resize();
    if (!this.dragging) {
      this.idleFor += dt;
      this.yaw += this.vel * dt;
      this.vel *= Math.exp(-3 * dt);
      if (this.idleFor > 1.5 && Math.abs(this.vel) < 0.2) this.yaw += dt * 0.5;
    }
    if (this.hero) {
      this.grow = Math.min(1, this.grow + dt * 4);
      const k = 1 - Math.pow(1 - this.grow, 3);
      this.hero.root.scale.setScalar(Math.max(k, 0.01));
      this.hero.root.rotation.y = this.yaw;
      this.hero.update(dt, { speed: 0, vy: 0, grounded: true, act: HA_ACT.none, hp: 1 });
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.disposers.forEach((d) => d());
    this.hero?.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    });
    this.renderer.dispose();
  }
}

export const HANGAR_KINDS = HERO_KINDS;

const portraits = new Map<HeroKind, Promise<string>>();

/** Retrato do herói (rosto e ombros) renderizado uma vez do próprio modelo 3D, para a placa do HUD. */
export function heroPortrait(kind: HeroKind): Promise<string> {
  let p = portraits.get(kind);
  if (!p) {
    p = (async () => {
      const asset = await loadHeroModel();
      const cv = document.createElement('canvas');
      cv.width = cv.height = 160;
      const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true });
      r.setSize(160, 160, false);
      r.toneMapping = THREE.ACESFilmicToneMapping;
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xbfd0ff, 0x1a2036, 1.6));
      const key = new THREE.DirectionalLight(0xffffff, 3);
      key.position.set(1.5, 2.5, 3);
      const rim = new THREE.DirectionalLight(new THREE.Color(heroGlowColor(kind)), 2.2);
      rim.position.set(-2, 1.5, -2);
      scene.add(key, rim);
      const hero = new HeroModel(asset, kind);
      hero.root.rotation.y = 0.35;
      scene.add(hero.root);
      hero.update(0.05, { speed: 0, vy: 0, grounded: true, act: HA_ACT.none, hp: 1 });
      const cam = new THREE.PerspectiveCamera(22, 1, 0.1, 20);
      cam.position.set(0, 1.62, 2.1);
      cam.lookAt(0, 1.56, 0);
      r.render(scene, cam);
      const url = cv.toDataURL('image/png');
      hero.dispose();
      r.dispose();
      return url;
    })();
    portraits.set(kind, p);
  }
  return p;
}
