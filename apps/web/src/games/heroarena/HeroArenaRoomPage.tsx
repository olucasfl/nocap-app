import { useState } from 'react';
import { CODE_RE, createRoom, joinErrorMessage, joinRoom, leaveRoom, sendRoom, useMeId, useRoom } from '@/lib/rooms';
import { HeroOnlinePlay } from './HeroOnlinePlay';

const box: React.CSSProperties = {
  position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', background: '#14120f', color: '#fff',
  font: '600 15px/1.5 system-ui, sans-serif',
};
const card: React.CSSProperties = { background: '#1a1713', border: '2px solid #fff', padding: 24, minWidth: 320, maxWidth: 420 };
const btn: React.CSSProperties = {
  display: 'block', width: '100%', margin: '8px 0', padding: '12px 14px', font: 'inherit', fontWeight: 800,
  background: '#ff6a2b', color: '#111', border: '2px solid #fff', cursor: 'pointer',
};

/**
 * Sala online de teste da Arena de Heróis (spec 093, fase 1): cria ou entra numa sala por código, o líder começa e a
 * partida roda no servidor. Ainda sem menu do app: abre direto em `/fox-cap/heroi-sala`.
 */
export function HeroArenaRoomPage() {
  const snap = useRoom((s) => s.snapshot);
  const meId = useMeId();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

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
      <div style={box}>
        <div style={card}>
          <h1 style={{ margin: '0 0 12px', fontSize: 20 }}>ARENA DE HERÓIS</h1>
          <button style={btn} disabled={busy} onClick={() => void run(() => createRoom('heroarena'))}>CRIAR SALA</button>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 4))}
            placeholder="CÓDIGO"
            style={{ width: '100%', boxSizing: 'border-box', padding: 12, font: 'inherit', margin: '8px 0' }}
          />
          <button style={{ ...btn, background: '#fff' }} disabled={busy || !CODE_RE.test(code)} onClick={() => void run(() => joinRoom(code))}>
            ENTRAR
          </button>
          {err && <p style={{ color: '#ff8a8a' }}>{err}</p>}
        </div>
      </div>
    );
  }

  const info = snap.heroarena;
  const me = info?.roster.find((r) => r.id === (snap.me ?? meId));
  const isHost = snap.hostId === (snap.me ?? meId);

  if (snap.phase === 'play' && me) return <HeroOnlinePlay mySlot={me.slot} />;

  return (
    <div style={box}>
      <div style={card}>
        <h1 style={{ margin: '0 0 4px', fontSize: 20 }}>ARENA DE HERÓIS</h1>
        <p style={{ margin: '0 0 12px' }}>Sala <b data-testid="ha-code">{snap.code}</b></p>
        <ul style={{ margin: '0 0 12px', paddingLeft: 18 }}>
          {snap.members.map((m) => (
            <li key={m.id}>{m.username}{m.id === snap.hostId ? ' (líder)' : ''}</li>
          ))}
        </ul>
        {snap.phase === 'lobby' && isHost && <button style={btn} onClick={() => sendRoom('start')}>COMEÇAR</button>}
        {snap.phase === 'lobby' && !isHost && <p>Esperando o líder começar.</p>}
        {snap.phase === 'show' && <p>Começando...</p>}
        {snap.phase === 'final' && <p>Sessão encerrada.</p>}
        <button style={{ ...btn, background: '#fff' }} onClick={() => void leaveRoom()}>SAIR</button>
      </div>
    </div>
  );
}
