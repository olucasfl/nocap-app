import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { HA_ACT, HA_BODY, HA_CAST_ANIM } from '@nocap/games/heroarena';
import type { RigIn } from './HeroRig';
import { type HeroKind, HERO_KINDS } from './HeroGear';
import { HeroCloth, type ClothSpec } from './HeroCloth';
import { dressProps, makeSuitMaterial, prepareSkin, type Disposable, type Props, type SkinInfo } from './HeroSuit';

/**
 * Heróis de verdade: malhas com esqueleto (CC0, OpenGameArt/Quaternius; ver docs/CREDITS-HEROARENA.md), pintadas por região
 * do corpo, com peças presas aos ossos e animação procedural. Os quatro arquivos têm esqueletos diferentes, então a
 * animação não usa clipes: cada segmento (braço, coxa, perna...) é apontado para uma direção no espaço do personagem
 * (`aim`), a partir da pose de ligação. A mesma função de passo vale para os quatro: ninguém anda ou ataca mais rápido
 * por causa do modelo, e a cápsula de colisão do servidor é igual para todos.
 */
const FILES: Record<HeroKind, string> = {
  armadura: '/models/heroarena/tecelao.fbx', // mesma base humanoide do Tecelão; a armadura é montada em `HeroSuit`
  tecelao: '/models/heroarena/tecelao.fbx',
  bastiao: '/models/heroarena/bastiao.fbx',
  estrondo: '/models/heroarena/estrondo.fbx',
};

/** Altura (m) de todos os heróis depois de escalados: a cápsula do servidor é igual para todos. */
const TARGET_HEIGHT = 1.8;
/** Largura extra do visual (Bastião mais largo, Estrondo mais forte). Nunca passa da cápsula (raio 0,35). */
const WIDTH: Record<HeroKind, number> = { armadura: 1.1, tecelao: 1, bastiao: 1.12, estrondo: 1.08 };

export interface HeroAsset { models: Record<HeroKind, { root: THREE.Group; info: SkinInfo }> }

let loading: Promise<HeroAsset> | null = null;
/** Carrega e prepara os quatro modelos uma vez; cada herói em campo faz uma cópia com o próprio esqueleto. */
export function loadHeroModel(): Promise<HeroAsset> {
  return (loading ??= (async () => {
    const loader = new FBXLoader();
    const entries = await Promise.all(HERO_KINDS.map(async (k) => {
      const root = await loader.loadAsync(FILES[k]);
      const info = prepareSkin(root, k, k === 'armadura' ? 1.74 : TARGET_HEIGHT, WIDTH[k]);
      return [k, { root, info }] as const;
    }));
    return { models: Object.fromEntries(entries) as HeroAsset['models'] };
  })());
}

// ---- esqueleto: segmentos apontados por direção ------------------------------------------------------------------
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const DOWN = V(0, -1, 0);

interface Seg { node: THREE.Object3D; v: THREE.Vector3; bind: THREE.Quaternion; dir: THREE.Vector3 }
interface LimbNames { up: string; low: string; end: string }
interface RigSpec {
  hips: string; spine: Array<[string, string]>; head: string; chest: string;
  armL: LimbNames; armR: LimbNames; legL: LimbNames; legR: LimbNames;
  /** Osso da mão (para o escudo e o martelo) quando difere do fim do antebraço. */
  handL: string; handR: string;
  /** Pé solto no esqueleto (IK): a malha do pé passa a seguir a canela. */
  rigidFeet?: boolean;
  /** Ossos dos dedos do pé (esquerdo, direito): dão a direção do pé. */
  toe?: [string, string];
}
const SPEC: Record<HeroKind, RigSpec> = {
  get armadura() { return SPEC.tecelao; },
  tecelao: {
    hips: 'Hips', spine: [['LowerSpine', 'Chest'], ['Chest', 'Neck']], head: 'Head', chest: 'Chest',
    armL: { up: 'UpperArmL', low: 'LowerArmL', end: 'HandL' }, armR: { up: 'UpperArmR', low: 'LowerArmR', end: 'HandR' },
    legL: { up: 'UpperLegL', low: 'LowerLegL', end: 'FootL' }, legR: { up: 'UpperLegR', low: 'LowerLegR', end: 'FootR' },
    handL: 'HandL', handR: 'HandR', toe: ['ToesL', 'ToesR'],
  },
  bastiao: {
    hips: 'Hips', spine: [['Spine', 'Spine1'], ['Spine1', 'Spine2'], ['Spine2', 'Neck']], head: 'Head', chest: 'Spine2',
    armL: { up: 'LeftArm', low: 'LeftForeArm', end: 'LeftHand' }, armR: { up: 'RightArm', low: 'RightForeArm', end: 'RightHand' },
    legL: { up: 'LeftUpLeg', low: 'LeftLeg', end: 'LeftFoot' }, legR: { up: 'RightUpLeg', low: 'RightLeg', end: 'RightFoot' },
    handL: 'LeftHand', handR: 'RightHand', toe: ['LeftToeBase', 'RightToeBase'],
  },
  estrondo: {
    hips: 'Hips', spine: [['Middle_Spine', 'Chest'], ['Chest', 'Neck']], head: 'Head', chest: 'Chest',
    armL: { up: 'ArmL', low: 'ForearmL', end: 'HandL' }, armR: { up: 'ArmR', low: 'ForearmR', end: 'HandR' },
    legL: { up: 'ThighL', low: 'ShinL', end: 'FootL' }, legR: { up: 'ThighR', low: 'ShinR', end: 'FootR' },
    handL: 'HandL', handR: 'HandR', toe: ['ToesL', 'ToesR'],
  },
};

const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
const wq = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion());

/** Pose alvo: direção de cada segmento no espaço do personagem (x esquerda, y cima, z frente) + inclinação do corpo. */
interface Pose {
  armLu: THREE.Vector3; armLl: THREE.Vector3; armRu: THREE.Vector3; armRl: THREE.Vector3;
  legLu: THREE.Vector3; legLl: THREE.Vector3; legRu: THREE.Vector3; legRl: THREE.Vector3;
  lean: number; pitch: number; sink: number; lift: number;
}
const mk = (): Pose => ({ armLu: V(0.12, -1, 0), armLl: V(0.1, -1, 0.1), armRu: V(-0.12, -1, 0), armRl: V(-0.1, -1, 0.1), legLu: V(0.04, -1, 0), legLl: V(0.04, -1, 0), legRu: V(-0.04, -1, 0), legRl: V(-0.04, -1, 0), lean: 0, pitch: 0, sink: 0, lift: 0 });
/** Direção no plano frente-cima girada `a` rad para a frente (a > 0 = para a frente), com abertura lateral `side`. */
const sag = (a: number, side = 0, out = V()): THREE.Vector3 => out.set(side, -Math.cos(a), Math.sin(a)).normalize();

const damp = (cur: number, target: number, dt: number, rate = 14) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const POSE_KEYS = ['armLu', 'armLl', 'armRu', 'armRl', 'legLu', 'legLl', 'legRu', 'legRl'] as const;

const CAST_KIT: Record<HeroKind, { hold: number; castArms: 'both' | 'right' | 'left' | 'overhead'; guard: 'fists' | 'shield' | 'lean' | 'cross' }> = {
  armadura: { hold: 0.5, castArms: 'right', guard: 'fists' },
  tecelao: { hold: 0.5, castArms: 'both', guard: 'lean' },
  bastiao: { hold: 0.5, castArms: 'left', guard: 'shield' },
  estrondo: { hold: 0.5, castArms: 'overhead', guard: 'cross' },
};

export class HeroModel {
  readonly root = new THREE.Group();
  private readonly pivot = new THREE.Group();
  private readonly model: THREE.Object3D;
  private readonly kind: HeroKind;
  private readonly spec: RigSpec;
  private readonly segs = new Map<string, Seg>();
  private readonly order: string[] = [];
  private readonly all: Array<{ n: THREE.Object3D; q: THREE.Quaternion }> = [];
  private readonly pose = mk();
  private readonly props: Props;
  private readonly bar: THREE.Group;
  private readonly barFill: THREE.Mesh;
  private readonly owned: Disposable[] = [];
  private readonly mats: THREE.MeshPhysicalMaterial[] = [];
  private readonly cloths: HeroCloth[] = [];
  private readonly frame = new THREE.Quaternion();
  private phase = Math.random() * 6;
  private t = 0;
  private pulse = Math.random() * 6;
  private shown = 1;
  private flashK = 0;
  private freeze = 0;
  private jetK = 0;
  private dead = 0;
  private lastAct: number = HA_ACT.none;
  private hideProps = 0;
  private actT = 0;
  private punchSide = 1;
  /** Placa de vida 3D em cima da cabeça: desligada na partida (o HUD desenha a placa em HTML). */
  barOn = false;

  constructor(asset: HeroAsset, kind: HeroKind) {
    this.kind = kind;
    this.spec = SPEC[kind];
    const src = asset.models[kind];
    const model = cloneSkinned(src.root);
    this.model = model;
    model.updateMatrixWorld(true);
    const B = (n: string) => model.getObjectByName(n) ?? null;

    // pé solto do robô: uma junta própria na canela leva a malha do pé
    const feet: Array<{ node: THREE.Object3D; name: string }> = [];
    if (this.spec.rigidFeet) {
      for (const s of ['L', 'R'] as const) {
        const lowName = s === 'L' ? this.spec.legL.low : this.spec.legR.low;
        const low = B(lowName);
        const mesh = B(s === 'L' ? 'FootL' : 'FootR');
        const meshes: THREE.Object3D[] = [];
        mesh?.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
        if (!low || meshes.length === 0) continue;
        const pivotNode = new THREE.Object3D();
        pivotNode.name = `anklePivot${s}`;
        low.add(pivotNode);
        pivotNode.position.copy(low.worldToLocal(wp(B(s === 'L' ? this.spec.legL.end : this.spec.legR.end)!)));
        low.updateMatrixWorld(true);
        for (const m of meshes) pivotNode.attach(m);
        feet.push({ node: pivotNode, name: s });
      }
    }
    model.updateMatrixWorld(true);

    // vetores de ligação: de cada osso para o próximo, no espaço local do osso
    const addSeg = (key: string, node: THREE.Object3D | null, toPos: THREE.Vector3 | null, fixedWorld?: THREE.Vector3) => {
      if (!node) return;
      const q = wq(node);
      const dirW = fixedWorld ? fixedWorld.clone() : toPos!.clone().sub(wp(node)).normalize();
      const v = dirW.applyQuaternion(q.clone().invert()).normalize();
      this.segs.set(key, { node, v, bind: node.quaternion.clone(), dir: V() });
      this.order.push(key);
    };
    const pos = (n: string) => { const o = B(n); return o ? wp(o) : null; };
    const sp = this.spec;
    addSeg('hips', B(sp.hips), pos(sp.spine[0]![0]));
    for (const [a, b] of sp.spine) addSeg(`sp_${a}`, B(a), pos(b));
    for (const [s, L] of [['L', sp.armL], ['R', sp.armR]] as const) {
      addSeg(`arm${s}u`, B(L.up), pos(L.low));
      {
        const lowN = B(L.low), upN = B(L.up);
        const end = pos(L.end) ?? (lowN && upN ? wp(lowN).add(wp(lowN).sub(wp(upN))) : null);
        if (end) addSeg(`arm${s}l`, lowN, end);
      }
    }
    for (const [s, L] of [['L', sp.legL], ['R', sp.legR]] as const) {
      addSeg(`leg${s}u`, B(L.up), pos(L.low));
      addSeg(`leg${s}l`, B(L.low), pos(L.end));
    }
    // pés: ficam sempre apontando para a frente, na horizontal
    const FWD = V(0, 0, 1);
    for (const s of ['L', 'R'] as const) {
      const f = feet.find((x) => x.name === s)?.node ?? B(s === 'L' ? sp.legL.end : sp.legR.end);
      const toe = sp.toe ? B(sp.toe[s === 'L' ? 0 : 1]) : null;
      if (f && toe) addSeg(`foot${s}`, f, wp(toe));
      else if (f) addSeg(`foot${s}`, f, null, FWD);
    }
    for (const k of this.order) { const sg = this.segs.get(k)!; this.all.push({ n: sg.node, q: sg.bind }); }

    // escala e posição (já feitas em `prepareSkin` no arquivo-fonte, copiadas pelo clone)
    this.pivot.position.y = 0.9;
    model.position.y -= 0.9;
    const holder = new THREE.Group();
    holder.rotation.y = Math.PI; // os modelos olham para +Z; o mundo usa -Z como frente
    holder.add(this.pivot);
    this.pivot.add(model);
    this.root.add(holder);

    // pano (capa do Estrondo): linha de cima presa ao osso do peito
    if (kind === 'estrondo') this.addCape(model, B(sp.chest)!);

    // idle: aplica a pose neutra uma vez para vestir e prender as peças na pose de repouso
    this.root.updateMatrixWorld(true);
    this.applyPose(0);
    this.props = dressProps(kind, model, {
      bone: (n) => B(n)!, owned: this.owned, hand: { L: B(sp.handL)!, R: B(sp.handR)! }, chest: B(sp.chest)!, head: B(sp.head)!,
      feet: feet.map((f) => f.node), lowerLeg: { L: B(sp.legL.low)!, R: B(sp.legR.low)! }, upperArm: { L: B(sp.armL.up)!, R: B(sp.armR.up)! }, upperLeg: { L: B(sp.legL.up)!, R: B(sp.legR.up)! },
      lowerArm: { L: B(sp.armL.low)!, R: B(sp.armR.low)! }, hips: B(sp.hips)!,
    });

    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.frustumCulled = false; // malha com esqueleto: a caixa de corte não acompanha os ossos
      if (!m.geometry.getAttribute('bpos')) return; // peças (escudo, martelo...) mantêm o material próprio
      const own = makeSuitMaterial(kind, m.material as THREE.Material, src.info);
      m.material = own;
      this.owned.push(own);
      this.mats.push(own);
    });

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

  private addCape(model: THREE.Object3D, chest: THREE.Object3D): void {
    model.updateMatrixWorld(true);
    const c = wp(chest);
    const head = wp(model.getObjectByName(this.spec.head)!);
    const topY = (c.y + head.y) / 2 + 0.02;
    const anchors: THREE.Vector3[] = [];
    const cols = 9;
    const back = V(0, 0, -1).transformDirection(model.matrixWorld); // costas do personagem (modelo olha para +Z)
    for (let i = 0; i < cols; i++) {
      const t = (i / (cols - 1) - 0.5) * 0.66;
      // linha de cima em arco colado nas costas e nos ombros, depois cai
      const w = V(c.x + t, topY - Math.pow(Math.abs(t) / 0.33, 2) * 0.06, c.z).addScaledVector(back, 0.17 - Math.pow(Math.abs(t) / 0.33, 2) * 0.05);
      anchors.push(chest.worldToLocal(w));
    }
    const spec: ClothSpec = { bone: chest.name, anchors, rows: 12, length: 1.15, color: 0x9a1020, stiff: 0.1 };
    this.cloths.push(new HeroCloth(spec, chest, this.root, 1));
  }

  /** Reaplica a pose atual: restaura a pose de ligação e aponta cada segmento para a sua direção. */
  private applyPose(dt: number): void {
    void dt;
    for (const a of this.all) a.n.quaternion.copy(a.q);
    this.pivot.updateMatrixWorld(true);
    this.pivot.getWorldQuaternion(this.frame);
    const P = this.pose;
    const up = V(0, 1, 0);
    const tilt = (a: number) => V(0, Math.cos(a), Math.sin(a)).normalize();
    const q = new THREE.Quaternion();
    const qp = new THREE.Quaternion();
    const cur = new THREE.Vector3();
    const tgt = new THREE.Vector3();
    const aim = (key: string, dirChar: THREE.Vector3) => {
      const s = this.segs.get(key);
      if (!s) return;
      s.node.updateWorldMatrix(true, false);
      s.node.getWorldQuaternion(q);
      cur.copy(s.v).applyQuaternion(q);
      tgt.copy(dirChar).applyQuaternion(this.frame).normalize();
      const dq = new THREE.Quaternion().setFromUnitVectors(cur, tgt);
      const nw = dq.multiply(q);
      if (s.node.parent) { s.node.parent.getWorldQuaternion(qp); s.node.quaternion.copy(qp.invert().multiply(nw)); } else s.node.quaternion.copy(nw);
      s.node.updateMatrixWorld(true);
    };
    aim('hips', tilt(P.lean * 0.4));
    for (const [a] of this.spec.spine) aim(`sp_${a}`, tilt(P.lean * 0.6));
    aim('armLu', P.armLu); aim('armLl', P.armLl); aim('armRu', P.armRu); aim('armRl', P.armRl);
    aim('legLu', P.legLu); aim('legLl', P.legLl); aim('legRu', P.legRu); aim('legRl', P.legRl);
    aim('footL', V(0, -0.06, 1)); aim('footR', V(0, -0.06, 1));
    void up; void DOWN;
  }

  /** Alvo da pose para o estado atual (andar, correr, pular, golpes, poderes, Ultimate...). */
  private target(i: RigIn, dt: number): Pose {
    const T = mk();
    const kit = CAST_KIT[this.kind];
    const speedK = Math.min(1, i.speed / HA_BODY.run);
    const moving = i.speed > 0.4 && i.grounded;
    if (moving) this.phase += dt * (3.2 + i.speed * 1.5);
    const ph = this.phase;
    const breathe = Math.sin(this.t * 2.2);

    // base: andar/correr/idle
    if (i.grounded) {
      const amp = moving ? 0.28 + speedK * 0.5 : 0;
      const kneeK = moving ? 0.35 + speedK * 0.9 : 0.05;
      const sL = Math.sin(ph), sR = Math.sin(ph + Math.PI);
      sag(amp * sL, 0.04, T.legLu); sag(amp * sL - kneeK * Math.max(0, Math.cos(ph)), 0.04, T.legLl);
      sag(amp * sR, -0.04, T.legRu); sag(amp * sR - kneeK * Math.max(0, Math.cos(ph + Math.PI)), -0.04, T.legRl);
      const aa = moving ? 0.25 + speedK * 0.55 : 0.02 + breathe * 0.015;
      const elbow = moving ? 0.35 + speedK * 0.9 : 0.12;
      sag(-aa * sL, 0.12, T.armLu); sag(-aa * sL + elbow, 0.1, T.armLl);
      sag(-aa * sR, -0.12, T.armRu); sag(-aa * sR + elbow, -0.1, T.armRl);
      T.lean = moving ? 0.05 + speedK * 0.3 : breathe * 0.01;
      // o Homem de Ferro nunca pisa: paira alguns centímetros acima do chão e corre inclinado, como em voo
      if (this.kind === 'armadura') { T.lift = 0.09 + 0.025 * Math.sin(this.t * 2.4) + speedK * 0.1; T.lean += speedK * 0.25; }
    } else {
      this.airPose(T, i);
    }

    // ações por cima
    const act = i.act;
    const a = this.actT;
    const raiseRight = (k: number) => { sag(1.45 * k + 0.1, -0.03, T.armRu); sag(1.55 * k + 0.1, -0.02, T.armRl); };
    const raiseLeft = (k: number) => { sag(1.45 * k + 0.1, 0.03, T.armLu); sag(1.55 * k + 0.1, 0.02, T.armLl); };
    if (act === HA_ACT.punch) {
      const k = Math.sin(Math.min(1, a / 0.28) * Math.PI);
      if (this.punchSide > 0) raiseRight(0.4 + 0.6 * k); else raiseLeft(0.4 + 0.6 * k);
      T.lean += 0.25 * k;
    } else if (act === HA_ACT.cast) {
      const k = Math.min(1, a / 0.12);
      if (kit.castArms === 'both') { raiseRight(k); raiseLeft(k); T.lean += 0.18 * k; }
      else if (kit.castArms === 'left') { raiseLeft(k); sag(-0.5 * k, -0.1, T.armRu); T.lean += 0.3 * k; }
      else if (kit.castArms === 'right') { raiseRight(k); sag(-0.4 * k, 0.1, T.armLu); T.lean += 0.15 * k; }
      else { sag(2.7 * k, -0.05, T.armRu); sag(2.9 * k, -0.05, T.armRl); T.lean -= 0.1 * k; }
    } else if (act === HA_ACT.castDef) {
      const k = Math.min(1, a / 0.1);
      if (kit.guard === 'fists') { sag(0.9 * k, -0.1, T.armRu); sag(2.3 * k, -0.1, T.armRl); sag(0.9 * k, 0.1, T.armLu); sag(2.3 * k, 0.1, T.armLl); }
      else if (kit.guard === 'shield') { sag(1.3 * k, 0.15, T.armLu); sag(1.5 * k, 0.1, T.armLl); sag(0.6 * k, -0.1, T.armRu); sag(1.9 * k, -0.1, T.armRl); T.lean += 0.1 * k; }
      else if (kit.guard === 'cross') { sag(1.0 * k, -0.35, T.armRu); sag(2.0 * k, 0.5, T.armRl); sag(1.0 * k, 0.35, T.armLu); sag(2.0 * k, -0.5, T.armLl); }
      else { T.lean -= 0.2 * k; sag(0.4 * k, 0.5, T.armLu); sag(0.5 * k, 0.6, T.armLl); sag(0.4 * k, -0.5, T.armRu); sag(0.5 * k, -0.6, T.armRl); }
    } else if (act === HA_ACT.castMove) {
      const k = Math.min(1, a / 0.1);
      T.lean += 0.5 * k;
      sag(-0.9 * k, 0.1, T.armLu); sag(-0.8 * k, 0.1, T.armLl); sag(-0.9 * k, -0.1, T.armRu); sag(-0.8 * k, -0.1, T.armRl);
      sag(0.5 * k, 0.04, T.legLu); sag(-0.4 * k, 0.04, T.legLl);
    } else if (act === HA_ACT.ult) {
      // cada herói tem a própria pose de Ultimate
      const k = Math.min(1, a / 0.25);
      if (this.kind === 'armadura') {
        // paira no ar, de braços abertos, e dispara o feixe do peito
        T.lift = 0.45 * k;
        sag(0.15, 0.95 * k + 0.1, T.armLu); sag(0.1, 1.0 * k + 0.1, T.armLl); sag(0.15, -0.95 * k - 0.1, T.armRu); sag(0.1, -1.0 * k - 0.1, T.armRl);
        sag(-0.15, 0.12, T.legLu); sag(-0.2, 0.12, T.legLl); sag(-0.15, -0.12, T.legRu); sag(-0.2, -0.12, T.legRl);
        T.lean = -0.08 * k;
      } else if (this.kind === 'tecelao') {
        // agacha e abre os braços e as pernas como uma estrela antes da explosão de teia
        const crouch = a < 0.35 ? a / 0.35 : Math.max(0, 1 - (a - 0.35) / 0.2);
        T.sink = 0.28 * crouch;
        sag(0.9 * crouch, 0.3, T.legLu); sag(-0.8 * crouch, 0.3, T.legLl); sag(0.9 * crouch, -0.3, T.legRu); sag(-0.8 * crouch, -0.3, T.legRl);
        const o = a < 0.35 ? 0.25 : 1;
        T.armLu.set(0.8 * o, 0.55 * o - 0.8 * (1 - o), 0.1).normalize(); T.armLl.copy(T.armLu);
        T.armRu.set(-0.8 * o, 0.55 * o - 0.8 * (1 - o), 0.1).normalize(); T.armRl.copy(T.armRu);
        T.lean = 0.2 * crouch;
      } else if (this.kind === 'bastiao') {
        // ergue o escudo e o braço, depois desaba no chão
        const slam = a > 0.35;
        sag(slam ? 0.6 : 2.9, 0.05, T.armLu); sag(slam ? 0.9 : 3.0, 0.05, T.armLl);
        sag(slam ? 0.5 : 2.8, -0.05, T.armRu); sag(slam ? 0.7 : 2.9, -0.05, T.armRl);
        T.lean = slam ? 0.55 : -0.15;
        T.sink = slam ? 0.18 : 0;
        if (slam) { sag(0.7, 0.1, T.legLu); sag(-0.6, 0.1, T.legLl); sag(0.4, -0.1, T.legRu); sag(-0.4, -0.1, T.legRl); }
      } else {
        // levanta o martelo aos céus e desaba com ele
        const slam = a > 0.6;
        T.lift = slam ? 0 : 0.2 * k;
        sag(slam ? 0.8 : 2.9, 0.05, T.armRu); sag(slam ? 1.0 : 3.0, 0.05, T.armRl);
        sag(slam ? 0.8 : 2.6, 0.1, T.armLu); sag(slam ? 1.0 : 2.7, 0.1, T.armLl);
        T.lean = slam ? 0.6 : -0.25;
        T.sink = slam ? 0.2 : 0;
      }
    } else if (act === HA_ACT.stun) {
      T.lean = 0.35; sag(0.2, 0.2, T.armLu); sag(0.3, 0.2, T.armLl); sag(0.2, -0.2, T.armRu); sag(0.3, -0.2, T.armRl);
      T.sink = 0.05;
    } else if (act === HA_ACT.hurt) {
      const k = Math.sin(Math.min(1, a / 0.25) * Math.PI);
      T.lean = -0.35 * k;
      sag(1.0 * k, 0.5, T.armLu); sag(1.2 * k, 0.5, T.armLl); sag(1.0 * k, -0.5, T.armRu); sag(1.2 * k, -0.5, T.armRl);
    }
    T.pitch = 0;
    if (!i.grounded && act !== HA_ACT.dead) T.pitch = this.airPitch(i);
    return T;
  }

  private airPose(T: Pose, i: RigIn): void {
    const rising = i.vy > 0.5;
    if (this.kind === 'armadura') {
      // voo: corpo reto inclinado para a frente, braços para trás, pernas juntas (jatos nas mãos e nos pés)
      sag(-0.5, 0.06, T.armLu); sag(-0.45, 0.06, T.armLl); sag(-0.5, -0.06, T.armRu); sag(-0.45, -0.06, T.armRl);
      sag(-0.2, 0.03, T.legLu); sag(-0.25, 0.03, T.legLl); sag(-0.2, -0.03, T.legRu); sag(-0.25, -0.03, T.legRl);
      T.lean = 0.1;
    } else if (this.kind === 'estrondo') {
      // voando com o martelo: um punho para a frente
      sag(2.7, -0.05, T.armRu); sag(2.8, -0.05, T.armRl); sag(-0.2, 0.3, T.armLu); sag(-0.1, 0.3, T.armLl);
      sag(0.5, 0.04, T.legLu); sag(-0.3, 0.04, T.legLl); sag(-0.2, -0.04, T.legRu); sag(-0.5, -0.04, T.legRl);
      T.lean = 0.15;
    } else {
      // pulo: joelhos dobrados, braços abertos
      const tuck = rising ? 0.5 : 0.3;
      sag(0.9 * tuck + 0.2, 0.04, T.legLu); sag(-0.9 * tuck, 0.04, T.legLl); sag(0.3 * tuck, -0.04, T.legRu); sag(-0.6 * tuck, -0.04, T.legRl);
      sag(0.2, 0.7, T.armLu); sag(0.3, 0.6, T.armLl); sag(0.2, -0.7, T.armRu); sag(0.3, -0.6, T.armRl);
      T.lean = rising ? 0.05 : 0.15;
    }
  }

  private airPitch(i: RigIn): number {
    return this.kind === 'armadura' || this.kind === 'estrondo' ? Math.min(0.9, 0.25 + Math.hypot(i.speed, i.vy) * 0.06) : 0;
  }

  /** O escudo/martelo foi arremessado: some da mão por `sec` segundos (até voltar). */
  thrown(sec: number): void { this.hideProps = sec; }

  /** Clarão branco no corpo quando toma dano (some em ~0,2 s). */
  flash(): void {
    this.flashK = 1;
    this.freeze = 0.07; // pausa curta no golpe: dá peso ao acerto
  }

  faceCamera(cam: THREE.Camera): void {
    this.bar.quaternion.copy(cam.quaternion).premultiply(this.root.quaternion.clone().invert());
  }

  update(dt: number, i: RigIn): void {
    this.freeze = Math.max(0, this.freeze - dt);
    const mdt = this.freeze > 0 ? 0 : dt;
    this.t += mdt;
    if (i.act !== this.lastAct) {
      this.actT = 0;
      if (i.act === HA_ACT.punch) this.punchSide = -this.punchSide;
      this.lastAct = i.act;
    }
    this.actT += mdt;
    const T = this.target(i, mdt);
    const P = this.pose;
    const fast = i.act === HA_ACT.punch || i.act === HA_ACT.cast || i.act === HA_ACT.castDef || i.act === HA_ACT.castMove || i.act === HA_ACT.hurt || i.act === HA_ACT.ult;
    const rate = fast ? 26 : 12;
    for (const k of POSE_KEYS) {
      const p = P[k], t = T[k];
      p.x = damp(p.x, t.x, mdt, rate); p.y = damp(p.y, t.y, mdt, rate); p.z = damp(p.z, t.z, mdt, rate);
      p.normalize();
    }
    P.lean = damp(P.lean, T.lean, mdt, rate);
    P.pitch = damp(P.pitch, T.pitch, mdt, 8);
    P.sink = damp(P.sink, T.sink, mdt, 8);
    P.lift = damp(P.lift, T.lift, mdt, 10);

    // morte: cai de costas e fica no chão
    const isDead = i.act === HA_ACT.dead;
    this.dead = damp(this.dead, isDead ? 1 : 0, dt, isDead ? 7 : 20);
    this.pivot.rotation.x = P.pitch - this.dead * Math.PI * 0.5;
    this.pivot.position.y = 0.9 - this.dead * 0.62 - P.sink + P.lift;
    this.applyPose(mdt);

    // peças que reagem: escudo e martelo
    this.hideProps = Math.max(0, this.hideProps - dt);
    this.props.update(mdt, this.t, i, { act: i.act, dead: isDead, hide: this.hideProps > 0 });

    const moving = i.act === HA_ACT.castMove || (!i.grounded && i.vy > -2);
    this.jetK += ((moving ? 1 : 0) - this.jetK) * (1 - Math.exp(-14 * dt));
    this.props.jets(Math.max(0.001, this.jetK * (0.85 + Math.random() * 0.3)), i.grounded && i.act !== HA_ACT.castMove ? 0.18 : 1);

    for (const c of this.cloths) c.update(mdt === 0 ? 0.0001 : dt);
    this.pulse += dt * 3;
    this.props.glow(1.3 + Math.sin(this.pulse) * 0.5);

    const f = Math.min(Math.max(i.hp, 0), 1);
    this.shown += (f - this.shown) * (1 - Math.exp(-10 * dt));
    this.barFill.scale.x = Math.max(this.shown, 0.001);
    this.barFill.position.x = -0.43 * (1 - this.shown);
    (this.barFill.material as THREE.MeshBasicMaterial).color.setHex(f > 0.5 ? 0x4cd964 : f > 0.25 ? 0xffd23f : 0xd0342c);
    this.bar.visible = this.barOn && !isDead;
    this.flashK = Math.max(0, this.flashK - dt * 5);
    const fk = this.flashK * this.flashK * 0.9;
    for (const m of this.mats) m.emissive.setRGB(fk, fk, fk);
    void HA_CAST_ANIM;
  }

  dispose(): void {
    this.cloths.forEach((c) => c.dispose());
    this.props.dispose();
    this.owned.forEach((o) => o.dispose());
  }
}
