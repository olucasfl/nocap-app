import { useEffect, useState } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { useAuth } from '@/lib/auth';
import { askedRecently, enablePush, markAsked, pushSupport, syncPush, usePushRefresh } from '@/lib/push';
import { usePopupSlot } from '@/lib/popups';
import { useServerFeature } from '@/lib/server-meta';
import './push-prompt.css';

/** Telas em que o popup atrapalharia (entrando, criando conta, dentro de uma sala). */
const quiet = (path: string) => path === '/entrar' || path === '/criar-conta' || path === '/sala' || path.startsWith('/sala/');

/** Quanto esperar na tela inicial antes de perguntar (não é a primeira coisa que a pessoa vê). */
const WAIT_MS = 6000;

/**
 * "Ligar as notificações?" (spec 092, item 9). Aparece uma vez depois da primeira entrada com conta, na fila de popups do app; o
 * "Agora não" só volta a perguntar depois de 14 dias. No iPhone fora do app instalado, mostra o passo a passo. Se a
 * permissão já foi dada antes, não pergunta nada: assina em silêncio.
 */
export function PushPrompt() {
  const user = useAuth((s) => s.user);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const feature = useServerFeature('push');
  const refresh = usePushRefresh();
  const [want, setWant] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const support = user ? pushSupport() : 'unsupported';

  // permissão já concedida: assina sem perguntar
  useEffect(() => {
    if (user && feature === true && support === 'granted') void syncPush();
  }, [user, feature, support]);

  useEffect(() => {
    if (!user || feature !== true || quiet(pathname)) return undefined;
    if (!(support === 'default' || support === 'ios-install') || askedRecently()) return undefined;
    const t = window.setTimeout(() => setWant(true), WAIT_MS);
    return () => window.clearTimeout(t);
  }, [user, feature, support, pathname]);

  const myTurn = usePopupSlot('push-prompt', want, 20);
  if (!want || !myTurn) return null;
  const close = () => {
    markAsked();
    setWant(false);
  };
  const turnOn = async () => {
    setBusy(true);
    const r = await enablePush();
    setBusy(false);
    if (r === 'ok') {
      markAsked();
      setWant(false);
      void refresh();
    } else if (r === 'denied') setMsg('A permissão foi negada. Dá para liberar depois nas configurações do navegador.');
    else setMsg('Não deu para ligar agora. Tente de novo mais tarde, no seu perfil.');
  };
  const ios = support === 'ios-install';
  return (
    <div className="pp-backdrop" role="dialog" aria-modal="true" aria-labelledby="pp-t" data-testid="push-prompt">
      <div className="pp">
        <h2 id="pp-t">{ios ? 'Receber notificações no iPhone' : 'Ligar as notificações?'}</h2>
        {ios ? (
          <>
            <p>No iPhone as notificações só funcionam com o NoCap instalado na Tela de Início. É rápido:</p>
            <ol className="pp-steps" data-testid="push-ios-steps">
              <li>Toque em <b>Compartilhar</b> (o quadrado com a seta) na barra do Safari.</li>
              <li>Escolha <b>Adicionar à Tela de Início</b>.</li>
              <li>Abra o NoCap pelo novo ícone e ligue as notificações no <b>Perfil</b>.</li>
            </ol>
          </>
        ) : (
          <>
            <p>Receba uma notificação quando um amigo chamar você para uma sala e quando a sua sequência de dias estiver prestes a acabar. Dá para desligar quando quiser no seu perfil.</p>
            {msg && <p className="pp-err" role="alert">{msg}</p>}
          </>
        )}
        <div className="pp-acts">
          {!ios && (
            <button type="button" className="pp-btn pri" disabled={busy} data-testid="push-enable" onClick={() => void turnOn()}>
              {busy ? 'Ligando...' : 'Ligar notificações'}
            </button>
          )}
          <button type="button" className={`pp-btn${ios ? ' pri' : ''}`} data-testid="push-later" onClick={close}>
            {ios ? 'Entendi' : 'Agora não'}
          </button>
        </div>
      </div>
    </div>
  );
}
