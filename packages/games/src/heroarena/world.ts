import RAPIER from '@dimforge/rapier3d-compat';
import { HA_BODY, HA_CENTER_Y, HA_DT } from './constants';

/**
 * Rapier é WebAssembly: precisa iniciar uma vez por processo (servidor e aparelho).
 * Chame antes de criar o primeiro `HaWorld`; chamar de novo devolve a mesma promessa.
 */
let ready: Promise<void> | null = null;
export function haInit(): Promise<void> {
  return (ready ??= RAPIER.init());
}

export interface HaVec { x: number; y: number; z: number }
export interface HaQuat { x: number; y: number; z: number; w: number }

/** Entrada de um tick. `mx` é para o lado direito (+1), `mz` para a frente (+1), `yaw` em radianos. */
export interface HaInput {
  seq: number;
  mx: number;
  mz: number;
  yaw: number;
  jump: boolean;
  /** Soco apertado neste tick (o servidor decide se acerta; não entra na previsão do movimento). */
  atk?: boolean;
  /** Poder pedido neste tick: 1 = Q (dano), 2 = E (defesa), 3 = Shift (movimento), 4 = R (Ultimate), 5 = V ou botão direito (poder especial) (0 ou ausente = nenhum). */
  ab?: number;
  /** Só no treino: troca de herói na hora (0 a 3). */
  kit?: number;
}

/** O que define um herói no mundo: com isto o servidor e a previsão do aparelho voltam ao mesmo ponto. */
export interface HaPlayerState {
  /** Posição dos pés. */
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number;
  grounded: boolean;
}

export interface HaPropState {
  id: number;
  x: number; y: number; z: number;
  qx: number; qy: number; qz: number; qw: number;
}

export interface HaSnapshot {
  tick: number;
  players: Array<HaPlayerState & { id: number }>;
  props: HaPropState[];
}

interface Player {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  st: HaPlayerState;
  /** Multiplica a corrida (classe do herói). Servidor e previsão têm que usar o mesmo valor. */
  speed: number;
}

export interface HaWorldOptions {
  /**
   * Mundo só de leitura da previsão do aparelho: sem corpos dinâmicos, o herói é teletransportado
   * para onde o controlador mandou e não precisa de `step()`.
   */
  direct?: boolean;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const approach = (v: number, target: number, delta: number) =>
  v < target ? Math.min(v + delta, target) : Math.max(v - delta, target);

/**
 * Mundo da arena de heróis. Puro (sem DOM, sem Node): o servidor Colyseus e o navegador rodam este mesmo código.
 *
 * Duas partes de propósito separadas:
 *  - heróis: controlador de personagem cinemático do Rapier (anda, sobe degrau e rampa, desliza na parede). Estado
 *    pequeno e explícito (`HaPlayerState`), por isso dá para prever no aparelho e corrigir pelo servidor.
 *  - coisas (carros, caixas): corpos rígidos dinâmicos. Só o servidor as simula; o aparelho interpola.
 */
export class HaWorld {
  readonly world: RAPIER.World;
  private readonly ctl: RAPIER.KinematicCharacterController;
  private readonly players = new Map<number, Player>();
  private readonly props = new Map<number, RAPIER.RigidBody>();
  private readonly direct: boolean;
  tick = 0;

  constructor(opts: HaWorldOptions = {}) {
    this.direct = !!opts.direct;
    this.world = new RAPIER.World({ x: 0, y: -HA_BODY.gravity, z: 0 });
    this.world.timestep = HA_DT;
    this.ctl = this.world.createCharacterController(0.02);
    this.ctl.setUp({ x: 0, y: 1, z: 0 });
    this.ctl.setSlideEnabled(true);
    this.ctl.setMaxSlopeClimbAngle((HA_BODY.slopeDeg * Math.PI) / 180);
    this.ctl.setMinSlopeSlideAngle((HA_BODY.slopeDeg * Math.PI) / 180 + 0.05);
    this.ctl.enableAutostep(HA_BODY.stepUp, HA_BODY.stepWidth, false);
    this.ctl.enableSnapToGround(HA_BODY.snap);
    // Sem isto o herói atravessa a caixa sem empurrar; com isto o controlador devolve impulso à caixa.
    this.ctl.setApplyImpulsesToDynamicBodies(!this.direct);
    this.ctl.setCharacterMass(80);
  }

  // ---- cenário ----

  /** Caixa fixa (chão, parede, prédio, rampa). `half` são as meias medidas; `rot` opcional. */
  addStaticBox(center: HaVec, half: HaVec, rot?: HaQuat): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(center.x, center.y, center.z);
    if (rot) desc.setRotation(rot);
    return this.world.createCollider(desc);
  }

  /** Coisa que se empurra e arremessa. Só o servidor chama (no mundo `direct` não existe dinâmica). */
  addProp(id: number, center: HaVec, half: HaVec, density = 1): void {
    if (this.direct) throw new Error('mundo direct não tem corpos dinâmicos');
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(center.x, center.y, center.z).setCanSleep(true));
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setDensity(density).setFriction(0.8).setRestitution(0.15),
      body,
    );
    this.props.set(id, body);
  }

  // ---- heróis ----

  addPlayer(id: number, feet: HaVec, yaw = 0): void {
    if (this.players.has(id)) throw new Error(`herói ${id} já existe`);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(feet.x, feet.y + HA_CENTER_Y, feet.z),
    );
    const collider = this.world.createCollider(RAPIER.ColliderDesc.capsule(HA_BODY.halfHeight, HA_BODY.radius), body);
    const st: HaPlayerState = { x: feet.x, y: feet.y, z: feet.z, vx: 0, vy: 0, vz: 0, yaw, grounded: false };
    this.players.set(id, { body, collider, st, speed: 1 });
    this.sync();
  }

  /** Velocidade da classe (1 = normal). */
  setSpeed(id: number, k: number): void {
    const p = this.players.get(id);
    if (p) p.speed = k > 0 && Number.isFinite(k) ? k : 1;
  }

  removePlayer(id: number): void {
    const p = this.players.get(id);
    if (!p) return;
    this.world.removeRigidBody(p.body);
    this.players.delete(id);
  }

  hasPlayer(id: number): boolean { return this.players.has(id); }
  playerIds(): number[] { return [...this.players.keys()]; }

  /** Cópia do estado (quem recebe pode guardar sem medo de ele mudar). */
  playerState(id: number): HaPlayerState | null {
    const p = this.players.get(id);
    return p ? { ...p.st } : null;
  }

  /** Volta o herói a um estado (correção do servidor na previsão do aparelho). */
  setPlayerState(id: number, st: HaPlayerState): void {
    const p = this.players.get(id);
    if (!p) return;
    p.st = { ...st };
    p.body.setTranslation({ x: st.x, y: st.y + HA_CENTER_Y, z: st.z }, true);
    p.body.setNextKinematicTranslation({ x: st.x, y: st.y + HA_CENTER_Y, z: st.z });
    this.sync();
  }

  /** Empurrão de fora (soco, explosão): soma na velocidade e tira o herói do chão se for para cima. */
  knock(id: number, dv: HaVec): void {
    const p = this.players.get(id);
    if (!p) return;
    p.st.vx += dv.x; p.st.vy += dv.y; p.st.vz += dv.z;
    if (dv.y > 0) p.st.grounded = false;
  }

  /**
   * Um tick de um herói. Chame uma vez por herói e depois `step()` (servidor) — ou só isto, no mundo `direct`.
   * O mesmo código roda no servidor e na previsão do aparelho: é isso que mantém os dois de acordo.
   */
  movePlayer(id: number, input: HaInput): void {
    const p = this.players.get(id);
    if (!p) return;
    const s = p.st;

    // Entrada vinda da rede nunca é confiável: limita ao círculo unitário e descarta lixo.
    let mx = Number.isFinite(input.mx) ? clamp(input.mx, -1, 1) : 0;
    let mz = Number.isFinite(input.mz) ? clamp(input.mz, -1, 1) : 0;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    s.yaw = Number.isFinite(input.yaw) ? input.yaw : s.yaw;

    // Frente do herói com yaw 0 é -Z (como a câmera do Three); direita é +X.
    const sin = Math.sin(s.yaw);
    const cos = Math.cos(s.yaw);
    const wx = (mx * cos - mz * sin) * HA_BODY.run * p.speed;
    const wz = (-mx * sin - mz * cos) * HA_BODY.run * p.speed;
    const a = (s.grounded ? HA_BODY.groundAccel : HA_BODY.airAccel) * HA_DT;
    s.vx = approach(s.vx, wx, a);
    s.vz = approach(s.vz, wz, a);

    if (s.grounded) s.vy = input.jump ? HA_BODY.jump : 0;
    s.vy = Math.max(s.vy - HA_BODY.gravity * HA_DT, -HA_BODY.maxFall);

    // No chão não empurra para baixo: o encaixe no chão do controlador já cola o herói, e a gravidade de um tick contra o
    // chão deixava o pé a ~2 cm do piso, num ponto em que um milímetro de diferença travava o passo inteiro.
    const stuck = s.grounded && !input.jump;
    const want = { x: s.vx * HA_DT, y: stuck ? 0 : s.vy * HA_DT, z: s.vz * HA_DT };
    this.ctl.computeColliderMovement(p.collider, want);
    const m = this.ctl.computedMovement();

    // Bateu: a velocidade que sobrou é a que o controlador deixou andar, senão o herói "acumula" contra a parede.
    // Só conta como parede se perdeu uma parte relevante do passo: o encaixe no chão mexe milímetros em x/z, e tratar isso
    // como batida zerava a velocidade em campo aberto (e fazia o servidor e a previsão divergirem por 1 mm de arredondamento).
    const wantLen = Math.hypot(want.x, want.z);
    if (wantLen > 1e-6 && Math.hypot(m.x, m.z) < wantLen * 0.9) {
      s.vx = m.x / HA_DT;
      s.vz = m.z / HA_DT;
    }
    s.grounded = this.ctl.computedGrounded() && s.vy <= 0;
    if (s.grounded) s.vy = 0;
    else if (want.y > 0 && m.y < want.y - 1e-4) s.vy = 0; // bateu a cabeça

    s.x += m.x; s.y += m.y; s.z += m.z;
    // Teletransporta o corpo já agora (e não só no próximo `step`): assim uma segunda entrada no mesmo tick (recuperar
    // o tempo de uma pausa de rede) parte da posição certa do colisor. O controlador devolve o impulso nas coisas.
    const next = { x: s.x, y: s.y + HA_CENTER_Y, z: s.z };
    p.body.setNextKinematicTranslation(next);
    p.body.setTranslation(next, true);
    if (this.direct) this.sync();
    else this.world.propagateModifiedBodyPositionsToColliders();
  }

  /** Avança a física (coisas dinâmicas e os heróis já movidos). Só o servidor. */
  step(): void {
    this.world.step();
    this.tick++;
    // A posição do herói NÃO é relida do Rapier: o Rapier guarda em f32 e o aparelho prevê em f64, e a diferença
    // de milésimos vira erro de decímetros quando o herói desliza numa parede. Corpo cinemático também não é
    // empurrado por coisas dinâmicas, então o estado que o controlador calculou é a verdade.
  }

  /** Atualiza posições dos colisores depois de mexer em corpos fora do `step` (teletransporte, previsão). */
  private sync(): void {
    this.world.propagateModifiedBodyPositionsToColliders();
    // No Rapier 0.21 as consultas (raio, controlador) só enxergam o que passou por um `step`. O mundo `direct`
    // não tem outra dinâmica, então um passo vazio por chamada é barato e mantém o cenário consultável.
    if (this.direct) this.world.step();
  }

  // ---- consultas ----

  /** Raio contra o cenário e as coisas (ignora o herói `exclude`). Devolve a distância até o primeiro acerto. */
  rayCast(origin: HaVec, dir: HaVec, maxDist: number, exclude?: number): number | null {
    const p = exclude === undefined ? undefined : this.players.get(exclude);
    const hit = this.world.castRay(new RAPIER.Ray(origin, dir), maxDist, true, undefined, undefined, p?.collider);
    return hit ? hit.timeOfImpact : null;
  }

  // ---- rede ----

  snapshot(): HaSnapshot {
    const players = [...this.players.entries()].map(([id, p]) => ({ id, ...p.st }));
    const props: HaPropState[] = [];
    for (const [id, b] of this.props) {
      const t = b.translation();
      const r = b.rotation();
      props.push({ id, x: t.x, y: t.y, z: t.z, qx: r.x, qy: r.y, qz: r.z, qw: r.w });
    }
    return { tick: this.tick, players, props };
  }

  free(): void {
    this.world.free();
  }
}
