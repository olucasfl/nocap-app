import { useEffect, useRef } from 'react';
import { HA_ACT, HA_DT, HaWorld, haCameraPose, haInit, haLoadArena, haMap, HA_SPAWNS, type HaInput } from '@nocap/games/heroarena';
import { HeroScene } from './HeroScene';

const ME = 1;
/** `?heroi=0..3` mostra cada um dos 4 heróis (sem rede, só para ver o visual). */
const previewSlot = Math.max(0, Number(new URLSearchParams(location.search).get('heroi')) || 0);

/**
 * Arena de teste dos heróis (spec 093, fase 0): sozinho, sem rede, com o mesmo `HaWorld` do servidor. Serve para
 * sentir andar, pular, degrau, rampa, empurrar caixa e a câmera com colisão antes de ligar a sala online.
 * Teclado e mouse (W A S D, Espaço, clique para capturar o mouse); celular entra numa fase seguinte.
 */
export function HeroArenaTestPage() {
  const cv = useRef<HTMLCanvasElement>(null);
  const hud = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = cv.current;
    if (!canvas) return undefined;
    let dead = false;
    let raf = 0;
    const cleanup: Array<() => void> = [];

    void haInit().then(() => {
      if (dead) return;
      const world = new HaWorld();
      // `?mapa=bifrost|torre|cruzamento|reator|danger` abre um dos 5 mapas (spec 094); `?px=&pz=` muda onde o herói nasce
      const qs = new URLSearchParams(location.search);
      const mapId = qs.get('mapa') ?? '';
      haLoadArena(world, !mapId, mapId || undefined);
      const base = mapId ? haMap(mapId).ffa[0]! : HA_SPAWNS[0]!;
      const spawn = { x: Number(qs.get('px') ?? base.x), y: Number(qs.get('py') ?? base.y), z: Number(qs.get('pz') ?? base.z) };
      world.addPlayer(ME, spawn);
      const scene = new HeroScene(canvas, mapId);

      const keys = new Set<string>();
      let yaw = Number(new URLSearchParams(location.search).get('yaw')) || 0;
      let pitch = Number(new URLSearchParams(location.search).get('pitch') ?? 0.25);
      let seq = 0;
      let jumpQueued = false;
      const down = (e: KeyboardEvent) => {
        keys.add(e.code);
        if (e.code === 'Space') { jumpQueued = true; e.preventDefault(); }
        if (e.code === 'KeyR') { world.removePlayer(ME); world.addPlayer(ME, spawn); }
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
      canvas.addEventListener('click', lock);
      const onResize = () => scene.resize(canvas.clientWidth, canvas.clientHeight);
      addEventListener('resize', onResize);
      onResize();
      cleanup.push(() => {
        removeEventListener('keydown', down);
        removeEventListener('keyup', up);
        removeEventListener('mousemove', move);
        canvas.removeEventListener('click', lock);
        removeEventListener('resize', onResize);
        scene.dispose();
        world.free();
      });

      let last = performance.now();
      let acc = 0;
      let physMs = 0;
      let hudAt = 0;
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const dt = (now - last) / 1000;
        acc = Math.min(acc + dt, 0.1);
        last = now;
        while (acc >= HA_DT) {
          acc -= HA_DT;
          const input: HaInput = {
            seq: ++seq,
            mx: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
            mz: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
            yaw,
            jump: jumpQueued || keys.has('Space'),
          };
          jumpQueued = false;
          const t0 = performance.now();
          world.movePlayer(ME, input);
          world.step();
          physMs = physMs * 0.95 + (performance.now() - t0) * 0.05;
          const st = world.playerState(ME)!;
          if (st.y < -20) { world.removePlayer(ME); world.addPlayer(ME, spawn); }
        }
        const s = world.playerState(ME)!;
        const snap = world.snapshot();
        scene.setHeroAt(previewSlot, { ...s, yaw: s.yaw + (new URLSearchParams(location.search).get('frente') ? Math.PI : 0) }, { ...s, act: HA_ACT.none });
        scene.setProps(snap.props);
        scene.render(haCameraPose(world, s, yaw, pitch, ME), dt);
        if (hud.current && now - hudAt > 250) {
          hudAt = now;
          hud.current.textContent = `física ${physMs.toFixed(2)} ms/tick · ${s.grounded ? 'no chão' : 'no ar'}`;
        }
      };
      raf = requestAnimationFrame(frame);
    });

    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      cleanup.forEach((fn) => fn());
    };
  }, []);

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#9fc4e8' }}>
      <canvas ref={cv} style={{ width: '100%', height: '100%', display: 'block' }} />
      <div
        style={{
          position: 'absolute', left: 12, top: 12, padding: '8px 12px', background: '#111', color: '#fff',
          font: '600 13px/1.4 system-ui, sans-serif', border: '2px solid #fff',
        }}
      >
        <div>TESTE DA ARENA DE HERÓIS</div>
        <div>W A S D andar · Espaço pular · R reiniciar</div>
        <div>Clique na tela para capturar o mouse (Esc solta)</div>
        <div ref={hud} />
      </div>
    </div>
  );
}
