import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from '@tanstack/react-router';
import './room-podium.css';

const KEY = 'nocap-guest-popup';

/**
 * Popup de quem jogou sem conta, no fim da partida de sala (spec 091): aparece uma vez por sessão, um instante depois do
 * resultado, e convida a criar uma conta para ter amigos e recordes. Sem texto de ranking nem de histórico (partida de
 * sala nunca vai para eles). Usa as cores do jogo (`--rp-a`, de `themeVars`, herdadas do elemento de cima).
 */
export function RoomGuestPopup({ theme }: { theme: Record<string, string> }) {
  const [open, setOpen] = useState(false);
  const later = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem(KEY) === '1';
    } catch {
      // sem armazenamento: mostra
    }
    if (seen) return undefined;
    const t = window.setTimeout(() => setOpen(true), 1400);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    later.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  const close = () => {
    try {
      sessionStorage.setItem(KEY, '1');
    } catch {
      // sem armazenamento: só fecha
    }
    setOpen(false);
  };
  if (!open) return null;
  return createPortal(
    <div className="rgp-backdrop" style={theme} onClick={close}>
      <div className="rgp" role="dialog" aria-modal="true" aria-labelledby="rgp-t" data-testid="guest-popup" onClick={(e) => e.stopPropagation()}>
        <h2 id="rgp-t">Gostou de jogar?</h2>
        <p>Crie uma conta grátis para ter amigos, chamar todo mundo para a sala e guardar seus recordes.</p>
        <div className="rgp-acts">
          <Link to="/criar-conta" className="rgp-btn pri" data-sfx="select" onClick={close}>
            Criar conta
          </Link>
          <Link to="/entrar" className="rgp-btn" data-sfx="select" onClick={close}>
            Entrar
          </Link>
        </div>
        <button ref={later} type="button" className="rgp-later" onClick={close}>
          Agora não
        </button>
      </div>
    </div>,
    document.body,
  );
}
