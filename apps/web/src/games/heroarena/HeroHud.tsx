import { useEffect, useRef, useState } from 'react';
import { haKit } from '@nocap/games/heroarena';
import { heroInfoOf } from './heroInfo';
import { kitOfSlot } from './HeroGear';
import { useHeroSettings } from './settings';
import { heroPortrait } from './HangarStage';
import { heroKindOf } from './HeroGear';

/** O que o HUD mostra, atualizado umas 10 vezes por segundo pelo laço da partida. */
export interface HudData {
  hp: number;
  kills: number;
  /** Recarga restante dos poderes Q e E, em ticks. */
  cd: [number, number, number];
  guard: boolean;
  ping: number;
  err: number;
  worst: number;
  pending: number;
  /** Placar: todos os heróis da sala. */
  board: Array<{ slot: number; hp: number; kills: number }>;
  /** Mouse capturado? Sem isso o clique ainda não vira soco, então o HUD lembra a pessoa. */
  locked: boolean;
  /** Segundos que faltam no modo com tempo (-1 = sem limite). */
  left: number;
  /** Fim de partida: vaga de quem venceu (-1 = empate); `null` enquanto rola. */
  winner: number | null;
}

export const EMPTY_HUD: HudData = {
  hp: 100, kills: 0, cd: [0, 0, 0], guard: false, ping: 0, err: 0, worst: 0, pending: 0, board: [], locked: false, left: -1, winner: null,
};

interface Props {
  mySlot: number;
  code: string;
  names: Map<number, string>;
  data: HudData;
  perf: boolean;
  touch: boolean;
  showBoard: boolean;
  onMenu: () => void;
  /** Meta de abates do modo (0 = sem meta). */
  killLimit: number;
  /** Botões da tela de fim: `onAgain` só no treino; a sala volta sozinha ao lobby. */
  onAgain?: () => void;
  onLeave: () => void;
  leaveLabel: string;
}

/** Ícone de cada poder (SVG simples, na cor do herói): dano, defesa e movimento. */
function Icon({ kind }: { kind: 'Q' | 'E' | 'Shift' }) {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" aria-hidden>
      {kind === 'Q' && <path d="M13 2 5 14h6l-1 8 9-13h-6z" />}
      {kind === 'E' && <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />}
      {kind === 'Shift' && <path d="M3 12h14m-5-6 6 6-6 6M20 5v14" />}
    </svg>
  );
}

function Card({ k, name, ticks, total, color, on }: { k: 'Q' | 'E' | 'Shift'; name: string; ticks: number; total: number; color: string; on: boolean }) {
  const ready = ticks <= 0;
  const [flash, setFlash] = useState(0);
  const was = useRef(ready);
  useEffect(() => {
    if (ready && !was.current) setFlash((n) => n + 1);
    was.current = ready;
  }, [ready]);
  return (
    <div
      key={flash}
      className={`hx-card${ready ? ' ready' : ''}${on ? ' on' : ''}${flash ? ' flash' : ''}`}
      style={{ ['--c' as string]: color }}
      title={name}
    >
      <div className="cd" style={{ transform: `scaleY(${ready ? 0 : Math.min(1, ticks / total)})`, transition: 'transform 110ms linear' }} />
      <div className="ic"><Icon kind={k} /></div>
      {!ready && <span className="num">{Math.ceil(ticks / 60)}</span>}
      <span className="k">{k === 'Shift' ? 'SHIFT' : k}</span>
      <span className="n">{name}</span>
    </div>
  );
}

/** HUD da Arena de Heróis: placa do herói com vida, poderes com recarga, mira, aviso de dano e placar (TAB). */
export function HeroHud({ mySlot, code, names, data, perf, touch, showBoard, onMenu, killLimit, onAgain, onLeave, leaveLabel }: Props) {
  const info = heroInfoOf(mySlot);
  const st = useHeroSettings();
  const kit = haKit(kitOfSlot(mySlot)).abilities;
  const [portrait, setPortrait] = useState('');
  useEffect(() => { let on = true; void heroPortrait(heroKindOf(mySlot)).then((u) => { if (on) setPortrait(u); }); return () => { on = false; }; }, [mySlot]);
  const dead = data.hp <= 0;
  const maxHp = haKit(kitOfSlot(mySlot)).hp;
  const frac = Math.max(0, Math.min(1, data.hp / maxHp));

  // clarão vermelho quando a vida cai: liga na hora e desliga no quadro seguinte (o CSS faz o desvanecer)
  const [hit, setHit] = useState(false);
  const lastHp = useRef(data.hp);
  useEffect(() => {
    if (data.hp < lastHp.current) {
      setHit(true);
      const t = setTimeout(() => setHit(false), 60);
      lastHp.current = data.hp;
      return () => clearTimeout(t);
    }
    lastHp.current = data.hp;
    return undefined;
  }, [data.hp]);

  const board = [...data.board].sort((a, b) => b.kills - a.kills || a.slot - b.slot);

  return (
    <div className={`hx-hud${touch ? ' touch' : ''}`} style={{ ['--c' as string]: info.color, ['--hs' as string]: st.hudScale, ['--ho' as string]: st.hudOpacity }}>
      <div className={`hx-hit${hit ? ' on' : ''}`} />
      {!dead && frac <= 0.3 && <div className="hx-low" />}

      <div className={`hx-plate${data.guard ? ' guard' : ''}`}>
        <div className="face" aria-hidden>{portrait ? <img src={portrait} alt="" /> : info.name.slice(0, 1)}</div>
        <div className="body">
          <div className="top">
            <span className="who">{info.name}</span>
            <span className="cls">{info.role}</span>
            <span className="hp">{Math.max(0, Math.round(data.hp))}<small>/{maxHp}</small></span>
          </div>
          <div className={`hx-bar${frac <= 0.3 ? ' low' : ''}`}>
            <i className="trail" style={{ transform: `scaleX(${frac})` }} />
            <i className="now" style={{ transform: `scaleX(${frac})` }} />
            <b className="seg" />
          </div>
          <div className="sub">
            <span>Abates <b>{data.kills}</b></span>
            {data.guard && <span className="gd">Defesa ativa</span>}
          </div>
        </div>
      </div>

      <div className="hx-top-r">
        <div className="chips">
          <span className="chip"><kbd>TAB</kbd> placar</span>
          <button type="button" className="chip btn" onClick={onMenu}><kbd>ESC</kbd> menu</button>
        </div>
        {code && <div className="room">Sala <b>{code}</b></div>}
        {perf && (
          <div className="hx-perf">
            ping {Math.round(data.ping)} ms · erro {(data.err * 100).toFixed(1)} cm (pior {(data.worst * 100).toFixed(0)}) · fila {data.pending}
          </div>
        )}
      </div>

      {(data.left >= 0 || killLimit > 0) && data.winner === null && (
        <div className="hx-timer">
          {data.left >= 0 && <b>{Math.floor(data.left / 60)}:{String(data.left % 60).padStart(2, '0')}</b>}
          {killLimit > 0 && <span>Meta: {killLimit} abates</span>}
        </div>
      )}

      {!dead && data.winner === null && <div className="hx-cross"><i /><i /><i /><i /></div>}

      {!touch && <div className="hx-abil" style={{ ['--c' as string]: info.color }}>
        <Card k="Q" name={kit[0].name} ticks={data.cd[0]} total={kit[0].cd} color={info.color} on={false} />
        <Card k="E" name={kit[1].name} ticks={data.cd[1]} total={kit[1].cd} color={info.color} on={data.guard} />
        <Card k="Shift" name={kit[2].name} ticks={data.cd[2]} total={kit[2].cd} color={info.color} on={false} />
      </div>}

      {!data.locked && !dead && !touch && <div className="hx-hint">Clique na tela para jogar</div>}

      {dead && (
        <div className="hx-dead">
          <div>
            <h2>Derrotado</h2>
            <p className="hx-pulse">Voltando à arena</p>
          </div>
        </div>
      )}

      {data.winner !== null && (
        <div className="hx-end" role="dialog" aria-label="Fim da partida">
          <div className="box">
            <h2>{data.winner === mySlot ? 'Vitória' : data.winner < 0 ? 'Empate' : 'Fim da partida'}</h2>
            <p>{data.winner < 0 ? 'Ninguém abriu vantagem.' : data.winner === mySlot ? 'Você venceu a arena.' : `${names.get(data.winner) ?? heroInfoOf(data.winner).name} venceu.`}</p>
            <table>
              <thead><tr><th>Jogador</th><th>Herói</th><th>Abates</th></tr></thead>
              <tbody>
                {board.map((r) => (
                  <tr key={r.slot} className={r.slot === mySlot ? 'me' : ''}>
                    <td>{names.get(r.slot) ?? `Herói ${r.slot + 1}`}</td>
                    <td style={{ color: heroInfoOf(r.slot).color }}>{heroInfoOf(r.slot).name}</td>
                    <td>{r.kills}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="act">
              {onAgain ? <button type="button" className="hx-btn" onClick={onAgain}>Jogar de novo</button> : <p className="hx-wait hx-pulse">Voltando para a sala</p>}
              <button type="button" className="hx-btn alt" onClick={onLeave}>{leaveLabel}</button>
            </div>
          </div>
        </div>
      )}

      {showBoard && data.winner === null && (
        <div className="hx-score">
          <h2>Placar</h2>
          <table>
            <thead><tr><th>Jogador</th><th>Herói</th><th>Vida</th><th>Abates</th></tr></thead>
            <tbody>
              {board.map((r) => (
                <tr key={r.slot} className={r.slot === mySlot ? 'me' : ''}>
                  <td>{names.get(r.slot) ?? `Herói ${r.slot + 1}`}</td>
                  <td style={{ color: heroInfoOf(r.slot).color }}>{heroInfoOf(r.slot).name}</td>
                  <td>{Math.max(0, Math.round(r.hp))}</td>
                  <td>{r.kills}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

    </div>
  );
}
