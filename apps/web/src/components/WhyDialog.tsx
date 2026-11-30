import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Reason } from '@/lib/social';
import { sfx } from '@/lib/sfx';
import './confirm-dialog.css';

/**
 * "Por que não posso?" (spec 091, item 25): o botão que não pode agir continua recebendo o toque e abre isto, com cada
 * motivo, quem está envolvido e o que fazer. Esc e fundo fecham.
 */
export function WhyDialog({
  open,
  title,
  reasons,
  onClose,
  onFix,
}: {
  open: boolean;
  title: string;
  reasons: Reason[];
  onClose: () => void;
  onFix?: (fix: NonNullable<Reason['fix']>) => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    sfx.warn();
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="cd-backdrop" onClick={onClose}>
      <div className="cd why" role="alertdialog" aria-modal="true" aria-labelledby="why-title" data-testid="why-dialog" onClick={(e) => e.stopPropagation()}>
        <h2 id="why-title" className="cd-title">
          {title}
        </h2>
        <ul className="why-list">
          {reasons.map((r) => (
            <li key={r.code} data-reason={r.code}>
              <b>{r.title}</b>
              <p>{r.text}</p>
              {r.fix && onFix && (
                <button type="button" className="btn ghost why-fix" onClick={() => onFix(r.fix!)}>
                  {r.fix === 'invite' ? 'Convidar' : r.fix === 'games' ? 'Escolher o jogo' : 'Criar conta'}
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="cd-actions">
          <button ref={close} type="button" className="btn alt" data-sfx="cancel" onClick={onClose}>
            Entendi
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
