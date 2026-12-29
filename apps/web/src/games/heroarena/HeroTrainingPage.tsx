import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { HA_BOT_LEVELS, HA_KITS, HA_MODES_SHOWN, haMap, type HaBotLevel } from '@nocap/games/heroarena';
import { HeroOnlinePlay } from './HeroOnlinePlay';
import { HeroLogo } from './HeroLogo';
import { MapBadge } from './MapBadge';
import { HeroHangar } from './HeroHangar';
import { ALL_HEROES } from './heroInfo';
import { LocalGame, botName, LOCAL_ME, type LocalConfig } from './heroLink';
import { ensureHeroFonts } from './fonts';
import './theme.css';

const HERO_NAMES = HA_KITS.map((k) => ALL_HEROES[HA_KITS.indexOf(k)]!.name);

/** Quais heróis os bots usam: dão a volta pelos quatro, começando por um diferente do seu, sem repetir enquanto der. */
function pickBots(mine: number, n: number): number[] {
  const order = [1, 2, 3, 0].map((d) => (mine + d) % HA_KITS.length);
  return Array.from({ length: n }, (_, i) => order[i % order.length]!);
}

/**
 * Treino contra bots (spec 093, fase 5): escolha o herói, o modo, quantos bots e a dificuldade; depois joga na mesma
 * tela de partida da sala online, só que com o servidor rodando no próprio aparelho.
 */
export function HeroTrainingPage() {
  const [kit, setKit] = useState(0);
  const [mode, setMode] = useState<string>(HA_MODES_SHOWN[0]!.id);
  const [count, setCount] = useState(3);
  const [level, setLevel] = useState<HaBotLevel>(1);
  const [cfg, setCfg] = useState<LocalConfig | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => { ensureHeroFonts(); }, []);

  // o servidor de mentira nasce e morre com a partida (efeito, não memo: o modo estrito monta duas vezes)
  const [game, setGame] = useState<LocalGame | null>(null);
  useEffect(() => {
    if (!cfg) return undefined;
    const g = new LocalGame(cfg, () => setCfg(null));
    setGame(g);
    return () => { g.dispose(); setGame(null); };
  }, [cfg, round]);

  if (cfg && !game) return <div className="hx" style={{ position: 'fixed', inset: 0, background: '#0a1020' }} />;
  if (cfg && game) {
    const roster = [
      { slot: LOCAL_ME, id: 'me', name: 'Você', kit: cfg.kit },
      ...cfg.bots.map((k, i) => ({ slot: i + 2, id: `bot${i + 1}`, name: botName(k, HERO_NAMES), kit: k, bot: true })),
    ];
    return <HeroOnlinePlay key={round} mySlot={LOCAL_ME} link={game.link} roster={roster} mode={cfg.mode} onAgain={() => setRound((n) => n + 1)} />;
  }

  const start = () => setCfg({ kit, mode, level, bots: pickBots(kit, botCount) });
  const m = HA_MODES_SHOWN.find((x) => x.id === mode)!;
  const solo = m.kind === 'horde' || m.kind === 'training';
  const botCount = solo ? 0 : Math.max(m.min - 1, Math.min(count, m.max - 1));

  return (
    <div className="hx hx-screen">
      <div className="hx-wrap">
        <header>
          <h1 className="hx-logo" style={{ margin: 0 }}><HeroLogo compact /></h1>
          <p className="hx-tag">Escolha seu herói, o modo e os adversários. Sem internet e sem pressa: o menu pausa o jogo.</p>
        </header>
        <div className="hx-row">
          <section className="hx-box hx-menu" aria-label="Regras do treino">
            <h2>Modo</h2>
            <div className="hx-opts" role="radiogroup" aria-label="Modo">
              {HA_MODES_SHOWN.map((x) => (
                <button key={x.id} type="button" role="radio" aria-checked={mode === x.id} className={`hx-opt withmap${mode === x.id ? ' on' : ''}`} onClick={() => setMode(x.id)}>
                  <MapBadge mapId={x.map} label={false} />
                  <b>{x.name}</b>
                  <span>{x.desc}</span>
                  {x.map && <small className="hx-mapname">Mapa: {haMap(x.map).name}</small>}
                </button>
              ))}
            </div>
            {!solo && <>
              <h2 style={{ marginTop: 14 }}>Bots: {botCount}</h2>
              <input className="hx-range" type="range" min={Math.max(1, m.min - 1)} max={m.max - 1} value={botCount} onChange={(e) => setCount(Number(e.target.value))} aria-label="Quantidade de bots" />
            </>}
            {solo && <p className="hx-tag" style={{ marginTop: 14 }}>{m.kind === 'horde' ? 'A horda vem em ondas: você enfrenta os inimigos do mapa.' : 'Sala livre: bonecos de treino, recarga infinita e troca de herói com 1 a 4.'}</p>}
            {m.map && <div className="hx-mapbadge big"><MapBadge mapId={m.map} /></div>}
            <h2 style={{ marginTop: 14 }}>Dificuldade</h2>
            <div className="hx-seg" role="radiogroup" aria-label="Dificuldade">
              {HA_BOT_LEVELS.map((n, i) => (
                <button key={n} type="button" role="radio" aria-checked={level === i} className={level === i ? 'on' : ''} onClick={() => setLevel(i as HaBotLevel)}>{n}</button>
              ))}
            </div>
            <div className="hx-stack" style={{ marginTop: 16 }}>
              <button type="button" className="hx-btn block" onClick={start}>Começar: {m.name}</button>
              <Link to="/fox-cap/heroi-sala" className="hx-btn alt block" style={{ display: 'grid', placeItems: 'center', textDecoration: 'none' }}>Voltar</Link>
            </div>
          </section>
          <section className="hx-box hx-wide" aria-label="Hangar">
            <h2>Escolha seu herói</h2>
            <HeroHangar kit={kit} onPick={setKit} takenBy={new Map()} />
          </section>
        </div>
      </div>
    </div>
  );
}
