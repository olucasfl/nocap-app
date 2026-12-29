import * as THREE from 'three';

/** Os 4 heróis originais da Arena (spec 093). O visual de cada um é montado em cima do manequim, preso aos ossos. */
export type HeroKind = 'armadura' | 'tecelao' | 'bastiao' | 'estrondo';
export const HERO_KINDS: HeroKind[] = ['armadura', 'tecelao', 'bastiao', 'estrondo'];
export const HERO_NAMES: Record<HeroKind, string> = { armadura: 'Armadura', tecelao: 'Tecelão', bastiao: 'Bastião', estrondo: 'Estrondo' };
/** Herói de cada vaga da sala, vindo do servidor (a escolha no hangar). Sem entrada vale a vaga mod 4 (treino e testes). */
const slotKits = new Map<number, number>();
export const setSlotKits = (roster: Array<{ slot: number; kit: number }>): void => {
  slotKits.clear();
  for (const r of roster) slotKits.set(r.slot, r.kit);
};
export const kitOfSlot = (slot: number): number => slotKits.get(slot) ?? slot % HERO_KINDS.length;
export const heroKindOf = (slot: number): HeroKind => HERO_KINDS[kitOfSlot(slot)]!;

interface Palette {
  /** Corpo do manequim (traje). */
  suit: number;
  /** Placas de armadura. */
  plate: number;
  /** Detalhes (frisos, fivelas). */
  trim: number;
  /** Luz que pulsa (reator, visor, raios). */
  glow: number;
}

const PALETTE: Record<HeroKind, Palette> = {
  // Armadura: carmesim e dourado, reator ciano
  armadura: { suit: 0x7d0e1a, plate: 0xd8a526, trim: 0xf2c94c, glow: 0x4fe6ff },
  // Tecelão: vermelho e azul-marinho, lentes brancas
  tecelao: { suit: 0xc4122a, plate: 0x0b1a4a, trim: 0xf2f2f2, glow: 0xffffff },
  // Bastião: azul, branco e vermelho, estrela no peito
  bastiao: { suit: 0x16377f, plate: 0xe9edf5, trim: 0xd1202f, glow: 0xfff3c4 },
  // Estrondo: armadura escura, capa vermelha, brilho elétrico azul
  estrondo: { suit: 0x1c1f2b, plate: 0x8f9bb0, trim: 0xc7202c, glow: 0x6fb8ff },
};
export const heroSuitColor = (k: HeroKind): number => PALETTE[k].suit;
export const heroGlowColor = (k: HeroKind): number => PALETTE[k].glow;
export const heroTrimColor = (k: HeroKind): number => PALETTE[k].trim;

export interface Gear {
  /** Materiais que pulsam (brilho). */
  glow: THREE.MeshStandardMaterial[];
  /** Chamas dos jatos nas botas (só a Armadura): a cena liga e desliga pelo tamanho. */
  jets: THREE.Mesh[];
  /** Geometrias e materiais criados aqui, para liberar junto com o herói. */
  owned: Array<THREE.BufferGeometry | THREE.Material>;
}

/**
 * Veste o manequim (na pose de ligação, antes de escalar): cada peça é desenhada em eixos do personagem
 * (x = direita, y = cima, z = frente), colocada pela posição dos ossos e então presa ao osso com `attach`, que guarda a
 * posição no mundo. Assim não importa como cada osso está orientado dentro do arquivo.
 */
export function dressHero(model: THREE.Object3D, kind: HeroKind): Gear {
  const P = PALETTE[kind];
  const gear: Gear = { glow: [], jets: [], owned: [] };
  model.updateMatrixWorld(true);

  const bone = (n: string) => model.getObjectByName(n) as THREE.Bone;
  const at = (n: string) => new THREE.Vector3().setFromMatrixPosition(bone(n).matrixWorld);
  // frente do personagem: do tornozelo à bola do pé, só na horizontal
  const fwd = at('ball_l').sub(at('foot_l')).setY(0).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  // eixos do personagem: x = lado ESQUERDO dele (up × frente, como no glTF), y = cima, z = frente; é uma base destra
  const rightV = new THREE.Vector3().crossVectors(up, fwd).normalize();
  const basis = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(rightV, up, fwd));

  const geo = <T extends THREE.BufferGeometry>(g: T): T => { gear.owned.push(g); return g; };
  const mat = (color: number, o: { metal?: number; rough?: number; emissive?: number; glow?: boolean } = {}) => {
    const m = new THREE.MeshPhysicalMaterial({
      color, metalness: o.metal ?? 0.6, roughness: o.rough ?? 0.35,
      clearcoat: (o.metal ?? 0.6) > 0.5 ? 1 : 0, clearcoatRoughness: 0.12,
      emissive: o.emissive ?? 0, emissiveIntensity: o.emissive ? 3 : 0,
    });
    gear.owned.push(m);
    if (o.glow) gear.glow.push(m);
    return m;
  };
  const plate = mat(P.plate, { metal: 0.92, rough: 0.18 });
  const trim = mat(P.trim, { metal: 0.92, rough: 0.2 });
  const dark = mat(0x12151b, { metal: 0.4, rough: 0.55 });
  const glow = mat(P.glow, { emissive: P.glow, glow: true, metal: 0.1, rough: 0.2 });

  /** Peça em eixos do personagem: `p` é a posição no mundo (pose de ligação), `bn` o osso que a carrega. */
  const put = (bn: string, mesh: THREE.Mesh, p: THREE.Vector3, rot?: THREE.Euler) => {
    mesh.position.copy(p);
    mesh.quaternion.copy(basis);
    if (rot) mesh.quaternion.multiply(new THREE.Quaternion().setFromEuler(rot));
    mesh.castShadow = true;
    model.add(mesh);
    bone(bn).attach(mesh);
    return mesh;
  };
  /** Peça ao longo de um osso de membro: de `a` até `b`, na fração `t`, com o eixo Y apontando de a para b. */
  const along = (bn: string, mesh: THREE.Mesh, a: string, b: string, t: number, off = new THREE.Vector3()) => {
    const A = at(a), B = at(b);
    mesh.position.copy(A).lerp(B, t).add(off);
    mesh.quaternion.setFromUnitVectors(up, B.clone().sub(A).normalize());
    mesh.castShadow = true;
    model.add(mesh);
    bone(bn).attach(mesh);
    return mesh;
  };
  const sphere = (r: number, m: THREE.Material, sx = 1, sy = 1, sz = 1) => {
    const s = new THREE.Mesh(geo(new THREE.SphereGeometry(r, 24, 16)), m);
    s.scale.set(sx, sy, sz);
    return s;
  };
  const capsule = (r: number, len: number, m: THREE.Material) => new THREE.Mesh(geo(new THREE.CapsuleGeometry(r, len, 8, 16)), m);
  const cyl = (rt: number, rb: number, h: number, m: THREE.Material) => new THREE.Mesh(geo(new THREE.CylinderGeometry(rt, rb, h, 28)), m);
  const torus = (R: number, r: number, m: THREE.Material) => new THREE.Mesh(geo(new THREE.TorusGeometry(R, r, 12, 32)), m);
  const cone = (r: number, h: number, m: THREE.Material) => new THREE.Mesh(geo(new THREE.ConeGeometry(r, h, 16)), m);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  /** Deslocamento em eixos do personagem a partir de um osso. */
  const rel = (bn: string, x: number, y: number, z: number) =>
    at(bn).add(rightV.clone().multiplyScalar(x)).add(up.clone().multiplyScalar(y)).add(fwd.clone().multiplyScalar(z));
  const both = (fn: (s: 'l' | 'r', sign: 1 | -1) => void) => { fn('l', 1); fn('r', -1); };

  const head = at('Head');
  const headC = (dy = 0.1, dz = 0.01) => V(head.x, head.y + dy, head.z).add(fwd.clone().multiplyScalar(dz));
  const SHAPE_FLIP = Math.PI / 2; // cilindros e cápsulas nascem em Y; discos de frente precisam girar para olhar em +Z

  if (kind === 'armadura') {
    // capacete liso + viseira que brilha, peitoral com o reator, ombreiras redondas, manoplas e botas
    put('Head', sphere(0.125, plate, 1, 1.08, 1.1), headC(0.1, -0.005));
    put('Head', sphere(0.1, glow, 1.05, 0.28, 0.5), headC(0.115, 0.075));
    put('Head', torus(0.118, 0.012, trim), headC(0.14, 0), new THREE.Euler(SHAPE_FLIP, 0, 0));
    put('spine_03', sphere(0.16, plate, 1.25, 0.9, 0.7), rel('spine_03', 0, 0.03, 0.05));
    
    // núcleo em fenda vertical com duas barras inclinadas (nada de círculo no peito)
    put('spine_03', capsule(0.018, 0.13, glow), rel('spine_03', 0, 0.04, 0.165));
    put('spine_03', capsule(0.012, 0.07, trim), rel('spine_03', 0.05, 0.05, 0.158), new THREE.Euler(0, 0, -0.5));
    put('spine_03', capsule(0.012, 0.07, trim), rel('spine_03', -0.05, 0.05, 0.158), new THREE.Euler(0, 0, 0.5));
    put('pelvis', cyl(0.165, 0.17, 0.06, dark), rel('pelvis', 0, 0.06, 0));
    both((s, k) => {
      put(`clavicle_${s}`, sphere(0.115, plate, 1, 0.8, 1), rel(`upperarm_${s}`, 0.02 * k, 0.05, 0));
      along(`upperarm_${s}`, capsule(0.06, 0.16, plate), `upperarm_${s}`, `lowerarm_${s}`, 0.5);
      along(`lowerarm_${s}`, capsule(0.07, 0.15, plate), `lowerarm_${s}`, `hand_${s}`, 0.5);
      put(`hand_${s}`, cyl(0.035, 0.035, 0.012, glow), rel(`hand_${s}`, 0, -0.045, 0.0), new THREE.Euler(0, 0, 0));
      along(`thigh_${s}`, capsule(0.085, 0.2, plate), `thigh_${s}`, `calf_${s}`, 0.5);
      along(`calf_${s}`, capsule(0.07, 0.2, plate), `calf_${s}`, `foot_${s}`, 0.5);
      put(`foot_${s}`, sphere(0.055, dark, 1, 0.8, 1.9), rel(`foot_${s}`, 0, -0.005, 0.06));
      put(`calf_${s}`, torus(0.075, 0.01, trim), rel(`calf_${s}`, 0, 0.0, 0), new THREE.Euler(SHAPE_FLIP, 0, 0));
      // bocal do jato na sola e a chama (cone para baixo, nasce com tamanho zero)
      put(`foot_${s}`, cyl(0.04, 0.05, 0.03, dark), rel(`foot_${s}`, 0, -0.03, 0.03));
      const flame = put(`foot_${s}`, cone(0.07, 0.42, glow), rel(`foot_${s}`, 0, -0.26, 0.03), new THREE.Euler(Math.PI, 0, 0));
      flame.castShadow = false;
      flame.userData.base = flame.scale.clone(); // a escala que o osso exige; o jato só multiplica por cima
      flame.scale.multiplyScalar(0.001);
      gear.jets.push(flame);
    });
  }

  if (kind === 'tecelao') {
    // capuz justo, óculos largos que brilham, faixas no peito, lançadores nos pulsos, joelheiras
    put('Head', sphere(0.118, plate, 1.02, 1.1, 1.08), headC(0.1, -0.005));
    put('Head', sphere(0.05, glow, 1.15, 0.8, 0.45), headC(0.115, 0.1).add(rightV.clone().multiplyScalar(0.048)));
    put('Head', sphere(0.05, glow, 1.15, 0.8, 0.45), headC(0.115, 0.1).add(rightV.clone().multiplyScalar(-0.048)));
    put('Head', torus(0.112, 0.01, trim), headC(0.115, 0.0), new THREE.Euler(SHAPE_FLIP, 0, 0));
    for (let i = 0; i < 3; i++) put('spine_03', torus(0.15 - i * 0.005, 0.008, trim), rel('spine_03', 0, 0.12 - i * 0.07, 0.01), new THREE.Euler(SHAPE_FLIP, 0, 0));
    put('spine_03', sphere(0.045, glow, 1, 1, 0.5), rel('spine_03', 0, 0.06, 0.15));
    put('pelvis', cyl(0.165, 0.17, 0.05, trim), rel('pelvis', 0, 0.05, 0), new THREE.Euler(0, 0, 0));
    both((s) => {
      along(`lowerarm_${s}`, cyl(0.055, 0.05, 0.12, plate), `lowerarm_${s}`, `hand_${s}`, 0.62);
      along(`lowerarm_${s}`, torus(0.058, 0.009, glow), `lowerarm_${s}`, `hand_${s}`, 0.4).rotateX(SHAPE_FLIP);
      along(`upperarm_${s}`, torus(0.06, 0.008, trim), `upperarm_${s}`, `lowerarm_${s}`, 0.3).rotateX(SHAPE_FLIP);
      put(`calf_${s}`, sphere(0.05, plate, 1, 1.1, 0.9), rel(`calf_${s}`, 0, 0.1, 0.06));
      along(`calf_${s}`, torus(0.072, 0.008, trim), `calf_${s}`, `foot_${s}`, 0.75).rotateX(SHAPE_FLIP);
    });
  }

  if (kind === 'bastiao') {
    // elmo com crista, ombreiras largas, cinto, escudo redondo no braço esquerdo
    put('Head', sphere(0.125, plate, 1, 1.05, 1.1), headC(0.105, -0.005));
    put('Head', cyl(0.012, 0.012, 0.2, trim), headC(0.19, 0), new THREE.Euler(SHAPE_FLIP, 0, 0));
    put('Head', sphere(0.04, dark, 2.2, 0.35, 0.3), headC(0.115, 0.115));
    put('spine_03', sphere(0.165, plate, 1.3, 0.92, 0.72), rel('spine_03', 0, 0.03, 0.05));
    // divisa em V no peito (duas barras inclinadas)
    put('spine_03', capsule(0.014, 0.11, trim), rel('spine_03', 0.04, 0.05, 0.145), new THREE.Euler(0, 0, 0.7));
    put('spine_03', capsule(0.014, 0.11, trim), rel('spine_03', -0.04, 0.05, 0.145), new THREE.Euler(0, 0, -0.7));
    put('pelvis', cyl(0.175, 0.18, 0.07, dark), rel('pelvis', 0, 0.05, 0));
    put('pelvis', cyl(0.045, 0.045, 0.02, trim), rel('pelvis', 0, 0.05, 0.18), new THREE.Euler(SHAPE_FLIP, 0, 0));
    both((s) => {
      put(`clavicle_${s}`, sphere(0.13, plate, 1.05, 0.75, 1.05), rel(`upperarm_${s}`, 0, 0.06, 0));
      along(`upperarm_${s}`, capsule(0.065, 0.15, dark), `upperarm_${s}`, `lowerarm_${s}`, 0.5);
      along(`lowerarm_${s}`, capsule(0.065, 0.16, plate), `lowerarm_${s}`, `hand_${s}`, 0.5);
      along(`thigh_${s}`, capsule(0.085, 0.2, dark), `thigh_${s}`, `calf_${s}`, 0.5);
      along(`calf_${s}`, capsule(0.07, 0.2, plate), `calf_${s}`, `foot_${s}`, 0.5);
      put(`calf_${s}`, sphere(0.08, trim, 1, 0.8, 1), rel(`calf_${s}`, 0, 0.12, 0.07));
    });
    // escudo redondo de vibranium nas costas: anéis concêntricos (vermelho, branco, vermelho) e miolo azul com estrela
    const round = (r: number, h: number, m: THREE.Material) => { const c = new THREE.Mesh(geo(new THREE.CylinderGeometry(r, r, h, 56)), m); c.rotation.x = Math.PI / 2; return c; };
    const red = mat(0xc4202d, { metal: 0.95, rough: 0.14 });
    const white = mat(0xf2f4f8, { metal: 0.95, rough: 0.12 });
    const blue = mat(0x1b3f93, { metal: 0.95, rough: 0.14 });
    const shield = new THREE.Mesh(geo(new THREE.BufferGeometry()), plate);
    const layers: Array<[number, THREE.Material]> = [[0.31, red], [0.25, white], [0.19, red], [0.13, blue]];
    layers.forEach(([r, m], i) => { const d = round(r, 0.02, m); d.position.z = -0.012 * i; shield.add(d); });
    // estrela de 5 pontas no miolo
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const rr = i % 2 ? 0.045 : 0.1, a = (i / 10) * Math.PI * 2 + Math.PI / 2; (i ? star.lineTo : star.moveTo).call(star, Math.cos(a) * rr, Math.sin(a) * rr); }
    const starMesh = new THREE.Mesh(geo(new THREE.ShapeGeometry(star)), white);
    starMesh.rotation.y = Math.PI; starMesh.position.z = -0.012 * 4 - 0.002;
    shield.add(starMesh);
    // as faces apontam para trás (-z do personagem), onde a câmera de terceira pessoa olha
    put('spine_03', shield, rel('spine_03', 0, 0.0, -0.21));
  }

  if (kind === 'estrondo') {
    // crista de raios na cabeça, ombreiras pesadas, cinto, braçadeiras que faíscam, caneleiras
    put('Head', sphere(0.115, dark, 1.0, 1.05, 1.05), headC(0.1, -0.01));
    for (let i = -2; i <= 2; i++) {
      const c = cone(0.028 - Math.abs(i) * 0.004, 0.2 - Math.abs(i) * 0.03, trim);
      put('Head', c, headC(0.2, -0.02 - Math.abs(i) * 0.01).add(rightV.clone().multiplyScalar(i * 0.04)), new THREE.Euler(-0.5 - Math.abs(i) * 0.1, 0, i * 0.18));
    }
    put('Head', sphere(0.045, glow, 1.5, 0.5, 0.5), headC(0.115, 0.1));
    put('spine_03', sphere(0.16, plate, 1.25, 0.9, 0.7), rel('spine_03', 0, 0.03, 0.05));
    put('spine_03', torus(0.07, 0.012, glow), rel('spine_03', 0, 0.04, 0.16));
    put('spine_03', cone(0.045, 0.1, trim), rel('spine_03', 0, 0.04, 0.17), new THREE.Euler(SHAPE_FLIP, 0, 0));
    put('pelvis', cyl(0.17, 0.175, 0.06, trim), rel('pelvis', 0, 0.05, 0));
    both((s) => {
      put(`clavicle_${s}`, sphere(0.15, plate, 1, 0.8, 1.05), rel(`upperarm_${s}`, 0, 0.07, 0));
      put(`clavicle_${s}`, cone(0.05, 0.16, trim), rel(`upperarm_${s}`, 0, 0.18, 0));
      along(`lowerarm_${s}`, capsule(0.068, 0.15, dark), `lowerarm_${s}`, `hand_${s}`, 0.5);
      along(`lowerarm_${s}`, torus(0.07, 0.012, glow), `lowerarm_${s}`, `hand_${s}`, 0.25).rotateX(SHAPE_FLIP);
      along(`lowerarm_${s}`, torus(0.07, 0.012, glow), `lowerarm_${s}`, `hand_${s}`, 0.7).rotateX(SHAPE_FLIP);
      along(`thigh_${s}`, capsule(0.088, 0.2, plate), `thigh_${s}`, `calf_${s}`, 0.5);
      along(`calf_${s}`, capsule(0.072, 0.2, dark), `calf_${s}`, `foot_${s}`, 0.5);
      put(`foot_${s}`, sphere(0.055, trim, 1, 0.8, 1.9), rel(`foot_${s}`, 0, -0.005, 0.06));
    });
    // martelo de pedra na mão direita: cabo, cabeça pesada e cristal que brilha
    const stone = mat(0x4b4f63, { metal: 0.3, rough: 0.7 });
    const hand = at('hand_r');
    put('hand_r', cyl(0.018, 0.018, 0.62, dark), V(hand.x, hand.y + 0.05, hand.z), new THREE.Euler(0, 0, 0));
    put('hand_r', new THREE.Mesh(geo(new THREE.BoxGeometry(0.2, 0.15, 0.15)), stone), V(hand.x, hand.y + 0.4, hand.z));
    put('hand_r', cone(0.05, 0.1, glow), V(hand.x, hand.y + 0.52, hand.z));
    put('hand_r', torus(0.03, 0.01, trim), V(hand.x, hand.y + 0.2, hand.z), new THREE.Euler(SHAPE_FLIP, 0, 0));
  }

  if (kind === 'tecelao') {
    // cápsulas de fio nos dois pulsos, onde o fio de seda sai
    both((s) => put(`hand_${s}`, sphere(0.032, glow, 1, 1, 1.4), rel(`hand_${s}`, 0, -0.06, 0.03)));
  }

  return gear;
}
