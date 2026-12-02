import { expect, test, type Page } from '@playwright/test';
import { installApi } from './mock-api';

/** Notificações push (spec 092, item 9): popup, assinatura, perfil (interruptores) e o guia do iPhone. */
test.beforeEach(({ page: _p }, info) => {
  test.skip(info.project.name !== 'desktop', 'um projeto basta');
});

/** Um navegador com push de mentira: a permissão, o service worker e a assinatura vivem na página. */
async function fakePush(page: Page, opts: { permission?: 'default' | 'granted' | 'denied'; ios?: boolean } = {}) {
  await page.addInitScript(
    ({ permission, ios }) => {
      let perm = permission;
      let sub: { endpoint: string } | null = null;
      const mkSub = () => ({
        endpoint: 'https://push.example/abc123',
        toJSON: () => ({ endpoint: 'https://push.example/abc123', keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } }),
        unsubscribe: async () => {
          sub = null;
          return true;
        },
      });
      const reg = {
        pushManager: {
          getSubscription: async () => sub,
          subscribe: async () => (sub = mkSub()),
        },
      };
      Object.defineProperty(window, 'PushManager', { value: function PushManager() {}, configurable: true });
      Object.defineProperty(window, 'Notification', {
        value: Object.assign(function Notification() {}, {
          get permission() {
            return perm;
          },
          requestPermission: async () => {
            perm = 'granted';
            return 'granted';
          },
        }),
        configurable: true,
      });
      const sw = { getRegistration: async () => reg, ready: Promise.resolve(reg), getRegistrations: async () => [reg], addEventListener() {}, removeEventListener() {} };
      Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true });
      if (ios) {
        Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', configurable: true });
      }
    },
    { permission: opts.permission ?? 'default', ios: !!opts.ios },
  );
}

async function open(page: Page, path = '/') {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(path);
  await page.getByRole('button', { name: 'Agora não' }).first().click({ timeout: 1200 }).catch(() => undefined);
}

test('popup "Ligar as notificações?": ligar assina o aparelho e não pergunta de novo', async ({ page }) => {
  const log = { subscribed: [] as unknown[], prefs: [] as unknown[], removed: [] as unknown[] };
  await fakePush(page);
  await installApi(page, { push: true, pushLog: log });
  await open(page);
  await expect(page.getByTestId('push-prompt')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('push-enable').click();
  await expect(page.getByTestId('push-prompt')).toHaveCount(0);
  expect(log.subscribed).toHaveLength(1);
  expect((log.subscribed[0] as { endpoint: string }).endpoint).toBe('https://push.example/abc123');
  await page.reload();
  await page.waitForTimeout(8000);
  await expect(page.getByTestId('push-prompt')).toHaveCount(0);
});

test('"Agora não" só volta a perguntar depois de 14 dias', async ({ page }) => {
  await fakePush(page);
  await installApi(page, { push: true });
  await open(page);
  await expect(page.getByTestId('push-prompt')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('push-later').click();
  await expect(page.getByTestId('push-prompt')).toHaveCount(0);
  await page.reload();
  await page.waitForTimeout(8000);
  await expect(page.getByTestId('push-prompt')).toHaveCount(0);
  // 15 dias depois, pergunta de novo
  await page.evaluate(() => localStorage.setItem('nocap-push-asked', String(Date.now() - 15 * 24 * 3600 * 1000)));
  await page.reload();
  await expect(page.getByTestId('push-prompt')).toBeVisible({ timeout: 15_000 });
});

test('permissão já concedida: assina em silêncio, sem popup', async ({ page }) => {
  const log = { subscribed: [] as unknown[], prefs: [] as unknown[], removed: [] as unknown[] };
  await fakePush(page, { permission: 'granted' });
  await installApi(page, { push: true, pushLog: log });
  await open(page);
  await expect.poll(() => log.subscribed.length, { timeout: 10_000 }).toBe(1);
  await page.waitForTimeout(7000);
  await expect(page.getByTestId('push-prompt')).toHaveCount(0);
});

test('perfil: Notificações liga, desliga e guarda as preferências', async ({ page }) => {
  const log = { subscribed: [] as unknown[], prefs: [] as unknown[], removed: [] as unknown[] };
  await fakePush(page);
  await installApi(page, { push: true, pushLog: log });
  await open(page, '/perfil');
  const box = page.getByTestId('push-settings');
  await expect(box).toBeVisible();
  await expect(box.getByTestId('push-invites')).toHaveAttribute('aria-disabled', 'true'); // sem aparelho ligado
  await box.getByTestId('push-device').click();
  await expect(box.getByTestId('push-device')).toHaveAttribute('aria-checked', 'true');
  expect(log.subscribed).toHaveLength(1);
  await box.getByTestId('push-streak').click();
  await expect(box.getByTestId('push-streak')).toHaveAttribute('aria-checked', 'false');
  expect(log.prefs).toEqual([{ streak: false }]);
  await box.getByTestId('push-device').click();
  await expect(box.getByTestId('push-device')).toHaveAttribute('aria-checked', 'false');
  expect(log.removed).toHaveLength(1);
  await page.screenshot({ path: 'test-results/push-perfil.png' });
});

test('iPhone fora do app instalado: o popup mostra o passo a passo e o perfil explica', async ({ page }) => {
  await fakePush(page, { ios: true });
  await installApi(page, { push: true });
  await open(page);
  await expect(page.getByTestId('push-prompt')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('push-ios-steps')).toContainText('Adicionar à Tela de Início');
  await expect(page.getByTestId('push-enable')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/push-ios.png' });
  await page.getByTestId('push-later').click();
  await open(page, '/perfil');
  await expect(page.getByTestId('push-ios-note')).toBeVisible();
});

test('servidor sem push (sem as chaves): nada aparece', async ({ page }) => {
  await fakePush(page);
  await installApi(page, { push: false });
  await open(page, '/perfil');
  await page.waitForTimeout(7500);
  await expect(page.getByTestId('push-prompt')).toHaveCount(0);
  await expect(page.getByTestId('push-settings')).toHaveCount(0);
});

for (const vp of [
  { name: 'celular em pé', w: 375, h: 667 },
  { name: 'celular deitado', w: 667, h: 375 },
  { name: 'celular pequeno', w: 320, h: 568 },
]) {
  test(`popup e Notificações cabem na tela: ${vp.name}`, async ({ page }) => {
    await fakePush(page);
    await installApi(page, { push: true });
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await page.goto('/');
    await page.getByRole('button', { name: 'Agora não' }).first().click({ timeout: 1200 }).catch(() => undefined);
    const prompt = page.getByTestId('push-prompt');
    await expect(prompt).toBeVisible({ timeout: 15_000 });
    const card = await prompt.locator('.pp').boundingBox();
    expect(card!.y).toBeGreaterThanOrEqual(0);
    expect(card!.y + card!.height).toBeLessThanOrEqual(vp.h + 1);
    expect(card!.x).toBeGreaterThanOrEqual(0);
    expect(card!.x + card!.width).toBeLessThanOrEqual(vp.w + 1);
    for (const id of ['push-enable', 'push-later']) {
      const b = await page.getByTestId(id).boundingBox();
      expect(b!.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByTestId('push-later').click();
    await page.goto('/perfil');
    await page.getByTestId('push-settings').scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const id of ['push-device', 'push-invites', 'push-streak']) {
      const b = await page.getByTestId(id).boundingBox();
      expect(b!.height).toBeGreaterThanOrEqual(44);
      expect(b!.x + b!.width).toBeLessThanOrEqual(vp.w + 1);
    }
  });
}
