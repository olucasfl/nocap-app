import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { disablePush, enablePush, pushSupport, savePushPrefs, usePushRefresh, usePushState, PUSH_STATE_KEY, type PushState } from '@/lib/push';
import { useServerFeature } from '@/lib/server-meta';
import { Toggle } from './AboutEditor';
import './profile-v2.css';

/**
 * "Notificações" no perfil (spec 092, item 9): liga e desliga as notificações neste aparelho e escolhe quais (convites de sala,
 * sequência de dias). Some enquanto o servidor não tem o recurso. O iPhone precisa do app na Tela de Início.
 */
export function PushSettings() {
  const feature = useServerFeature('push');
  const state = usePushState(feature === true);
  const refresh = usePushRefresh();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (feature !== true) return null;
  const support = pushSupport();
  const on = !!state.data?.thisDevice;
  const prefs = state.data?.prefs ?? { invites: true, streak: true };
  const toggleDevice = async (v: boolean) => {
    setBusy(true);
    setMsg('');
    try {
      if (v) {
        const r = await enablePush();
        if (r === 'denied') setMsg('O navegador bloqueou as notificações. Libere nas configurações do site e tente de novo.');
        else if (r !== 'ok') setMsg('Não deu para ligar agora. Tente de novo mais tarde.');
      } else await disablePush();
    } finally {
      setBusy(false);
      await refresh();
    }
  };
  const setPref = async (patch: Partial<PushState['prefs']>) => {
    qc.setQueryData<PushState>(PUSH_STATE_KEY, (old) => (old ? { ...old, prefs: { ...old.prefs, ...patch } } : old));
    try {
      await savePushPrefs(patch);
    } finally {
      await refresh();
    }
  };
  return (
    <section className="pf2-group pfv-push" aria-label="Notificações" data-testid="push-settings">
      <h2 className="mono">Notificações</h2>
      {support === 'ios-install' && (
        <p className="pfv-priv-note" data-testid="push-ios-note">
          No iPhone, instale o NoCap na Tela de Início (Compartilhar, depois Adicionar à Tela de Início) e abra por lá para ligar as notificações.
        </p>
      )}
      {support === 'unsupported' && <p className="pfv-priv-note">Este navegador não tem notificações. Tente instalar o app ou usar outro navegador.</p>}
      {support === 'denied' && <p className="pfv-priv-note">As notificações estão bloqueadas no navegador. Libere nas configurações do site para ligar.</p>}
      {support !== 'ios-install' && support !== 'unsupported' && (
        <>
          <Toggle title="Notificações neste aparelho" text={on ? 'Ligados' : 'Desligados'} checked={on} disabled={busy || support === 'denied'} onChange={(v) => void toggleDevice(v)} testId="push-device" />
          <Toggle title="Convites de sala" text="Quando um amigo chamar você e você estiver fora do app" checked={prefs.invites} disabled={!on} onChange={(v) => void setPref({ invites: v })} testId="push-invites" />
          <Toggle title="Sequência de dias" text="Lembrete à noite quando sua sequência estiver prestes a acabar" checked={prefs.streak} disabled={!on} onChange={(v) => void setPref({ streak: v })} testId="push-streak" />
          {msg && (
            <p className="pfv-edit-err" role="alert">
              {msg}
            </p>
          )}
        </>
      )}
    </section>
  );
}
