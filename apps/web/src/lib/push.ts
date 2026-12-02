import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiBase, apiClient } from './api-client';
import { useAuth } from './auth';

/**
 * Notificações push no aparelho (spec 092, item 9). O navegador só deixa pedir a permissão num toque da pessoa, então a
 * assinatura só nasce de `enablePush()` chamado por um botão; se a permissão já foi concedida antes, `syncPush()` assina em
 * silêncio. No iPhone o push só existe com o app instalado na Tela de Início (iOS 16.4 ou mais novo).
 */

export type PushSupport =
  | 'unsupported' // navegador sem push
  | 'ios-install' // iPhone/iPad fora do app instalado: precisa adicionar à Tela de Início
  | 'denied' // a pessoa bloqueou nas configurações do navegador
  | 'default' // pode pedir
  | 'granted'; // já liberado

const isIos = (): boolean => {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
};
const isStandalone = (): boolean =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

/** O que este aparelho consegue fazer com push agora. */
export function pushSupport(): PushSupport {
  try {
    if (isIos() && !isStandalone()) return 'ios-install';
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
    const p = Notification.permission;
    return p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'default';
  } catch {
    return 'unsupported';
  }
}

/** A chave pública do servidor (`/meta`); `null` com o push desligado no servidor. */
async function serverPushKey(): Promise<string | null> {
  try {
    const res = await fetch(`${apiBase}/meta`, { headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    const body = (await res.json()) as { pushKey?: unknown };
    return typeof body.pushKey === 'string' ? body.pushKey : null;
  } catch {
    return null;
  }
}

const keyBytes = (b64u: string): Uint8Array => {
  const pad = '='.repeat((4 - (b64u.length % 4)) % 4);
  const raw = atob((b64u + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

async function registration(): Promise<ServiceWorkerRegistration | null> {
  try {
    return (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.ready);
  } catch {
    return null;
  }
}

/** Assina este aparelho e conta ao servidor. Devolve o motivo se não deu. */
async function subscribeAndSend(): Promise<'ok' | 'no-server' | 'no-worker' | 'failed'> {
  const key = await serverPushKey();
  if (!key) return 'no-server';
  const reg = await registration();
  if (!reg) return 'no-worker';
  try {
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) as BufferSource }));
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return 'failed';
    await apiClient.post('/me/push/subscribe', { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
    return 'ok';
  } catch {
    return 'failed';
  }
}

/** Pede a permissão (só dentro de um toque) e assina. */
export async function enablePush(): Promise<'ok' | 'denied' | 'unsupported' | 'ios-install' | 'no-server' | 'failed'> {
  const s = pushSupport();
  if (s === 'ios-install' || s === 'unsupported') return s;
  if (s === 'denied') return 'denied';
  if (s === 'default') {
    const p = await Notification.requestPermission();
    if (p !== 'granted') return 'denied';
  }
  const r = await subscribeAndSend();
  return r === 'ok' ? 'ok' : r === 'no-server' ? 'no-server' : 'failed';
}

/** Desliga neste aparelho: apaga a assinatura no navegador e no servidor. */
export async function disablePush(): Promise<void> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => undefined);
  await apiClient.delete('/me/push/subscribe', { endpoint }).catch(() => undefined);
}

/** Permissão já concedida antes e ainda sem assinatura: assina em silêncio (sem popup). */
export async function syncPush(): Promise<void> {
  if (pushSupport() !== 'granted') return;
  await subscribeAndSend();
}

export interface PushState {
  devices: number;
  thisDevice: boolean;
  prefs: { invites: boolean; streak: boolean };
}

export const PUSH_STATE_KEY = ['push-state'] as const;

/** O estado das notificações desta conta e deste aparelho (para o perfil). */
export function usePushState(enabled: boolean) {
  const user = useAuth((s) => s.user);
  return useQuery({
    queryKey: PUSH_STATE_KEY,
    enabled: enabled && !!user,
    queryFn: async () => {
      const reg = await registration();
      const sub = await reg?.pushManager.getSubscription();
      return apiClient.get<PushState>(`/me/push${sub ? `?endpoint=${encodeURIComponent(sub.endpoint)}` : ''}`);
    },
    staleTime: 30_000,
  });
}

export function usePushRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: PUSH_STATE_KEY });
}

export const savePushPrefs = (p: { invites?: boolean; streak?: boolean }) => apiClient.put<{ prefs: PushState['prefs'] }>('/me/push/prefs', p);

const ASKED_KEY = 'nocap-push-asked';
const ASK_AGAIN_MS = 14 * 24 * 3600 * 1000;
/** Já perguntamos há menos de 14 dias? "Agora não" só volta a perguntar depois disso. */
export function askedRecently(now = Date.now()): boolean {
  try {
    const t = Number(localStorage.getItem(ASKED_KEY) ?? 0);
    return t > 0 && now - t < ASK_AGAIN_MS;
  } catch {
    return false;
  }
}
export function markAsked(now = Date.now()) {
  try {
    localStorage.setItem(ASKED_KEY, String(now));
  } catch {
    /* sem armazenamento: pergunta de novo na próxima abertura */
  }
}
