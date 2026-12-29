import * as THREE from 'three';
import { HA_ACT, HA_COMBAT, HA_BODY, type HaAct } from '@nocap/games/heroarena';

/** Qualquer coisa que a cena possa desenhar como herói: o `HeroRig` (cubos, provisório) ou o `HeroModel` (.glb). */
export interface HeroAvatar {
  readonly root: THREE.Group;
  update(dt: number, i: RigIn): void;
  /** Clarão ao tomar dano (só o modelo de verdade usa). */
  flash?(): void;
  /** Arma arremessada (escudo, martelo): some da mão por alguns segundos. */
  thrown?(sec: number): void;
  faceCamera(cam: THREE.Camera): void;
  dispose(): void;
}

/** O que a animação precisa saber de um herói a cada quadro. */
export interface RigIn {
  /** Velocidade horizontal (m/s) e vertical. */
  speed: number;
  vy: number;
  grounded: boolean;
  act: HaAct;
  /** Fração de vida (0 a 1). */
  hp: number;
}

const TICK = 1 / 60;
const PUNCH_WIND = HA_COMBAT.punchWindup * TICK;
const PUNCH_LEN = HA_COMBAT.punchAnim * TICK;
const damp = (cur: number, target: number, dt: number, rate = 18) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

/** Uma junta: um grupo que gira no ponto onde o osso nasce (ombro, quadril, joelho...). */
function joint(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function part(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

/**
 * Herói articulado (spec 093, fase 2): um esqueleto de juntas (quadril, tronco, cabeça, ombros, cotovelos, quadris,
 * joelhos) com peças de armadura nos ossos, e animação por código: parado, correndo (ciclo de passos que acompanha a
 * velocidade), subindo, caindo, soco, dano e queda. É provisório e original; a troca por um modelo .glb com
 * esqueleto de verdade só mexe neste arquivo (a interface `RigIn` continua a mesma).
 *
 * O herói olha para -Z; `root` fica nos pés e quem usa gira `root.rotation.y` para o yaw.
 */
export class HeroRig implements HeroAvatar {
  readonly root = new THREE.Group();
  private readonly lean = new THREE.Group();
  private readonly hips: THREE.Group;
  private readonly torso: THREE.Group;
  private readonly head: THREE.Group;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private readonly foreL: THREE.Group;
  private readonly foreR: THREE.Group;
  private readonly legL: THREE.Group;
  private readonly legR: THREE.Group;
  private readonly shinL: THREE.Group;
  private readonly shinR: THREE.Group;
  private readonly bar: THREE.Group;
  private readonly barFill: THREE.Mesh;
  private readonly mats: THREE.Material[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];
  private phase = 0;
  private lastAct: HaAct = HA_ACT.none;
  private actAge = 0;
  private fall = 0;
  private breathe = Math.random() * 6;
  private shown = 1;

  constructor(color: number) {
    const armor = this.mat(new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.7 }));
    const dark = this.mat(new THREE.MeshStandardMaterial({ color: 0x1b1f2a, roughness: 0.6, metalness: 0.4 }));
    const glow = this.mat(new THREE.MeshStandardMaterial({ color: 0xfff1b0, emissive: 0xffd23f, emissiveIntensity: 1.6 }));
    const box = (w: number, h: number, d: number) => this.geo(new THREE.BoxGeometry(w, h, d));

    this.root.add(this.lean);
    this.hips = joint(this.lean, 0, 0.95, 0);
    part(this.hips, box(0.46, 0.22, 0.28), dark, 0, 0, 0);

    this.torso = joint(this.hips, 0, 0.1, 0);
    part(this.torso, box(0.56, 0.55, 0.32), armor, 0, 0.3, 0);
    part(this.torso, box(0.2, 0.2, 0.05), glow, 0, 0.36, -0.17); // reator no peito: lê a direção do herói
    part(this.torso, box(0.62, 0.14, 0.36), dark, 0, 0.58, 0);

    this.head = joint(this.torso, 0, 0.66, 0);
    part(this.head, this.geo(new THREE.SphereGeometry(0.17, 20, 14)), armor, 0, 0.14, 0);
    part(this.head, box(0.22, 0.05, 0.04), glow, 0, 0.16, -0.16); // visor

    const arm = (side: 1 | -1) => {
      const up = joint(this.torso, side * 0.37, 0.56, 0);
      part(up, this.geo(new THREE.SphereGeometry(0.11, 12, 10)), armor, 0, 0, 0);
      part(up, box(0.14, 0.3, 0.14), armor, 0, -0.17, 0);
      const fore = joint(up, 0, -0.34, 0);
      part(fore, box(0.12, 0.28, 0.12), dark, 0, -0.14, 0);
      part(fore, this.geo(new THREE.SphereGeometry(0.1, 12, 10)), armor, 0, -0.3, 0); // punho
      return { up, fore };
    };
    const aL = arm(-1);
    const aR = arm(1);
    this.armL = aL.up; this.foreL = aL.fore;
    this.armR = aR.up; this.foreR = aR.fore;

    const leg = (side: 1 | -1) => {
      const up = joint(this.hips, side * 0.14, -0.08, 0);
      part(up, box(0.19, 0.4, 0.2), dark, 0, -0.2, 0);
      const shin = joint(up, 0, -0.42, 0);
      part(shin, box(0.17, 0.4, 0.18), armor, 0, -0.2, 0);
      part(shin, box(0.2, 0.1, 0.32), dark, 0, -0.43, -0.05); // bota
      return { up, shin };
    };
    const lL = leg(-1);
    const lR = leg(1);
    this.legL = lL.up; this.shinL = lL.shin;
    this.legR = lR.up; this.shinR = lR.shin;

    // barra de vida sobre a cabeça (sempre de frente para a câmera: ver `faceCamera`)
    this.bar = new THREE.Group();
    this.bar.position.y = 2.15;
    const back = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(0.9, 0.1)), this.mat(new THREE.MeshBasicMaterial({ color: 0x111111, depthTest: false })));
    this.barFill = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(0.86, 0.06)), this.mat(new THREE.MeshBasicMaterial({ color: 0x4cd964, depthTest: false })));
    this.barFill.position.z = 0.001;
    back.renderOrder = 10;
    this.barFill.renderOrder = 11;
    this.bar.add(back, this.barFill);
    this.root.add(this.bar);
  }

  private mat<T extends THREE.Material>(m: T): T { this.mats.push(m); return m; }
  private geo<T extends THREE.BufferGeometry>(g: T): T { this.geos.push(g); return g; }

  faceCamera(cam: THREE.Camera): void {
    this.bar.quaternion.copy(cam.quaternion);
    // o root gira com o yaw: desfaz para a barra não girar junto
    const inv = this.root.quaternion.clone().invert();
    this.bar.quaternion.premultiply(inv);
  }

  /** Avança a animação `dt` segundos. */
  update(dt: number, i: RigIn): void {
    if (i.act !== this.lastAct) {
      this.lastAct = i.act;
      this.actAge = 0;
    } else this.actAge += dt;

    const run = Math.min(i.speed / HA_BODY.run, 1.2);
    const air = !i.grounded;
    const dead = i.act === HA_ACT.dead;
    this.phase += dt * (3 + i.speed * 1.35);
    this.breathe += dt * 2;
    const sw = Math.sin(this.phase);
    const cw = Math.cos(this.phase);

    // alvo de cada junta (radianos; x positivo balança para a frente)
    let legL = sw * 0.95 * run, legR = -sw * 0.95 * run;
    let shinL = -Math.max(0, cw) * 1.1 * run, shinR = -Math.max(0, -cw) * 1.1 * run;
    let armL = -sw * 0.8 * run, armR = sw * 0.8 * run;
    let foreL = -0.25 - 0.5 * run, foreR = -0.25 - 0.5 * run;
    let torsoX = 0.12 * run, torsoY = 0, headX = 0, hipsY = 0.95 + Math.abs(sw) * 0.04 * run, leanX = 0;

    if (run < 0.05) { // parado: respira
      const b = Math.sin(this.breathe);
      armL = 0.05 + b * 0.03; armR = 0.05 - b * 0.03;
      foreL = foreR = -0.15;
      hipsY = 0.95 + b * 0.008;
    }
    if (air) {
      const rising = i.vy > 0.5;
      legL = rising ? 0.55 : 0.25; legR = rising ? -0.3 : -0.1;
      shinL = rising ? -0.9 : -0.35; shinR = rising ? -0.4 : -0.15;
      armL = armR = rising ? 2.3 : 1.0;
      foreL = foreR = -0.2;
      torsoX = rising ? -0.05 : 0.18;
    }
    if (i.act === HA_ACT.punch || i.act === HA_ACT.cast || i.act === HA_ACT.castDef || i.act === HA_ACT.castMove) {
      const t = this.actAge;
      const wind = Math.min(t / PUNCH_WIND, 1);
      const strike = Math.min(Math.max((t - PUNCH_WIND) / 0.06, 0), 1);
      const back = Math.min(Math.max((t - PUNCH_WIND - 0.1) / (PUNCH_LEN - PUNCH_WIND - 0.1), 0), 1);
      const k = (1 - back) * (wind < 1 ? wind : 1);
      armR = wind < 1 ? -0.9 * wind : -0.9 + (1.5 + 0.9) * strike;
      armR = armR * (1 - back) + 0.05 * back;
      foreR = wind < 1 ? -1.6 * wind : -1.6 + 1.5 * strike;
      foreR *= 1 - back;
      armL = -0.5 * k;
      torsoY = (wind < 1 ? -0.55 * wind : -0.55 + 1.1 * strike) * (1 - back);
      torsoX = 0.15 * k;
    }
    if (i.act === HA_ACT.hurt) {
      const k = Math.max(0, 1 - this.actAge / (HA_COMBAT.hurtAnim * TICK));
      torsoX = -0.45 * k; headX = -0.3 * k;
      armL = armR = 0.6 * k;
    }
    this.fall = damp(this.fall, dead ? 1 : 0, dt, dead ? 7 : 5);
    leanX = this.fall * 1.45;

    const d = (cur: number, to: number) => damp(cur, to, dt);
    this.legL.rotation.x = d(this.legL.rotation.x, legL);
    this.legR.rotation.x = d(this.legR.rotation.x, legR);
    this.shinL.rotation.x = d(this.shinL.rotation.x, shinL);
    this.shinR.rotation.x = d(this.shinR.rotation.x, shinR);
    this.armL.rotation.x = d(this.armL.rotation.x, armL);
    this.armR.rotation.x = d(this.armR.rotation.x, armR);
    this.foreL.rotation.x = d(this.foreL.rotation.x, foreL);
    this.foreR.rotation.x = d(this.foreR.rotation.x, foreR);
    this.torso.rotation.x = d(this.torso.rotation.x, torsoX);
    this.torso.rotation.y = d(this.torso.rotation.y, torsoY);
    this.head.rotation.x = d(this.head.rotation.x, headX);
    this.hips.position.y = d(this.hips.position.y, hipsY);
    this.lean.rotation.x = leanX;
    this.lean.position.y = this.fall * 0.2;

    // barra de vida
    const f = Math.min(Math.max(i.hp, 0), 1);
    this.shown = damp(this.shown, f, dt, 10);
    this.barFill.scale.x = Math.max(this.shown, 0.001);
    this.barFill.position.x = -0.43 * (1 - this.shown);
    (this.barFill.material as THREE.MeshBasicMaterial).color.setHex(f > 0.5 ? 0x4cd964 : f > 0.25 ? 0xffd23f : 0xd0342c);
    this.bar.visible = false; // o HUD desenha a placa em HTML
  }

  dispose(): void {
    this.geos.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
  }
}
