import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { HA_ACT, HA_BODY, HA_CAST_ANIM, HA_COMBAT } from '@nocap/games/heroarena';
import type { RigIn } from './HeroRig';
import { dressHero, heroSuitColor, type Gear, type HeroKind } from './HeroGear';
import { HeroCloth, type ClothSpec } from './HeroCloth';

/**
 * Manequim e clipes da Universal Animation Library (Quaternius, CC0; ver docs/CREDITS-HEROARENA.md), recortados por
 * `tools/art/slim-ual.mjs`. O clipe amarra nos ossos pelo nome, então os golpes do segundo arquivo tocam no manequim do primeiro.
 */
export const HERO_MODEL_URL = '/models/heroarena/hero.glb';
export const HERO_MOVES_URL = '/models/heroarena/hero-moves.glb';

/** Nomes dos clipes, por papel. Outro modelo só precisa mapear os seus aqui. Vários nomes = o servidor alterna entre eles. */
const CLIP = {
  idle: ['Idle_Loop'], walk: ['Walk_Loop'], run: ['Jog_Fwd_Loop'], jump: ['Jump_Loop'],
  punch: ['Punch_Jab', 'Punch_Cross', 'Melee_Hook', 'Melee_Uppercut'], hurt: ['Hit_Chest', 'Hit_Shoulder_L', 'Hit_Shoulder_R', 'Hit_Head'],
  dead: ['Death01', 'Death02'],
  cast: ['Spell_Simple_Shoot'], castDef: ['Sword_Block'], castMove: ['DoubleJump'],
} as const;
type Role = keyof typeof CLIP;

/** Animação própria de cada herói para o poder de dano (Q), defesa (E) e movimento (Shift). */
const CAST_CLIPS: Record<HeroKind, { cast: string; castDef: string; castMove: string }> = {
  armadura: { cast: 'Spell_Simple_Shoot', castDef: 'Spell_Double_Shoot_Loop', castMove: 'Jump_Start' },
  tecelao: { cast: 'Spell_Double_Shoot_Loop', castDef: 'Hit_Knockback', castMove: 'DoubleJump' },
  bastiao: { cast: 'Melee_Uppercut', castDef: 'Sword_Block', castMove: 'Melee_Knee' },
  estrondo: { cast: 'Melee_Combo', castDef: 'Melee_Hook', castMove: 'DoubleJump' },
};

/** Panos presos às costas: nome do osso e medidas em metros (a posição de cada ponta vem dos ombros). */
const CLOTH: Partial<Record<HeroKind, { color: number; emissive?: number; rows: number; cols: number; length: number; width: number; stiff: number; drop: number }>> = {
  tecelao: { color: 0xc4122a, emissive: 0x330610, rows: 5, cols: 3, length: 0.6, width: 0.12, stiff: 0, drop: 0.02 },
  bastiao: { color: 0xd1202f, rows: 4, cols: 5, length: 0.65, width: 0.34, stiff: 1, drop: 0.0 },
  estrondo: { color: 0xc7202c, emissive: 0x2a0508, rows: 8, cols: 7, length: 0.8, width: 0.46, stiff: 0.15, drop: -0.05 },
};

export interface HeroAsset { gltf: GLTF; clips: THREE.AnimationClip[] }

let loading: Promise<HeroAsset> | null = null;
/** Carrega o manequim e os clipes uma vez; cada herói faz uma cópia com o próprio esqueleto. */
export function loadHeroModel(): Promise<HeroAsset> {
  return (loading ??= (async () => {
    const loader = new GLTFLoader();
    const [gltf, moves] = await Promise.all([loader.loadAsync(HERO_MODEL_URL), loader.loadAsync(HERO_MOVES_URL)]);
    return { gltf, clips: [...gltf.animations, ...moves.animations] };
  })());
}

/** Altura do modelo (m) depois de escalado: bate com a cápsula de 1,8 m do mundo. */
const TARGET_HEIGHT = 1.8;
const FADE = 0.16;


/**
 * Herói com modelo de verdade (malha com esqueleto e pesos) tocado por `AnimationMixer`. Mesma interface do `HeroRig`
 * (`root`, `update`, `faceCamera`, `dispose`), então a cena troca um pelo outro sem saber qual é.
 * Corrida e caminhada se misturam pela velocidade; pulo, soco e morte entram por cima com transição suave.
 */
export class HeroModel {
  readonly root = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly roles = new Map<Role, string[]>();
  private picks = 0;
  private readonly bar: THREE.Group;
  private readonly barFill: THREE.Mesh;
  private readonly owned: Array<THREE.BufferGeometry | THREE.Material> = [];
  private current = '';
  private readonly gear: Gear;
  private pulse = Math.random() * 6;
  private lastAct: number = HA_ACT.none;
  private roleNow: Role = 'idle';
  private shown = 1;
  /** Placa de vida 3D em cima da cabeça: desligada na partida (o HUD desenha a placa em HTML). */
  barOn = false;
  private readonly bodyMats: THREE.MeshStandardMaterial[] = [];
  private flashK = 0;
  private freeze = 0;
  private jetK = 0;
  private readonly cloths: HeroCloth[] = [];
  private readonly kind: HeroKind;

  constructor(asset: HeroAsset, kind: HeroKind) {
    this.kind = kind;
    const tint = heroSuitColor(kind);
    const model = cloneSkinned(asset.gltf.scene);
    this.gear = dressHero(model, kind);
    this.owned.push(...this.gear.owned);
    // O manequim já vem em metros; mesmo assim escala pela altura real para qualquer modelo caber na cápsula.
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const h = box.max.y - box.min.y || TARGET_HEIGHT;
    const k = TARGET_HEIGHT / h;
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
      // `M_Main` é o corpo do manequim: leva a cor do herói; `M_Joints` (juntas) fica escuro
      if (src.name === 'M_Main') mat.color.set(tint);
      else mat.color.multiplyScalar(0.5);
      mat.metalness = 0.15;
      mat.roughness = 0.45;
      mat.envMapIntensity = 1.1;
      m.material = mat;
      this.owned.push(mat);
      this.bodyMats.push(mat);
    });

    this.mixer = new THREE.AnimationMixer(model);
    for (const role of Object.keys(CLIP) as Role[]) {
      const names: string[] = [];
      const own = role === 'cast' || role === 'castDef' || role === 'castMove' ? [CAST_CLIPS[kind][role]] : CLIP[role];
      for (const name of own) {
        const clip = asset.clips.find((c) => c.name === name);
        if (!clip) continue;
        const a = this.mixer.clipAction(clip);
        if (role !== 'idle' && role !== 'walk' && role !== 'run') {
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
        }
        this.actions.set(name, a);
        names.push(name);
      }
      this.roles.set(role, names);
    }
    this.play('idle', 0);

    // pano: preso ao osso das costas, sai da linha dos ombros para baixo
    const cs = CLOTH[kind];
    if (cs) {
      this.root.updateMatrixWorld(true);
      const back = new THREE.Vector3(0, 0, -1).transformDirection(model.matrixWorld);
      const wp = (n: string) => new THREE.Vector3().setFromMatrixPosition((model.getObjectByName(n) as THREE.Bone).matrixWorld);
      const l = wp('clavicle_l'), r = wp('clavicle_r');
      const mid = l.clone().lerp(r, 0.5);
      const side = r.clone().sub(l).setY(0).normalize();
      const bone = model.getObjectByName('spine_03') as THREE.Bone;
      const anchors: THREE.Vector3[] = [];
      for (let c = 0; c < cs.cols; c++) {
        const t = (c / (cs.cols - 1) - 0.5) * cs.width;
        const w = mid.clone().addScaledVector(side, t).addScaledVector(back, 0.15).add(new THREE.Vector3(0, -cs.drop, 0));
        anchors.push(bone.worldToLocal(w));
      }
      const spec: ClothSpec = { bone: 'spine_03', anchors, rows: cs.rows, length: cs.length, color: cs.color, emissive: cs.emissive, stiff: cs.stiff };
      this.cloths.push(new HeroCloth(spec, bone, this.root, 1));
    }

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

  /** Toca o clipe do papel (se houver vários, `pick` escolhe qual); devolve a ação. */
  private play(role: Role, fade = FADE, speed = 1, pick = 0): THREE.AnimationAction | null {
    const names = this.roles.get(role) ?? [];
    const name = names[pick % Math.max(names.length, 1)];
    const next = name ? this.actions.get(name) : undefined;
    if (!next || !name) return null;
    const prev = this.actions.get(this.current);
    if (prev === next && next.isRunning()) { next.timeScale = speed; return next; }
    next.reset().setEffectiveWeight(1).setEffectiveTimeScale(speed).fadeIn(fade).play();
    if (prev && prev !== next) prev.fadeOut(fade);
    this.current = name;
    return next;
  }

  /** Clarão branco no corpo quando toma dano (some em ~0,2 s). */
  flash(): void {
    this.flashK = 1;
    this.freeze = 0.07; // pausa curta no golpe: dá peso ao acerto
  }

  faceCamera(cam: THREE.Camera): void {
    this.bar.quaternion.copy(cam.quaternion).premultiply(this.root.quaternion.clone().invert());
  }

  update(dt: number, i: RigIn): void {
    const dead = i.act === HA_ACT.dead;
    let role: Role;
    let speed = 1;
    if (dead) role = 'dead';
    else if (i.act === HA_ACT.punch) role = 'punch';
    else if (i.act === HA_ACT.cast) role = 'cast';
    else if (i.act === HA_ACT.castDef) role = 'castDef';
    else if (i.act === HA_ACT.castMove) role = 'castMove';
    else if (i.act === HA_ACT.hurt) role = 'hurt';
    else if (!i.grounded) role = 'jump';
    else if (i.speed > HA_BODY.run * 0.55) { role = 'run'; speed = Math.max(0.7, i.speed / HA_BODY.run); }
    else if (i.speed > 0.4) { role = 'walk'; speed = Math.max(0.6, i.speed / 2.4); }
    else role = 'idle';

    if (i.act !== this.lastAct || (role !== this.roleNow && (role === 'jump' || role === 'idle' || role === 'walk' || role === 'run'))) {
      if (role !== 'idle' && role !== 'walk' && role !== 'run' && role !== 'jump') {
        // golpes alternam entre os clipes; cada novo disparo recomeça do início e dura o mesmo que no servidor
        const names = this.roles.get(role) ?? [];
        const pick = role === 'punch' || role === 'hurt' ? this.picks++ : 0;
        const a = this.actions.get(names[pick % Math.max(names.length, 1)] ?? '');
        a?.stop();
        const len = a?.getClip().duration ?? 1;
        const want = role === 'cast' || role === 'castDef' || role === 'castMove' ? HA_CAST_ANIM / 60 : role === 'punch' ? HA_COMBAT.punchAnim / 60 : role === 'hurt' ? HA_COMBAT.hurtAnim / 60 : len;
        this.play(role, role === 'punch' || role === 'cast' || role === 'castDef' || role === 'castMove' ? 0.05 : 0.08, len / want, pick);
      } else this.play(role, FADE, speed);
    } else if (role === 'run' || role === 'walk') {
      const a = this.actions.get(this.current);
      if (a) a.timeScale = speed;
    }
    this.roleNow = role;
    this.lastAct = i.act;
    this.freeze = Math.max(0, this.freeze - dt);
    const mdt = this.freeze > 0 ? 0 : dt;
    this.mixer.update(mdt);
    // jatos das botas: acendem no ar e no impulso, com tremor
    if (this.gear.jets.length) {
      const on = role === 'castMove' || (!i.grounded && i.vy > -2) ? 1 : 0;
      this.jetK += (on - this.jetK) * (1 - Math.exp(-14 * dt));
      const k = Math.max(0.001, this.jetK * (0.85 + Math.random() * 0.3));
      for (const j of this.gear.jets) j.scale.copy(j.userData.base as THREE.Vector3).multiply(new THREE.Vector3(k, k * 1.2, k));
    }
    for (const c of this.cloths) c.update(mdt === 0 ? 0.0001 : dt);
    // o brilho (reator, visor, raios) pulsa devagar
    this.pulse += dt * 3;
    const glowK = 1.3 + Math.sin(this.pulse) * 0.5;
    for (const g of this.gear.glow) g.emissiveIntensity = glowK;

    const f = Math.min(Math.max(i.hp, 0), 1);
    this.shown += (f - this.shown) * (1 - Math.exp(-10 * dt));
    this.barFill.scale.x = Math.max(this.shown, 0.001);
    this.barFill.position.x = -0.43 * (1 - this.shown);
    (this.barFill.material as THREE.MeshBasicMaterial).color.setHex(f > 0.5 ? 0x4cd964 : f > 0.25 ? 0xffd23f : 0xd0342c);
    this.bar.visible = this.barOn && !dead;
    this.flashK = Math.max(0, this.flashK - dt * 5);
    const fk = this.flashK * this.flashK * 0.9;
    for (const m of this.bodyMats) m.emissive.setRGB(fk, fk, fk);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.cloths.forEach((c) => c.dispose());
    this.owned.forEach((o) => o.dispose());
  }
}
