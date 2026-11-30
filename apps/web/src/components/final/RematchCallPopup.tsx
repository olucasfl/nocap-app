import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { at, sendRoom, useMeId, useRoom } from '@/lib/rooms';
import { themeVars } from '@/lib/game-theme';
import './room-podium.css';

/**
 * "Jogar de novo com os mesmos": quando o líder chama a revanche no pódio, quem ainda não votou vê este convite
 * (Vamos / Agora não) por cima de qualquer tela final. "Agora não" só fecha; dá para votar depois no botão da tela.
 */
export function RematchCallPopup() {
  const snapshot = useRoom((s) => s.snapshot);
  const me = useMeId();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const no = useRef<HTMLButtonElement>(null);
  const caller = snapshot?.phase === 'final' ? (snapshot.rematchCall ?? null) : null;
  const mine = snapshot?.members.find((m) => m.id === me);
  const key = caller && snapshot ? `${snapshot.code}|${caller}` : null;
  const open = !!key && !!mine && !mine.isHost && !mine.rematch && dismissed !== key && !snapshot?.spectating;
  useEffect(() => {
    if (open) no.current?.focus();
  }, [open]);
  if (!open || !snapshot) return null;
  return createPortal(
    <div className="rgp-backdrop" style={themeVars(snapshot.game)}>
      <div className="rgp" role="dialog" aria-modal="true" aria-labelledby="rcp-t" data-testid="rematch-call">
        <h2 id="rcp-t">Jogar de novo?</h2>
        <p>{at(caller ?? '')} quer jogar de novo com os mesmos.</p>
        <div className="rgp-acts">
          <button type="button" className="rgp-btn pri" data-sfx="select" data-testid="rematch-call-yes" onClick={() => sendRoom('vote', { again: true })}>
            Vamos
          </button>
          <button ref={no} type="button" className="rgp-btn" data-testid="rematch-call-no" onClick={() => setDismissed(key)}>
            Agora não
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
