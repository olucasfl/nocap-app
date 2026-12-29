import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { CODE_RE, createRoom, joinErrorMessage, joinRoom, leaveRoom, sendRoom, useMeId, useRoom } from '@/lib/rooms';
import { HeroOnlinePlay } from './HeroOnlinePlay';
import { HeroHangar } from './HeroHangar';
import { ALL_HEROES } from './heroInfo';
import { HeroLogo } from './HeroLogo';
import { MapBadge } from './MapBadge';
import { HA_BOT_LEVELS, HA_MODES_SHOWN } from '@nocap/games/heroarena';
import { ensureHeroFonts } from './fonts';
import './theme.css';

function HeroCard({ h, me }: { h: (typeof ALL_HEROES)[number]; me?: boolean }) {
  return (
    <article className={`hx-hero${me ? ' me' : ''}`} style={{ ['--c' as string]: h.color, ['--d' as string]: h.deep }}>
      <div className="role">{h.role}</div>
      <h3>{h.name}</h3>
      <p>{h.blurb}</p>
      <ul>
        {h.abilities.map((a) => (
          <li key={a.key}>
            <span className="hx-key">{a.key}</span>
            <span><b>{a.name}.</b> {a.text}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

/**
 * Menu e sala da Arena de Heróis (spec 093): criar ou entrar por código, ver os heróis, esperar no lobby e começar.
 * Abre direto em `/fox-cap/heroi-sala`; o tema (fontes e cores) é o da décima quinta exceção do RULES.md.
 */
export function HeroArenaRoomPage() {
  const snap = useRoom((s) => s.snapshot);
  const meId = useMeId();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [lvl, setLvl] = useState(() => Number(sessionStorage.getItem('ha-bot-level') ?? 1));
  useEffect(() => { ensureHeroFonts(); }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr(joinErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!snap || snap.game !== 'heroarena') {
    return (
      <div className="hx hx-screen">
        <div className="hx-wrap">
          <header>
            <h1 className="hx-logo" style={{ margin: 0 }}><HeroLogo /></h1>
            <p className="hx-tag">Quatro heróis. Poderes diferentes. Uma arena. Chame os amigos.</p>
          </header>
          <div className="hx-row">
            <section className="hx-box hx-menu" aria-label="Entrar na partida">
              <h2>Jogar</h2>
              <button type="button" className="hx-btn block" disabled={busy} onClick={() => void run(() => createRoom('heroarena'))}>Criar sala</button>
              <div className="hx-sep">OU ENTRE COM O CÓDIGO</div>
              <input
                className="hx-input"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 4))}
                onKeyDown={(e) => { if (e.key === 'Enter' && CODE_RE.test(code) && !busy) void run(() => joinRoom(code)); }}
                placeholder="CÓDIGO"
                aria-label="Código da sala"
                inputMode="text"
                autoCapitalize="characters"
                autoComplete="off"
              />
              <button type="button" className="hx-btn alt block" disabled={busy || !CODE_RE.test(code)} onClick={() => void run(() => joinRoom(code))}>Entrar</button>
              {err && <p className="hx-err" role="alert">{err}</p>}
              <Link to="/fox-cap/heroi-treino" className="hx-btn alt block" style={{ display: 'grid', placeItems: 'center', textDecoration: 'none' }}>Treinar contra bots</Link>
            </section>
            <section className="hx-heroes" aria-label="Os heróis">
              {ALL_HEROES.map((h) => <HeroCard key={h.kind} h={h} />)}
            </section>
          </div>
        </div>
      </div>
    );
  }

  const info = snap.heroarena;
  const myId = snap.me ?? meId;
  const me = info?.roster.find((r) => r.id === myId);
  const isHost = snap.hostId === myId;

  if (snap.phase === 'play' && me) return <HeroOnlinePlay mySlot={me.slot} />;

  // no lobby o herói de cada um vem do servidor: a escolha no hangar ou, sem escolha, a ordem de entrada
  const kitOfMember = (id: string) => info?.picks?.find((p) => p.id === id)?.kit ?? 0;
  const myKit = kitOfMember(myId ?? '');
  const takenBy = new Map<number, string[]>();
  for (const m of snap.members) {
    const kk = kitOfMember(m.id);
    takenBy.set(kk, [...(takenBy.get(kk) ?? []), m.username]);
  }

  const bots = info?.bots ?? [];
  const lobby = snap.phase === 'lobby';
  const level = lvl;
  const setLevel = (n: number) => { sessionStorage.setItem('ha-bot-level', String(n)); setLvl(n); };
  const used = snap.members.length + bots.length;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snap.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* sem permissão da área de transferência: o código está na tela */ }
  };

  return (
    <div className="hx hx-screen">
      <div className="hx-wrap">
        <header>
          <h1 className="hx-logo" style={{ margin: 0 }}><HeroLogo compact /></h1>
          <div className="hx-code" style={{ marginTop: 10 }}>
            <span className="hx-tag" style={{ margin: 0 }}>Sala</span>
            <b data-testid="ha-code">{snap.code}</b>
            <button type="button" className="hx-btn alt" onClick={() => void copy()}>{copied ? 'Copiado' : 'Copiar'}</button>
          </div>
        </header>
        <div className="hx-row">
          <section className="hx-box hx-menu" aria-label="Jogadores">
            <h2>Jogadores ({used}/8)</h2>
            <ul className="hx-roster">
              {snap.members.map((m) => {
                const h = ALL_HEROES[kitOfMember(m.id)]!;
                return (
                  <li key={m.id} style={{ ['--c' as string]: h.color }}>
                    <span className="nm">{m.username}</span>
                    {m.id === snap.hostId && <span className="hx-pill">LÍDER</span>}
                    <span className="hr">{h.name}</span>
                  </li>
                );
              })}
              {bots.map((b) => {
                const h = ALL_HEROES[b.kit]!;
                return (
                  <li key={b.id} style={{ ['--c' as string]: h.color }}>
                    <span className="nm">Bot {h.name}</span>
                    <span className="hx-pill alt">{HA_BOT_LEVELS[b.level]}</span>
                    {isHost && lobby && <button type="button" className="hx-x" aria-label={`Tirar o bot ${h.name}`} onClick={() => sendRoom('habot', { op: 'remove', id: b.id })}>Tirar</button>}
                  </li>
                );
              })}
            </ul>
            {lobby && isHost && (
              <div className="hx-botbar" aria-label="Bots">
                <div className="hx-seg" role="radiogroup" aria-label="Dificuldade dos bots">
                  {HA_BOT_LEVELS.map((n, i) => (
                    <button key={n} type="button" role="radio" aria-checked={level === i} className={level === i ? 'on' : ''} onClick={() => setLevel(i)}>{n}</button>
                  ))}
                </div>
                <div className="hx-stack">
                  <button type="button" className="hx-btn alt block" disabled={used >= 8} onClick={() => sendRoom('habot', { op: 'add', level })}>Adicionar bot</button>
                  <button type="button" className="hx-btn alt block" disabled={used >= 8} onClick={() => sendRoom('habot', { op: 'fill', to: 4, level })}>Completar com bots (até 4)</button>
                </div>
              </div>
            )}
            <div className="hx-stack" style={{ marginTop: 14 }}>
              {lobby && (
                <div className="hx-modes" role="radiogroup" aria-label="Modo de jogo">
                  {HA_MODES_SHOWN.map((m) => (
                    <button key={m.id} type="button" role="radio" aria-checked={snap.mode === m.id} disabled={!isHost} className={`hx-opt withmap${snap.mode === m.id ? ' on' : ''}`} onClick={() => sendRoom('configure', { mode: m.id })}>
                      <MapBadge mapId={m.map} label={false} />
                      <b>{m.name}</b>
                      <span>{m.desc}</span>
                    </button>
                  ))}
                </div>
              )}
              {lobby && isHost && <button type="button" className="hx-btn block" onClick={() => sendRoom('start')}>Começar</button>}
              {snap.phase === 'lobby' && !isHost && <p className="hx-wait hx-pulse">Esperando o líder começar</p>}
              {snap.phase === 'show' && <p className="hx-wait hx-pulse">Começando</p>}
              {snap.phase === 'final' && info?.result && (
                <div className="hx-result" aria-label="Resultado">
                  <h3>{info.result.winner ? `${info.result.winner} venceu` : 'Empate'}</h3>
                  <ol>
                    {info.result.rows.map((r, i) => <li key={`${r.name}${i}`}><span>{r.name}</span><b>{r.kills}</b></li>)}
                  </ol>
                </div>
              )}
              {snap.phase === 'final' && isHost && <button type="button" className="hx-btn block" onClick={() => sendRoom('haback')}>Voltar para a sala</button>}
              {snap.phase === 'final' && !isHost && <p className="hx-wait hx-pulse">Esperando o líder</p>}
              <button type="button" className="hx-btn alt block" onClick={() => void leaveRoom()}>Sair</button>
            </div>
          </section>
          <section className="hx-box hx-wide" aria-label="Hangar">
            <h2>Escolha seu herói</h2>
            {snap.phase === 'lobby'
              ? <HeroHangar kit={myKit} onPick={(k) => sendRoom('hapick', k)} takenBy={takenBy} />
              : <HeroHangar kit={myKit} onPick={() => undefined} takenBy={takenBy} />}
          </section>
        </div>
      </div>
    </div>
  );
}
