import { useEffect, useRef, useState } from 'react';
import {
  HA_ACT, HA_COMBAT, HA_DT, HA_KITS, HaPredictor, HaWorld, haCameraPose, haInit, haLoadArena,
  type HaAct, type HaInput, type HaPlayerState, type HaPropState,
} from '@nocap/games/heroarena';
import { currentRtt, sendRoomQuiet, subscribeRoom } from '@/lib/rooms';
import { HeroScene, readHeroQuality, type HeroQuality } from './HeroScene';

/** Quadro do servidor (`has`): ver `HaFrameMsg` na sala. */
interface Frame { t: number; ack: number; p: number[][]; r: number[][]; e?: number[][]; at: number }

/** Os outros heróis e as coisas são desenhados este tanto de tempo no passado, para sempre haver dois quadros para misturar. */
const INTERP_MS = 100;
/** Erro de previsão (m) acima do qual o herói salta para onde o servidor mandou em vez de deslizar. */
const SNAP_ERR = 1.5;

const stateOf = (row: number[]): HaPlayerState => ({
  x: row[1]!, y: row[2]!, z: row[3]!, vx: row[4]!, vy: row[5]!, vz: row[6]!, yaw: row[7]!, grounded: row[8] === 1,
});
const kitOf = (slot: number) => HA_KITS[slot % HA_KITS.length]!;
const cdText = (ticks: number) => (ticks <= 0 ? 'pronto' : `${(ticks / 60).toFixed(1)} s`);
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
export function HeroOnlinePlay({ mySlot }: { mySlot: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const hud = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<HeroScene | null>(null);
  const [quality, setQuality] = useState<HeroQuality>(readHeroQuality);

  useEffect(() => {
    const canvas = cv.current;
    if (!canvas) return undefined;
    let dead = false;
    let raf = 0;
    const cleanup: Array<() => void> = [];

    void haInit().then(() => {
      if (dead) return;
      const world = new HaWorld({ direct: true });
      haLoadArena(world, false);
      const scene = new HeroScene(canvas);
      sceneRef.current = scene;
      let predictor: HaPredictor | null = null;
      const frames: Frame[] = [];
      let off = { x: 0, y: 0, z: 0 };
      let lastErr = 0;
      let worstErr = 0;
      let yaw = 0;
      let pitch = 0.25;
      // o que o servidor diz do meu herói (vida, animação, abates) e o soco que desenho já ao apertar
      const kit = kitOf(mySlot);
      let myHp: number = HA_COMBAT.maxHp;
      let myAct: HaAct = HA_ACT.none;
      let myKills = 0;
      let punchUntil = 0;
      let punchCd = 0;
      let myCd: [number, number] = [0, 0];
      let myGuard = false;
      let lastFx = 0;

      const unsub = subscribeRoom('has', (m) => {
        const f = { ...(m as Omit<Frame, 'at'>), at: performance.now() };
        frames.push(f);
        if (frames.length > 30) frames.shift();
        // efeitos de poder: desenha uma vez cada (o servidor repete os recentes em todo quadro)
        for (const ev of f.e ?? []) {
          if (ev[0]! <= lastFx) continue;
          lastFx = ev[0]!;
          scene.addFx(ev[1]!, ev[2]!, { x: ev[3]!, y: ev[4]!, z: ev[5]! }, { x: ev[6]!, y: ev[7]!, z: ev[8]! });
        }
        const row = f.p.find((p) => p[0] === mySlot);
        if (!row) return;
        if (!predictor) {
          world.addPlayer(mySlot, { x: row[1]!, y: row[2]!, z: row[3]! }, row[7]);
          world.setPlayerState(mySlot, stateOf(row));
          predictor = new HaPredictor(world, mySlot);
          yaw = row[7]!;
          return;
        }
        myHp = row[9] ?? myHp;
        myAct = (row[10] ?? 0) as HaAct;
        myKills = row[11] ?? 0;
        myCd = [row[13] ?? 0, row[14] ?? 0];
        myGuard = row[12] === 1;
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
        keys.add(e.code);
        if (e.code === 'Space') { jumpQueued = true; e.preventDefault(); }
        if (e.code === 'KeyF' && !e.repeat) atkQueued = true;
        if (e.code === 'KeyQ' && !e.repeat) abQueued = 1;
        if (e.code === 'KeyE' && !e.repeat) abQueued = 2;
      };
      const mouseDown = (e: MouseEvent) => {
        if (e.button === 0 && document.pointerLockElement === canvas) atkQueued = true;
      };
      const up = (e: KeyboardEvent) => keys.delete(e.code);
      const move = (e: MouseEvent) => {
        if (document.pointerLockElement !== canvas) return;
        yaw -= e.movementX * 0.0025;
        pitch = Math.min(Math.max(pitch - e.movementY * 0.0025, -1.1), 1.2);
      };
      const lock = () => void canvas.requestPointerLock();
      addEventListener('keydown', down);
      addEventListener('keyup', up);
      addEventListener('mousemove', move);
      canvas.addEventListener('mousedown', mouseDown);
      canvas.addEventListener('click', lock);
      const onResize = () => scene.resize(canvas.clientWidth, canvas.clientHeight);
      addEventListener('resize', onResize);
      onResize();
      cleanup.push(() => {
        unsub();
        removeEventListener('keydown', down);
        removeEventListener('keyup', up);
        removeEventListener('mousemove', move);
        canvas.removeEventListener('click', lock);
        canvas.removeEventListener('mousedown', mouseDown);
        removeEventListener('resize', onResize);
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
          const input: HaInput = {
            seq: ++seq,
            mx: dead ? 0 : (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
            mz: dead ? 0 : (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
            yaw,
            jump: !dead && (jumpQueued || keys.has('Space')),
            atk: !dead && atkQueued,
            ab: dead ? 0 : abQueued,
          };
          if (input.atk && punchCd <= 0) { punchUntil = now + HA_COMBAT.punchAnim * HA_DT * 1000; punchCd = HA_COMBAT.punchCooldown * HA_DT * 1000; }
          atkQueued = false;
          abQueued = 0;
          jumpQueued = false;
          predictor.predict(input);
          sendRoomQuiet('hain', [input.seq, input.mx, input.mz, input.yaw, input.jump ? 1 : 0, input.atk ? 1 : 0, input.ab ?? 0]);
        }
        punchCd -= dt * 1000;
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
              grounded: rb[8] === 1, act: (rb[10] ?? 0) as HaAct, hp: rb[9] ?? HA_COMBAT.maxHp, guard: rb[12] === 1,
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
        if (me) scene.render(haCameraPose(world, { x: me.x + off.x, y: me.y + off.y, z: me.z + off.z }, yaw, pitch, mySlot), dt);
        if (hud.current && now - hudAt > 250) {
          hudAt = now;
          hud.current.textContent =
            `vida ${Math.max(0, Math.round(myHp))} · abates ${myKills} · ` +
            `Q ${kit[0]!.name} ${cdText(myCd[0])} · E ${kit[1]!.name} ${cdText(myCd[1])} · ` +
            `ping ${Math.round(currentRtt())} ms · erro de previsão ${(lastErr * 100).toFixed(1)} cm (pior ${(worstErr * 100).toFixed(0)}) · ` +
            `pendentes ${predictor?.pendingCount ?? 0}`;
        }
      };
      raf = requestAnimationFrame(frame);
    });

    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      cleanup.forEach((fn) => fn());
    };
  }, [mySlot]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#9fc4e8' }}>
      <canvas ref={cv} style={{ width: '100%', height: '100%', display: 'block' }} />
      <div
        style={{
          position: 'absolute', left: 12, top: 12, padding: '8px 12px', background: '#111', color: '#fff',
          font: '600 13px/1.4 system-ui, sans-serif', border: '2px solid #fff',
        }}
      >
        <div>ARENA DE HERÓIS (teste online)</div>
        <div>W A S D andar · Espaço pular · clique (ou F) soca · Q e E poderes · clique no jogo para capturar o mouse</div>
        <div ref={hud} />
        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          {(['baixa', 'media', 'alta'] as const).map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => { setQuality(q); sceneRef.current?.setQuality(q); }}
              style={{
                minHeight: 44, minWidth: 64, padding: '0 10px', font: 'inherit', cursor: 'pointer',
                background: quality === q ? '#ffd23f' : '#222', color: quality === q ? '#111' : '#fff', border: '2px solid #fff',
              }}
            >
              {q === 'media' ? 'média' : q}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
