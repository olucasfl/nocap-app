import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { HA_ACT, HA_BODY, HA_COMBAT } from '@nocap/games/heroarena';
import type { RigIn } from './HeroRig';

/** Modelo de teste (CC0, Tomás Laulhé; ver docs/CREDITS-HEROARENA.md). O modelo final entra trocando só este endereço e os nomes de clipe. */
export const HERO_MODEL_URL = '/models/heroarena/robot.glb';

/** Nomes dos clipes dentro do .glb, por papel. Outro modelo só precisa mapear os seus aqui. */
const CLIP = { idle: 'Idle', walk: 'Walking', run: 'Running', jump: 'Jump', punch: 'Punch', dead: 'Death' } as const;
type Role = keyof typeof CLIP;

let loading: Promise<GLTF> | null = null;
/** Carrega o .glb uma vez; cada herói faz uma cópia com o próprio esqueleto. */
export function loadHeroModel(): Promise<GLTF> {
  return (loading ??= new GLTFLoader().loadAsync(HERO_MODEL_URL));
}

/** Altura do modelo (m) depois de escalado: bate com a cápsula de 1,8 m do mundo. */
const TARGET_HEIGHT = 1.8;
const FADE = 0.16;
/** Osso da cabeça e a fração da altura total em que ele fica (a cabeça é o último 1/4 do corpo). */
const HEAD_BONE = 'Head';
const HEAD_FRACTION = 0.76;

/**
 * Herói com modelo de verdade (malha com esqueleto e pesos) tocado por `AnimationMixer`. Mesma interface do `HeroRig`
 * (`root`, `update`, `faceCamera`, `dispose`), então a cena troca um pelo outro sem saber qual é.
 * Corrida e caminhada se misturam pela velocidade; pulo, soco e morte entram por cima com transição suave.
 */
export class HeroModel {
  readonly root = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<Role, THREE.AnimationAction>();
  private readonly bar: THREE.Group;
  private readonly barFill: THREE.Mesh;
  private readonly owned: Array<THREE.BufferGeometry | THREE.Material> = [];
  private current: Role = 'idle';
  private lastAct: number = HA_ACT.none;
  private shown = 1;

  constructor(gltf: GLTF, tint: number) {
    const model = cloneSkinned(gltf.scene);
    // Escala pela altura: a caixa das malhas com esqueleto engana (inclui pose de ligação e ossos de ponta), então se
    // mede pelo osso da cabeça (centro da cabeça = ~76% da altura total neste modelo; outro modelo ajusta `HEAD_FRACTION`).
    model.updateMatrixWorld(true);
    const headBone = model.getObjectByName(HEAD_BONE);
    const headY = headBone ? new THREE.Vector3().setFromMatrixPosition(headBone.matrixWorld).y : 0;
    const feetY = new THREE.Box3().setFromObject(model).min.y;
    const h = headBone ? (headY - Math.min(feetY, 0)) / HEAD_FRACTION : new THREE.Box3().setFromObject(model, true).getSize(new THREE.Vector3()).y || 1;
    const k = TARGET_HEIGHT / h;
    const box = { min: { y: Math.min(feetY, 0) } };
    model.scale.setScalar(k);
    model.position.y = -box.min.y * k;
    // o robô de teste olha para +Z; o mundo usa -Z como frente
    const holder = new THREE.Group();
    holder.rotation.y = Math.PI;
    holder.add(model);
    this.root.add(holder);

    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.frustumCulled = false; // malha com esqueleto: a caixa de corte não acompanha os ossos
      const src = m.material as THREE.MeshStandardMaterial;
      const mat = src.clone();
      // cor por vaga: tinge só o que tem cor clara de armadura, preservando olhos e detalhes escuros
      if (mat.color && mat.color.getHSL({ h: 0, s: 0, l: 0 }).l > 0.35) mat.color.lerp(new THREE.Color(tint), 0.4);
      mat.envMapIntensity = 1.1;
      m.material = mat;
      this.owned.push(mat);
    });

    this.mixer = new THREE.AnimationMixer(model);
    for (const role of Object.keys(CLIP) as Role[]) {
      const clip = gltf.animations.find((a) => a.name === CLIP[role]);
      if (!clip) continue;
      const a = this.mixer.clipAction(clip);
      if (role === 'punch' || role === 'jump' || role === 'dead') {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.actions.set(role, a);
    }
    this.play('idle', 0);

    this.bar = new THREE.Group();
    this.bar.position.y = 2.15;
    const g1 = new THREE.PlaneGeometry(0.9, 0.1);
    const g2 = new THREE.PlaneGeometry(0.86, 0.06);
    const backMat = new THREE.MeshBasicMaterial({ color: 0x111111, depthTest: false });
    const fillMat = new THREE.MeshBasicMaterial({ color: 0x4cd964, depthTest: false });
    this.owned.push(g1, g2, backMat, fillMat);
    const back = new THREE.Mesh(g1, backMat);
    this.barFill = new THREE.Mesh(g2, fillMat);
    this.barFill.position.z = 0.001;
    back.renderOrder = 10;
    this.barFill.renderOrder = 11;
    this.bar.add(back, this.barFill);
    this.root.add(this.bar);
  }

  private play(role: Role, fade = FADE, speed = 1): void {
    const next = this.actions.get(role);
    if (!next) return;
    const prev = this.actions.get(this.current);
    if (prev === next && next.isRunning()) { next.timeScale = speed; return; }
    next.reset().setEffectiveWeight(1).setEffectiveTimeScale(speed).fadeIn(fade).play();
    if (prev && prev !== next) prev.fadeOut(fade);
    this.current = role;
  }

  faceCamera(cam: THREE.Camera): void {
    this.bar.quaternion.copy(cam.quaternion).premultiply(this.root.quaternion.clone().invert());
  }

  update(dt: number, i: RigIn): void {
    const dead = i.act === HA_ACT.dead;
    let role: Role;
    let speed = 1;
    if (dead) role = 'dead';
    else if (i.act === HA_ACT.punch) {
      role = 'punch';
      // o clipe acompanha o soco do servidor: o golpe acerta na hora em que o dano sai
      const clip = this.actions.get('punch')?.getClip().duration ?? 1;
      speed = clip / (HA_COMBAT.punchAnim / 60);
    } else if (!i.grounded) role = 'jump';
    else if (i.speed > HA_BODY.run * 0.55) { role = 'run'; speed = Math.max(0.6, i.speed / HA_BODY.run); }
    else if (i.speed > 0.4) { role = 'walk'; speed = Math.max(0.6, i.speed / 3.2); }
    else role = 'idle';

    // pulo e soco recomeçam do início a cada novo disparo, em vez de continuarem de onde pararam
    if (role !== this.current || i.act !== this.lastAct) {
      if (role === 'punch' || role === 'jump') this.actions.get(role)?.stop();
      this.play(role, role === 'punch' ? 0.06 : FADE, speed);
    } else if (role === 'run' || role === 'walk') {
      const a = this.actions.get(role);
      if (a) a.timeScale = speed;
    }
    this.lastAct = i.act;
    this.mixer.update(dt);

    const f = Math.min(Math.max(i.hp, 0), 1);
    this.shown += (f - this.shown) * (1 - Math.exp(-10 * dt));
    this.barFill.scale.x = Math.max(this.shown, 0.001);
    this.barFill.position.x = -0.43 * (1 - this.shown);
    (this.barFill.material as THREE.MeshBasicMaterial).color.setHex(f > 0.5 ? 0x4cd964 : f > 0.25 ? 0xffd23f : 0xd0342c);
    this.bar.visible = !dead;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.owned.forEach((o) => o.dispose());
  }
}
