import { canWatch } from '@/lib/room-errors';
/** Erros de entrada em que dá para assistir em vez de jogar: sala cheia ou partida já começada (spec 091, item 12). */
export const canWatchError = (message: string, code?: string) =>
  code !== undefined ? canWatch(code) : /cheia|lotada|já começou/i.test(message);

/**
 * "Assistir esta sala": aparece junto do erro quando a pessoa não consegue entrar para jogar. Quem assiste não ocupa
 * vaga e vê a sala (e conversa com ela) sem agir.
 */
export function WatchOffer({ error, errorCode, code, busy, onWatch }: { error: string; errorCode?: string; code: string; busy: boolean; onWatch: (code: string) => void }) {
  if (!canWatchError(error, errorCode) || !/^[A-Za-z]{4}$/.test(code.trim())) return null;
  return (
    <button type="button" className="btn ghost watch-offer" data-testid="watch-offer" disabled={busy} data-sfx="roomJoin" onClick={() => onWatch(code)}>
      {busy ? 'Entrando...' : `Assistir a sala ${code.trim().toUpperCase()}`}
    </button>
  );
}
