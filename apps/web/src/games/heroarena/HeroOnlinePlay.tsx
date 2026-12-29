import { useEffect, useMemo, useRef, useState } from 'react';
import {
  HA_ACT, HA_COMBAT, HA_DT, haKit, haMode, HaPredictor, HaWorld, haCameraPose, haInit, haLoadArena, type HaModeView,
  type HaAct, type HaInput, type HaPlayerState, type HaPropState,
} from '@nocap/games/heroarena';
import { useRoom, type HeroArenaRoomState } from '@/lib/rooms';
import { roomLink, type HeroLink } from './heroLink';
import { HeroScene, readHeroQuality, type HeroQuality } from './HeroScene';
import { kitOfSlot, setSlotKits, HERO_KINDS } from './HeroGear';
import { HeroHud, EMPTY_HUD, type HudData } from './HeroHud';
import { heroSfx } from './HeroSfx';
import { HeroFx } from './HeroFx';
import { HeroTouch, isTouchDevice, newTouchCtl, type TouchCtl } from './HeroTouch';
import { heroInfoOf } from './heroInfo';
import { HeroPauseMenu } from './HeroPauseMenu';
import { ensureHeroFonts } from './fonts';
import { getHeroSettings, useHeroSettings } from './settings';
import './theme.css';

/** Quadro do servidor (`has`): ver `HaFrameMsg` na sala. */
interface Frame { m?: HaModeView; t: number; ack: number; p: number[][]; r: number[][]; e?: number[][]; at: number; tl?: number; w?: number }

/** Os outros heróis e as coisas são desenhados este tanto de tempo no passado, para sempre haver dois quadros para misturar. */
const INTERP_MS = 100;
/** Erro de previsão (m) acima do qual o herói salta para onde o servidor mandou em vez de deslizar. */
const SNAP_ERR = 1.5;

const stateOf = (row: number[]): HaPlayerState => ({
  x: row[1]!, y: row[2]!, z: row[3]!, vx: row[4]!, vy: row[5]!, vz: row[6]!, yaw: row[7]!, grounded: row[8] === 1,
});
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpAngle = (a: number, b: number, k: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};

/** Acha os dois quadros em volta de `at` e o ponto entre eles (0 a 1). Fora do intervalo usa a ponta, sem extrapolar. */
function bracket(frames: Frame[], at: number): { a: Frame; b: Frame; k: number } | null {
  if (frames.length === 0) return null;
  if (at <= frames[0]!.at) return { a: frames[0]!, b: frames[0]!, k: 0 };
  for (let i = frames.length - 1; i > 0; i--) {
    const a = frames[i - 1]!;
    const b = frames[i]!;
    if (a.at <= at && at <= b.at) return { a, b, k: (at - a.at) / Math.max(1, b.at - a.at) };
  }
  const last = frames[frames.length - 1]!;
  return { a: last, b: last, k: 0 };
}

/**
 * A partida online da Arena de Heróis (spec 093, fase 1). Roda o MESMO `movePlayer` do servidor para o meu herói
 * (previsão, sem esperar a rede), confere a cada quadro (`reconcile`) e mostra os outros 100 ms no passado, misturando
 * dois quadros. O erro de previsão não vira salto: vira um deslocamento que some em ~0,2 s.
 */
export function HeroOnlinePlay({ mySlot, link: linkProp, roster: rosterProp, onAgain, mode: modeProp }: {
  mySlot: number;
  /** Treino offline: de onde vêm os quadros (sem isso, a sala). */
  link?: HeroLink;
  roster?: HeroArenaRoomState['roster'];
  onAgain?: () => void;
  mode?: string;
}) {
  const cv = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<HeroScene | null>(null);
  const fxEl = useRef<HTMLDivElement>(null);
  const touchCtl = useRef<TouchCtl>(newTouchCtl());
  const touch = isTouchDevice();
  const namesRef = useRef(new Map<number, string>());
  const [quality, setQuality] = useState<HeroQuality>(readHeroQuality);
  const [hud, setHud] = useState<HudData>(EMPTY_HUD);
  const [menu, setMenu] = useState(false);
  const [board, setBoard] = useState(false);
  const settings = useHeroSettings();
  const snap = useRoom((s) => s.snapshot);
  const names = new Map<number, string>();
  const byId = new Map((snap?.members ?? []).map((m) => [m.id, m.username]));
  const roster = rosterProp ?? snap?.heroarena?.roster ?? [];
  for (const r of roster) names.set(r.slot, byId.get(r.id) ?? r.name);
  namesRef.current = names;
  setSlotKits(roster); // o herói de cada vaga é o que o servidor registrou na largada
  const modeId = modeProp ?? snap?.mode ?? 'treino';
  const link = useMemo(() => linkProp ?? roomLink(modeId), [linkProp, modeId]);
  const linkRef = useRef(link);
  linkRef.current = link;
  const killLimit = haMode(modeId).killLimit;
  // o laço da partida mora num efeito que não se refaz: ele conversa com a tela por estes ganchos
  const menuRef = useRef(false);
  const hudSink = useRef<(d: HudData) => void>(() => undefined);
  const boardSink = useRef<(on: boolean) => void>(() => undefined);
  const menuSink = useRef<(on: boolean) => void>(() => undefined);
  hudSink.current = setHud;
  boardSink.current = setBoard;
  menuSink.current = (on) => { menuRef.current = on; setMenu(on); linkRef.current.pause?.(on); };
  useEffect(() => { ensureHeroFonts(); }, []);
  useEffect(() => { sceneRef.current?.setFov(settings.fov); }, [settings.fov]);

  const resume = () => {
    menuSink.current(false);
    if (!touch) void cv.current?.requestPointerLock();
  };
  const leave = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    link.leave();
  };

  useEffect(() => {
    const canvas = cv.current;
    if (!canvas) return undefined;
    let dead = false;
    let raf = 0;
    const cleanup: Array<() => void> = [];

    void haInit().then(() => {
      if (dead) return;
      const world = new HaWorld({ direct: true });
      const modeDef = haMode(modeId);
      haLoadArena(world, !modeDef.map, modeDef.map || undefined);
      const scene = new HeroScene(canvas, modeDef.map);
      sceneRef.current = scene;
      const fx = new HeroFx(fxEl.current!);
      const lastHp = new Map<number, number>();
      const lastHpAll = new Map<number, number>();
      const lastKills = new Map<number, number>();
      scene.setFov(getHeroSettings().fov);
      let predictor: HaPredictor | null = null;
      const frames: Frame[] = [];
      let off = { x: 0, y: 0, z: 0 };
      let lastErr = 0;
      let worstErr = 0;
      let yaw = 0;
      let pitch = 0.25;
      // o que o servidor diz do meu herói (vida, animação, abates) e o soco que desenho já ao apertar
      const myMaxHp = haKit(kitOfSlot(mySlot)).hp;
      let myHp: number = myMaxHp;
      let myAct: HaAct = HA_ACT.none;
      let myKills = 0;
      let punchUntil = 0;
      let punchCd = 0;
      let myCd: [number, number, number, number] = [0, 0, 0, 0];
      let myUlt = 0, myShield = 0, myMaxHpNow: number = myMaxHp, myKit = kitOfSlot(mySlot), myTeam = -1, mySt = 0;
      let modeView: HaModeView | null = null;
      let winTeam = -1;
      let kitWant = -1;
      let myGuard = false;
      let hudHp: number = myMaxHp;
      let locked = false;
      let lastFx = 0;
      let left = -1;
      let winner: number | null = null;
      // fração livre da câmera, suavizada: encosta rápido (sem atravessar parede) e solta devagar (sem piscar no pulo)
      let camFree = 1;
      let fovNow: number = getHeroSettings().fov;
      let hitstopUntil = 0;

      const unsub = linkRef.current.subscribe((m) => {
        const f = { ...(m as Omit<Frame, 'at'>), at: performance.now() };
        left = f.tl === undefined ? -1 : Math.ceil(f.tl / 60);
        winner = f.w === undefined ? null : f.w;
        modeView = f.m ?? null;
        scene.setModeView(f.m);
        winTeam = f.m?.wt ?? -1;
        frames.push(f);
        if (frames.length > 30) frames.shift();
        // efeitos de poder: desenha uma vez cada (o servidor repete os recentes em todo quadro)
        for (const ev of f.e ?? []) {
          if (ev[0]! <= lastFx) continue;
          lastFx = ev[0]!;
          scene.addFx(ev[1]!, ev[2]!, { x: ev[3]!, y: ev[4]!, z: ev[5]! }, { x: ev[6]!, y: ev[7]!, z: ev[8]! });
        }
        // abates: quem somou um abate venceu quem acabou de chegar a zero
        const died = f.p.filter((r) => (r[9] ?? 0) <= 0 && (lastHpAll.get(r[0]!) ?? 0) > 0).map((r) => r[0]!);
        for (const r of f.p) {
          const k = r[11] ?? 0;
          const prevK = lastKills.get(r[0]!);
          lastKills.set(r[0]!, k);
          if (prevK !== undefined && k > prevK) {
            const victim = died.find((d) => d !== r[0]);
            if (victim !== undefined) {
              const ki = heroInfoOf(r[0]!);
              fx.feed(namesRef.current.get(r[0]!) ?? ki.name, namesRef.current.get(victim) ?? heroInfoOf(victim).name, ki.color, r[0] === mySlot);
              if (r[0] === mySlot) heroSfx.kill();
            }
          }
        }
        for (const r of f.p) {
          lastHpAll.set(r[0]!, r[9] ?? 0);
          const kk = HERO_KINDS[r[18] ?? -1];
          if (kk && !(r[21]! & 16)) scene.setKind(r[0]!, kk);
        }
        // dano nos outros: o alvo pisca, o número sobe e a mira marca o acerto
        for (const r of f.p) {
          const slot = r[0]!;
          if (slot === mySlot) continue;
          const hpNow = r[9] ?? 0;
          const before = lastHp.get(slot);
          lastHp.set(slot, hpNow);
          if (before !== undefined && hpNow < before && hpNow > 0 || (before !== undefined && hpNow === 0 && before > 0)) {
            const dealt = Math.round(before - hpNow);
            scene.hitHero(slot);
            if (getHeroSettings().shake) hitstopUntil = Math.max(hitstopUntil, performance.now() + (hpNow <= 0 ? 140 : dealt >= 20 ? 80 : 0));
            heroSfx.hit(dealt >= 20);
            const sp = scene.headScreen(slot, 2.0);
            if (sp?.on && sp.x > 24 && sp.x < window.innerWidth - 24 && sp.y > 20 && sp.y < window.innerHeight - 20) fx.damage(slot, dealt, sp.x, sp.y, dealt >= 20 ? '#ffc21a' : '#ffffff');
            else fx.hitMarker();
          }
        }
        const row = f.p.find((p) => p[0] === mySlot);
        if (!row) return;
        if (!predictor) {
          world.addPlayer(mySlot, { x: row[1]!, y: row[2]!, z: row[3]! }, row[7]);
          world.setSpeed(mySlot, haKit(kitOfSlot(mySlot)).speed); // a classe muda a corrida: a previsão usa o mesmo valor do servidor
          world.setPlayerState(mySlot, stateOf(row));
          predictor = new HaPredictor(world, mySlot);
          yaw = row[7]!;
          return;
        }
        const prevHp = myHp;
        myHp = row[9] ?? myHp;
        if (myHp < prevHp) {
          heroSfx.hurt();
          // de onde veio: o herói mais perto de mim naquele quadro
          let near: { x: number; z: number } | null = null, nd = Infinity;
          for (const r of f.p) {
            if (r[0] === mySlot) continue;
            const d = Math.hypot(r[1]! - row[1]!, r[3]! - row[3]!);
            if (d < nd) { nd = d; near = { x: r[1]! - row[1]!, z: r[3]! - row[3]! }; }
          }
          if (near) {
            const fwd = { x: -Math.sin(yaw), z: -Math.cos(yaw) }, rgt = { x: Math.cos(yaw), z: -Math.sin(yaw) };
            fx.hurtFrom(Math.atan2(near.x * rgt.x + near.z * rgt.z, near.x * fwd.x + near.z * fwd.z));
          }
        }
        if (myHp < prevHp && myHp > 0 && getHeroSettings().shake) scene.shake(Math.min(0.35, 0.08 + (prevHp - myHp) / 120));
        myAct = (row[10] ?? 0) as HaAct;
        myKills = row[11] ?? 0;
        myCd = [row[13] ?? 0, row[14] ?? 0, row[15] ?? 0, row[22] ?? 0];
        myGuard = row[12] === 1;
        myUlt = row[16] ?? 0; myTeam = row[17] ?? -1; myKit = row[18] ?? myKit; myMaxHpNow = row[19] ?? myMaxHpNow; myShield = row[20] ?? 0; mySt = row[21] ?? 0;
        const before = world.playerState(mySlot)!;
        lastErr = predictor.reconcile(stateOf(row), f.ack);
        worstErr = Math.max(worstErr * 0.98, lastErr);
        const after = world.playerState(mySlot)!;
        if (lastErr > SNAP_ERR) off = { x: 0, y: 0, z: 0 };
        else off = { x: off.x + before.x - after.x, y: off.y + before.y - after.y, z: off.z + before.z - after.z };
      });

      const keys = new Set<string>();
      let seq = 0;
      let jumpQueued = false;
      let atkQueued = false;
      let abQueued = 0;
      const down = (e: KeyboardEvent) => {
        if (e.code === 'Tab') { e.preventDefault(); boardSink.current(true); return; }
        // Esc com o mouse solto abre ou fecha o menu (com o mouse capturado o navegador solta ele e o `pointerlockchange` abre)
        if (e.code === 'Escape' && !e.repeat && !document.pointerLockElement) { menuSink.current(!menuRef.current); keys.clear(); return; }
        if (menuRef.current) return;
        keys.add(e.code);
        if (e.code === 'Space') { jumpQueued = true; e.preventDefault(); }
        if (e.code === 'KeyF' && !e.repeat) atkQueued = true;
        if (e.code === 'KeyQ' && !e.repeat) abQueued = 1;
        if (e.code === 'KeyR' && !e.repeat) abQueued = 4;
        if (e.code === 'KeyV' && !e.repeat) abQueued = 5;
        if (/^Digit[1-4]$/.test(e.code) && !e.repeat) kitWant = Number(e.code.slice(5)) - 1;
        if (e.code === 'KeyE' && !e.repeat) abQueued = 2;
        if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) abQueued = 3;
      };
      const mouseDown = (e: MouseEvent) => {
        if (e.button === 0 && document.pointerLockElement === canvas) atkQueued = true;
        if (e.button === 2 && document.pointerLockElement === canvas) abQueued = 5;
      };
      const up = (e: KeyboardEvent) => {
        if (e.code === 'Tab') boardSink.current(false);
        keys.delete(e.code);
      };
      const move = (e: MouseEvent) => {
        if (document.pointerLockElement !== canvas) return;
        const st = getHeroSettings();
        yaw -= e.movementX * 0.0025 * st.sens;
        pitch = Math.min(Math.max(pitch - e.movementY * 0.0025 * st.sens * (st.invertY ? -1 : 1), -1.1), 1.2);
      };
      const lock = () => { if (!menuRef.current && !touch) void canvas.requestPointerLock(); };
      if (touch) locked = true;
      const onLockChange = () => {
        if (touch) return;
        locked = document.pointerLockElement === canvas;
        if (!locked) { keys.clear(); atkQueued = false; menuSink.current(true); }
        else menuSink.current(false);
      };
      document.addEventListener('pointerlockchange', onLockChange);
      addEventListener('keydown', down);
      addEventListener('keyup', up);
      addEventListener('mousemove', move);
      canvas.addEventListener('mousedown', mouseDown);
      canvas.addEventListener('click', lock);
      const noMenu = (e: Event) => e.preventDefault();
      canvas.addEventListener('contextmenu', noMenu);
      const onResize = () => scene.resize(canvas.clientWidth, canvas.clientHeight);
      addEventListener('resize', onResize);
      onResize();
      cleanup.push(() => {
        unsub();
        removeEventListener('keydown', down);
        removeEventListener('keyup', up);
        removeEventListener('mousemove', move);
        canvas.removeEventListener('click', lock);
        document.removeEventListener('pointerlockchange', onLockChange);
        canvas.removeEventListener('mousedown', mouseDown);
        removeEventListener('resize', onResize);
        fx.dispose();
        scene.dispose();
        world.free();
      });

      let last = performance.now();
      let acc = 0;
      let hudAt = 0;
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const dt = (now - last) / 1000;
        acc = Math.min(acc + dt, 0.1);
        last = now;
        while (acc >= HA_DT) {
          acc -= HA_DT;
          if (!predictor) continue;
          const dead = myHp <= 0;
          const tc = touchCtl.current;
          if (touch && !menuRef.current) {
            const st = getHeroSettings();
            yaw -= tc.lookX * 0.0042 * st.sens;
            pitch = Math.min(Math.max(pitch - tc.lookY * 0.0042 * st.sens * (st.invertY ? -1 : 1), -1.1), 1.2);
            tc.lookX = 0; tc.lookY = 0;
            if (tc.atk) { atkQueued = true; tc.atk = false; }
            if (tc.jump) { jumpQueued = true; tc.jump = false; }
            if (tc.ab) { abQueued = tc.ab; tc.ab = 0; }
          }
          const tmx = touch && !menuRef.current ? tc.mx : 0, tmz = touch && !menuRef.current ? tc.mz : 0;
          const input: HaInput = {
            seq: ++seq,
            mx: dead ? 0 : Math.max(-1, Math.min(1, (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + tmx)),
            mz: dead ? 0 : Math.max(-1, Math.min(1, (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) + tmz)),
            yaw,
            jump: !dead && (jumpQueued || keys.has('Space')),
            atk: !dead && atkQueued,
            ab: dead ? 0 : abQueued,
            kit: kitWant >= 0 && kitWant !== myKit && modeId === 'treino' ? kitWant : undefined,
          };
          kitWant = -1;
          if (input.atk && punchCd <= 0) heroSfx.swing();
          if (input.ab && input.ab <= 3 && myCd[input.ab - 1] === 0) heroSfx.power((input.ab - 1) as 0 | 1 | 2);
          if (input.ab === 5 && myCd[3] === 0) heroSfx.power(0);
          if (input.atk && punchCd <= 0) { punchUntil = now + HA_COMBAT.punchAnim * HA_DT * 1000; punchCd = HA_COMBAT.punchCooldown * HA_DT * 1000; }
          atkQueued = false;
          abQueued = 0;
          jumpQueued = false;
          predictor.predict(input);
          linkRef.current.send([input.seq, input.mx, input.mz, input.yaw, input.jump ? 1 : 0, input.atk ? 1 : 0, input.ab ?? 0, input.kit ?? -1]);
        }
        punchCd -= dt * 1000;
        // setas olham (teclado, acessibilidade e quem joga sem captura de mouse)
        if (!menuRef.current) {
          const st = getHeroSettings();
          yaw += ((keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0)) * 2.2 * st.sens * dt;
          pitch = Math.min(Math.max(pitch + ((keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)) * 1.4 * st.sens * dt, -1.1), 1.2);
        }
        const decay = Math.exp(-dt * 12);
        off = { x: off.x * decay, y: off.y * decay, z: off.z * decay };

        const me = predictor ? world.playerState(mySlot) : null;
        const seen = new Set<number>();
        if (me) {
          // meu soco aparece já (sem esperar a rede); dano e morte vêm do servidor
          const act = myAct === HA_ACT.none && now < punchUntil ? HA_ACT.punch : myAct;
          scene.setHeroAt(mySlot, { x: me.x + off.x, y: me.y + off.y, z: me.z + off.z, yaw }, { ...me, act, hp: myHp, guard: myGuard });
          seen.add(mySlot);
        }
        const br = bracket(frames, now - INTERP_MS);
        if (br) {
          for (const rb of br.b.p) {
            const slot = rb[0]!;
            if (slot === mySlot) continue;
            const ra = br.a.p.find((p) => p[0] === slot) ?? rb;
            scene.setHeroAt(slot, {
              x: lerp(ra[1]!, rb[1]!, br.k), y: lerp(ra[2]!, rb[2]!, br.k), z: lerp(ra[3]!, rb[3]!, br.k),
              yaw: lerpAngle(ra[7]!, rb[7]!, br.k),
            }, {
              vx: lerp(ra[4]!, rb[4]!, br.k), vy: lerp(ra[5]!, rb[5]!, br.k), vz: lerp(ra[6]!, rb[6]!, br.k),
              grounded: rb[8] === 1, act: (rb[10] ?? 0) as HaAct, hp: rb[9] ?? 100, guard: rb[12] === 1,
            });
            seen.add(slot);
          }
          const props: HaPropState[] = br.b.r.map((q) => {
            const p = br.a.r.find((x) => x[0] === q[0]) ?? q;
            // mistura simples dos quaternions (normalizada): bastam 33 ms entre quadros
            let qx = lerp(p[4]!, q[4]!, br.k), qy = lerp(p[5]!, q[5]!, br.k), qz = lerp(p[6]!, q[6]!, br.k), qw = lerp(p[7]!, q[7]!, br.k);
            const n = Math.hypot(qx, qy, qz, qw) || 1;
            qx /= n; qy /= n; qz /= n; qw /= n;
            return { id: q[0]!, x: lerp(p[1]!, q[1]!, br.k), y: lerp(p[2]!, q[2]!, br.k), z: lerp(p[3]!, q[3]!, br.k), qx, qy, qz, qw };
          });
          scene.setProps(props);
        }
        scene.keepHeroes(seen);
        // placas de nome e vida em cima dos outros
        const keep = new Set<number>();
        for (const slot of seen) {
          if (slot === mySlot) continue;
          const hpN = lastHp.get(slot) ?? 100;
          const kinfo = heroInfoOf(slot);
          const sp = scene.headScreen(slot, 2.3);
          if (!sp) continue;
          keep.add(slot);
          fx.plate(slot, namesRef.current.get(slot) ?? kinfo.name, kinfo.color, Math.max(0, Math.min(1, hpN / haKit(kitOfSlot(slot)).hp)), sp.x, sp.y, sp.dist, sp.on);
        }
        fx.prune(keep);
        if (me) {
          const cam = haCameraPose(world, { x: me.x + off.x, y: me.y + off.y, z: me.z + off.z }, yaw, pitch, mySlot);
          camFree = cam.free < camFree ? camFree + (cam.free - camFree) * (1 - Math.exp(-dt * 40)) : camFree + (cam.free - camFree) * (1 - Math.exp(-dt * 7));
          const f = camFree;
          const pos = {
            x: cam.pivot.x + (cam.want.x - cam.pivot.x) * f,
            y: cam.pivot.y + (cam.want.y - cam.pivot.y) * f,
            z: cam.pivot.z + (cam.want.z - cam.pivot.z) * f,
          };
          // FOV dinâmico: abre com a velocidade (correr, balançar, voar)
          const spd = Math.hypot(me.vx, me.vz) + Math.max(0, Math.abs(me.vy) - 6) * 0.6;
          fovNow += (getHeroSettings().fov + Math.min(14, spd * 0.9) - fovNow) * (1 - Math.exp(-dt * 5));
          scene.setFov(fovNow);
          scene.render({ ...cam, pos }, now < hitstopUntil ? dt * 0.04 : dt);
        }
        if (now - hudAt > 100) {
          hudAt = now;
          hudHp = myHp;
          const board: HudData['board'] = [];
          const lastF = frames[frames.length - 1];
          for (const r of lastF?.p ?? []) board.push({ slot: r[0]!, hp: r[0] === mySlot ? hudHp : r[9] ?? 0, kills: r[11] ?? 0, team: r[17] ?? -1, kit: r[18] ?? 0, ult: Math.floor(r[16] ?? 0), st: r[21] ?? 0 });
          hudSink.current({
            hp: myHp, kills: myKills, cd: myCd, guard: myGuard, ping: linkRef.current.rtt(), err: lastErr, worst: worstErr,
            pending: predictor?.pendingCount ?? 0, board, locked, left, winner,
            ult: myUlt, shield: myShield, maxHp: myMaxHpNow, kit: myKit, team: myTeam, st: mySt, act: myAct, mode: modeView, winTeam,
          });
        }
      };
      raf = requestAnimationFrame(frame);
    });

    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      cleanup.forEach((fn) => fn());
    };
  }, [mySlot, modeId]);

  return (
    <div className="hx" style={{ position: 'fixed', inset: 0, background: '#0a1020' }}>
      <canvas ref={cv} style={{ width: '100%', height: '100%', display: 'block' }} />
      <div className="hx-fx" ref={fxEl} />
      <div className="hx-wipe out" style={{ ['--c' as string]: heroInfoOf(mySlot).color }}><b>{heroInfoOf(mySlot).name}</b></div>
      {touch && <HeroTouch ctl={touchCtl} color={heroInfoOf(mySlot).color} names={heroInfoOf(mySlot).abilities.map((a) => a.name) as [string, string, string]} onMenu={() => menuSink.current(true)} onBoard={(on) => boardSink.current(on)} />}
      <div className="hx-rotate"><i /><b>Gire o aparelho</b><span>A Arena de Heróis se joga com o celular deitado.</span></div>
      <HeroHud
        touch={touch}
        mySlot={mySlot}
        code={link.code || (snap?.code ?? '')}
        names={names}
        killLimit={killLimit}
        onAgain={onAgain}
        onLeave={leave}
        leaveLabel={linkProp ? 'Sair do treino' : 'Sair da sala'}
        data={hud}
        perf={settings.perf}
        showBoard={board}
        modeId={modeId}
        onMenu={() => { if (document.pointerLockElement) document.exitPointerLock(); else menuSink.current(true); }}
      />
      {menu && (
        <HeroPauseMenu
          scene={sceneRef.current}
          quality={quality}
          onQuality={(q) => { setQuality(q); sceneRef.current?.setQuality(q); }}
          onResume={resume}
          onLeave={leave}
          code={link.code || (snap?.code ?? '')}
          training={!!linkProp}
          color={heroInfoOf(mySlot).color}
        />
      )}
    </div>
  );
}
