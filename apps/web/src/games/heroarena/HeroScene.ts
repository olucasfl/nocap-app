import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  HA_ARENA_BOXES, HA_BODY, HA_CENTER_Y, HA_PROP_SPAWNS,
  type HaCameraPose, type HaPlayerState, type HaPropState,
} from '@nocap/games/heroarena';

const HERO_COLORS = [0x2f5bff, 0xd0342c, 0x2fa84f, 0xff7d26, 0x9d6bff, 0xffd23f, 0x20b2aa, 0xe0559a];

/**
 * Cena da arena de heróis (spec 093, fase 0). Só desenha: lê o estado do mundo (o mesmo que o servidor usa) e o copia
 * para malhas. O herói é uma cápsula provisória; o modelo animado entra quando o pipeline de .glb estiver pronto.
 */
export class HeroScene {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(65, 1, 0.1, 400);
  private readonly heroes = new Map<number, THREE.Group>();
  private readonly props = new Map<number, THREE.Mesh>();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    this.scene.background = new THREE.Color(0x9fc4e8);
    this.scene.fog = new THREE.Fog(0x9fc4e8, 60, 140);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();

    const sun = new THREE.DirectionalLight(0xfff1d6, 3);
    sun.position.set(-20, 40, 15);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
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
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Um herói provisório (cápsula com um "nariz" que mostra para onde olha); a cor muda por vaga. */
  private makeHero(slot: number): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(HA_BODY.radius, HA_BODY.halfHeight * 2, 8, 16),
      new THREE.MeshStandardMaterial({ color: HERO_COLORS[slot % HERO_COLORS.length], roughness: 0.4, metalness: 0.3 }),
    );
    body.position.y = HA_CENTER_Y;
    body.castShadow = true;
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 12), new THREE.MeshStandardMaterial({ color: 0xffd23f }));
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, HA_CENTER_Y + 0.35, -HA_BODY.radius - 0.1);
    g.add(body, nose);
    this.scene.add(g);
    this.heroes.set(slot, g);
    return g;
  }

  /** Põe (ou cria) o herói da vaga `slot`. */
  setHeroAt(slot: number, s: Pick<HaPlayerState, 'x' | 'y' | 'z' | 'yaw'>): void {
    const g = this.heroes.get(slot) ?? this.makeHero(slot);
    g.position.set(s.x, s.y, s.z);
    g.rotation.y = s.yaw;
  }

  /** Tira da cena quem saiu da sala. */
  keepHeroes(slots: Set<number>): void {
    for (const [slot, g] of this.heroes) {
      if (slots.has(slot)) continue;
      this.scene.remove(g);
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      });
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

  render(cam: HaCameraPose): void {
    this.camera.position.set(cam.pos.x, cam.pos.y, cam.pos.z);
    this.camera.lookAt(cam.look.x, cam.look.y, cam.look.z);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
    });
    this.renderer.dispose();
  }
}
