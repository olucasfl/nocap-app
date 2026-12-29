import { useEffect, useRef, useState } from 'react';
import { haKit, haMode, HA_DUMMIES, HA_ROUNDS, type HaModeView } from '@nocap/games/heroarena';
import { ALL_HEROES, heroInfoOf } from './heroInfo';
import { HERO_KINDS } from './HeroGear';
import { useHeroSettings } from './settings';
import { heroPortrait } from './HangarStage';
import { heroKindOf } from './HeroGear';

/** O que o HUD mostra, atualizado umas 10 vezes por segundo pelo laço da partida. */
export interface HudData {
  hp: number;
  kills: number;
  /** Recarga restante dos poderes Q e E, em ticks. */
  cd: [number, number, number, number];
  guard: boolean;
  ping: number;
  err: number;
  worst: number;
  pending: number;
  /** Placar: todos os heróis da sala. */
  board: Array<{ slot: number; hp: number; kills: number; team: number; kit: number; ult: number; st: number }>;
  /** Mouse capturado? Sem isso o clique ainda não vira soco, então o HUD lembra a pessoa. */
  locked: boolean;
  /** Segundos que faltam no modo com tempo (-1 = sem limite). */
  left: number;
  /** Fim de partida: vaga de quem venceu (-1 = empate); `null` enquanto rola. */
  winner: number | null;
  /** Spec 094: Ultimate (0 a 100), escudo, vida máxima, herói atual (0 a 3), time, status em bits, animação e estado do modo. */
  ult: number;
  shield: number;
  maxHp: number;
  kit: number;
  team: number;
  st: number;
  act: number;
  mode: HaModeView | null;
  /** Time vencedor (0 ou 1) nos modos de equipe; -1 nos demais. */
  winTeam: number;
}

export const EMPTY_HUD: HudData = {
  hp: 100, kills: 0, cd: [0, 0, 0, 0], guard: false, ping: 0, err: 0, worst: 0, pending: 0, board: [], locked: false, left: -1, winner: null,
  ult: 0, shield: 0, maxHp: 100, kit: 0, team: -1, st: 0, act: 0, mode: null, winTeam: -1,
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
  /** Modo da partida (muda a barra do topo). */
  modeId: string;
}

/** Ícone de cada poder (SVG simples, na cor do herói): dano, defesa e movimento. */
function Icon({ kind }: { kind: 'Q' | 'E' | 'Shift' | 'V' }) {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" aria-hidden>
      {kind === 'Q' && <path d="M13 2 5 14h6l-1 8 9-13h-6z" />}
      {kind === 'E' && <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />}
      {kind === 'Shift' && <path d="M3 12h14m-5-6 6 6-6 6M20 5v14" />}
      {kind === 'V' && <path d="M12 2l2.6 6.4L21 9l-5 4.4L17.5 20 12 16.6 6.5 20 8 13.4 3 9l6.4-.6z" />}
    </svg>
  );
}

function Card({ k, name, ticks, total, color, on }: { k: 'Q' | 'E' | 'Shift' | 'V'; name: string; ticks: number; total: number; color: string; on: boolean }) {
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

const TEAM_COLOR = ['#2fc4ff', '#ff4057'];
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;

/** Medidor circular da Ultimate: 0 a 100%, pulsa quando pronta. */
function UltGauge({ pct, color, name, touch }: { pct: number; color: string; name: string; touch: boolean }) {
  const ready = pct >= 100;
  const C = 2 * Math.PI * 34;
  return (
    <div className={`hx-ult${ready ? ' ready' : ''}`} style={{ ['--c' as string]: color }} title={name} role="meter" aria-label={`Ultimate ${Math.floor(pct)}%`} aria-valuenow={Math.floor(pct)} aria-valuemin={0} aria-valuemax={100}>
      <svg viewBox="0 0 80 80" aria-hidden>
        <circle cx="40" cy="40" r="34" className="bg" />
        <circle cx="40" cy="40" r="34" className="fg" strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(1, pct / 100))} transform="rotate(-90 40 40)" />
      </svg>
      <b>{ready ? 'R' : Math.floor(pct)}</b>
      {!ready && <small>%</small>}
      <span className="n">{ready ? (touch ? 'ULTIMATE' : `${name}`) : 'ULTIMATE'}</span>
    </div>
  );
}

/** Barra do topo: muda com o modo (rodadas, zona, caos, horda, treino). */
function ModeBar({ data, names, killLimit, modeId, mySlot }: { data: HudData; names: Map<number, string>; killLimit: number; modeId: string; mySlot: number }) {
  const m = data.mode as HaModeView | null;
  const mode = haMode(modeId);
  if (!m) return null;
  const tc = (t: number) => TEAM_COLOR[t] ?? '#fff';
  if (m.rd) {
    const r = m.rd;
    return (
      <div className="hx-mode rounds">
        <div className="side" style={{ ['--c' as string]: tc(0) }}><b>{r.w[0]}</b><span>AZUL</span></div>
        <div className="mid">
          <span className="lab">{r.ph === 1 ? 'Fim da rodada' : r.ph === 2 ? 'MORTE SÚBITA' : `Rodada ${r.n} de 5`}</span>
          <b className={`time${r.ph === 2 ? ' hot' : ''}`}>{r.ph === 2 ? 'ZONA FECHANDO' : clock(data.left)}</b>
          <span className="sub">Vença {HA_ROUNDS.wins} rodadas</span>
        </div>
        <div className="side" style={{ ['--c' as string]: tc(1) }}><b>{r.w[1]}</b><span>VERMELHO</span></div>
      </div>
    );
  }
  if (m.hp) {
    const h = m.hp;
    const state = h.ot ? 'PRORROGAÇÃO' : h.contested ? 'EM DISPUTA' : h.owner < 0 ? 'ZONA NEUTRA' : h.owner === 0 ? 'AZUL NA ZONA' : 'VERMELHO NA ZONA';
    return (
      <div className={`hx-mode hill${h.contested ? ' contested' : ''}`}>
        <div className="cap">
          <span style={{ ['--c' as string]: tc(0) }}><b>{Math.floor(h.p[0])}%</b></span>
          <div className="bars">
            <i className="a" style={{ transform: `scaleX(${h.p[0] / 100})`, background: tc(0) }} />
            <i className="b" style={{ transform: `scaleX(${h.p[1] / 100})`, background: tc(1) }} />
          </div>
          <span style={{ ['--c' as string]: tc(1) }}><b>{Math.floor(h.p[1])}%</b></span>
        </div>
        <span className={`state${h.ot || h.contested ? ' hot' : ''}`}>{state} · {h.n[0]} x {h.n[1]}</span>
        {data.left >= 0 && <span className="sub">Tempo {clock(data.left)}</span>}
      </div>
    );
  }
  if (m.wv) {
    const w = m.wv;
    return (
      <div className={`hx-mode horde${w.boss ? ' boss' : ''}`}>
        <div className="mid">
          <span className="lab">{w.gap > 0 ? `Próxima onda em ${Math.ceil(w.gap / 60)} s` : w.boss ? `CHEFE · ONDA ${w.n}` : `ONDA ${w.n}`}</span>
          <b className="time">{w.score.toLocaleString('pt-BR')}</b>
          <span className="sub">{w.alive} inimigos{w.combo > 1 ? ` · COMBO x${w.combo}` : ''} · melhor x{w.best}</span>
        </div>
      </div>
    );
  }
  if (m.dm) {
    return (
      <div className="hx-mode train">
        <span className="lab">SALA DE SIMULAÇÃO · recarga infinita · troque de herói com 1 a 4</span>
        <div className="dps">
          {m.dm.map((d) => {
            const i = d[0]! - 200;
            return <div key={d[0]}><span>{HA_DUMMIES[i]?.name ?? 'Boneco'}</span><b>{d[1]} <small>DPS</small></b><em>{d[2]} total</em></div>;
          })}
        </div>
      </div>
    );
  }
  // todos contra todos e modos livres: líder e meta
  const top = [...data.board].filter((r) => r.st < 16 || (r.st & 48) === 0).sort((a, b) => b.kills - a.kills).slice(0, 3);
  return (
    <div className="hx-mode ffa">
      <div className="mid">
        <span className="lab">{mode.name}{killLimit > 0 ? ` · meta ${killLimit}` : ''}</span>
        <div className="lead">
          {top.map((r) => <span key={r.slot} className={r.slot === mySlot ? 'me' : ''}>{names.get(r.slot) ?? heroInfoOf(r.slot).name} <b>{r.kills}</b></span>)}
        </div>
        {data.left >= 0 && <b className="time">{clock(data.left)}</b>}
      </div>
    </div>
  );
}

/** HUD da Arena de Heróis: vida e escudo, poderes com recarga, Ultimate, mira, barra do modo, aviso de dano e placar (TAB). */
export function HeroHud({ mySlot, code, names, data, perf, touch, showBoard, onMenu, killLimit, onAgain, onLeave, leaveLabel, modeId }: Props) {
  const info = ALL_HEROES[data.kit] ?? heroInfoOf(mySlot);
  const st = useHeroSettings();
  const kitDef = haKit(data.kit);
  const kit = kitDef.abilities;
  const [portrait, setPortrait] = useState('');
  useEffect(() => { let on = true; void heroPortrait(HERO_KINDS[data.kit] ?? heroKindOf(mySlot)).then((u) => { if (on) setPortrait(u); }); return () => { on = false; }; }, [data.kit, mySlot]);
  const dead = data.hp <= 0;
  const maxHp = data.maxHp || kitDef.hp;
  const frac = Math.max(0, Math.min(1, data.hp / maxHp));
  const shieldFrac = Math.max(0, Math.min(1, data.shield / 60));
  const teamCol = data.team >= 0 ? TEAM_COLOR[data.team] : null;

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

  const board = [...data.board].filter((r) => (r.st & 48) === 0).sort((a, b) => b.kills - a.kills || a.slot - b.slot);
  const casting = data.act === 4 || data.act === 5 || data.act === 6 || data.act === 7;
  const status = [(data.st & 2) ? 'PRESO' : '', (data.st & 1) ? 'LENTO' : '', (data.st & 4) ? 'ACELERADO' : '', ((data.st >> 8) & 3) > 0 ? `CARGA ${(data.st >> 8) & 3}/3` : ''].filter(Boolean);
  const sense = (data.st & 128) !== 0;
  const mode = haMode(modeId);
  const horde = !!data.mode?.wv;
  const teamName = (t: number) => (t === 0 ? 'Time azul' : 'Time vermelho');

  return (
    <div className={`hx-hud${touch ? ' touch' : ''}`} style={{ ['--c' as string]: info.color, ['--hs' as string]: st.hudScale, ['--ho' as string]: st.hudOpacity }}>
      <div className={`hx-hit${hit ? ' on' : ''}`} />
      {!dead && frac <= 0.3 && <div className="hx-low" />}
      {!dead && <div className={`hx-sense${sense ? ' on' : ''}`} aria-hidden />}
      {!dead && sense && <div className="hx-sense-txt" role="status">PERIGO ATRÁS</div>}

      <div className={`hx-plate${data.guard ? ' guard' : ''}`} style={teamCol ? { ['--team' as string]: teamCol } : undefined}>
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
          {data.shield > 0 && <div className="hx-shield" aria-label={`Escudo ${Math.round(data.shield)}`}><i style={{ transform: `scaleX(${shieldFrac})` }} /></div>}
          <div className="sub">
            {!horde && <span>Abates <b>{data.kills}</b></span>}
            {horde && <span>Abates <b>{data.kills}</b></span>}
            {teamCol && <span className="tm" style={{ color: teamCol }}>{teamName(data.team)}</span>}
            {data.guard && <span className="gd">Defesa ativa</span>}
            {status.map((s) => <span key={s} className="gd bad">{s}</span>)}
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

      {data.winner === null && <ModeBar data={data} names={names} killLimit={killLimit} modeId={modeId} mySlot={mySlot} />}

      {!dead && data.winner === null && <div className={`hx-cross k${data.kit}${casting ? ' wide' : ''}${data.ult >= 100 ? ' ult' : ''}`}><i /><i /><i /><i /><u /></div>}

      {!touch && <div className="hx-abil" style={{ ['--c' as string]: info.color }}>
        <Card k="Q" name={kit[0].name} ticks={data.cd[0]} total={kit[0].cd} color={info.color} on={false} />
        <Card k="E" name={kit[1].name} ticks={data.cd[1]} total={kit[1].cd} color={info.color} on={data.guard} />
        <Card k="Shift" name={kit[2].name} ticks={data.cd[2]} total={kit[2].cd} color={info.color} on={false} />
        <Card k="V" name={kitDef.special.name} ticks={data.cd[3]} total={kitDef.special.cd} color={info.color} on={false} />
        <UltGauge pct={data.ult} color={info.color} name={kitDef.ult.name} touch={touch} />
      </div>}
      {touch && <div className="hx-ult-touch"><UltGauge pct={data.ult} color={info.color} name={kitDef.ult.name} touch /></div>}

      {!data.locked && !dead && !touch && <div className="hx-hint">Clique na tela para jogar</div>}

      {dead && data.winner === null && (
        <div className="hx-dead">
          <div>
            <h2>Derrotado</h2>
            <p className="hx-pulse">{mode.kind === 'rounds' ? 'Aguarde o fim da rodada' : 'Voltando à arena'}</p>
          </div>
        </div>
      )}

      {data.winner !== null && (
        <div className="hx-end" role="dialog" aria-label="Fim da partida">
          <div className="box">
            {horde ? (
              <>
                <h2>Fim da horda</h2>
                <p>Você chegou à onda {data.mode!.wv!.n} com {data.mode!.wv!.score.toLocaleString('pt-BR')} pontos (melhor combo x{data.mode!.wv!.best}).</p>
              </>
            ) : data.winTeam >= 0 ? (
              <>
                <h2>{data.team === data.winTeam ? 'Vitória' : 'Derrota'}</h2>
                <p>{teamName(data.winTeam)} venceu.</p>
              </>
            ) : (
              <>
                <h2>{data.winner === mySlot ? 'Vitória' : data.winner < 0 ? 'Empate' : 'Fim da partida'}</h2>
                <p>{data.winner < 0 ? 'Ninguém abriu vantagem.' : data.winner === mySlot ? 'Você venceu a arena.' : `${names.get(data.winner) ?? heroInfoOf(data.winner).name} venceu.`}</p>
              </>
            )}
            <table>
              <thead><tr><th>Jogador</th><th>Herói</th><th>Abates</th></tr></thead>
              <tbody>
                {board.map((r) => (
                  <tr key={r.slot} className={r.slot === mySlot ? 'me' : ''}>
                    <td>{names.get(r.slot) ?? `Herói ${r.slot + 1}`}</td>
                    <td style={{ color: ALL_HEROES[r.kit]?.color }}>{ALL_HEROES[r.kit]?.name}</td>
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
            <thead><tr><th>Jogador</th><th>Herói</th><th>Vida</th><th>Ult</th><th>Abates</th></tr></thead>
            <tbody>
              {board.map((r) => (
                <tr key={r.slot} className={r.slot === mySlot ? 'me' : ''}>
                  <td style={r.team >= 0 ? { borderLeft: `4px solid ${TEAM_COLOR[r.team]}` } : undefined}>{names.get(r.slot) ?? `Herói ${r.slot + 1}`}</td>
                  <td style={{ color: ALL_HEROES[r.kit]?.color }}>{ALL_HEROES[r.kit]?.name}</td>
                  <td>{Math.max(0, Math.round(r.hp))}</td>
                  <td>{r.ult}%</td>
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
