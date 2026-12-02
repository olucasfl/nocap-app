import { expect, test } from '@playwright/test';
import { installApi } from './mock-api';

/** Início: amigos online clicáveis, cartão do amigo e chamar vários para uma sala (spec 091, P3). */
test.beforeEach(({ page: _p }, info) => {
  test.skip(info.project.name !== 'desktop', 'um projeto basta');
});

async function home(page: import('@playwright/test').Page) {
  await installApi(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Agora não' }).click({ timeout: 1500 }).catch(() => undefined);
  await expect(page.getByTestId('hub-online')).toBeVisible();
}

test('tocar num amigo online abre o cartão com perfil e chamar', async ({ page }) => {
  await home(page);
  await page.getByTestId('hub-friend').first().click();
  const card = page.getByRole('dialog');
  await expect(card).toContainText('online');
  await expect(card.getByTestId('fc-call')).toBeVisible();
  await expect(card.getByTestId('fc-profile')).toBeVisible();
  await card.getByTestId('fc-profile').click();
  await expect(page).toHaveURL(/\/amigos\//);
});

test('Chamar vários: escolhe amigos, a barra mostra quantos e a folha pede o jogo', async ({ page }) => {
  await home(page);
  await page.getByTestId('hub-pick').click();
  await expect(page.getByTestId('hub-call')).toHaveCount(0);
  const friends = page.getByTestId('hub-friend');
  await friends.nth(0).click();
  await friends.nth(1).click();
  await expect(friends.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('hub-call')).toContainText('Chamar 2 para uma sala');
  await page.getByTestId('hub-call').click();
  const sheet = page.getByRole('dialog', { name: /chamar para uma sala/i });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('2 amigos');
  await sheet.getByTestId('call-golf').click();
  await expect(sheet.getByTestId('call-golf')).toHaveAttribute('aria-checked', 'true');
  await expect(sheet.getByTestId('call-go')).toBeEnabled();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/home-call.png' });
});

test('amigo numa sala mostra "Entrar na sala dele" no cartão; quem está em jogo não mostra', async ({ page }) => {
  await home(page);
  const friends = page.getByTestId('hub-friend');
  const n = await friends.count();
  let seen = 0;
  for (let i = 0; i < n; i++) {
    await friends.nth(i).click();
    const card = page.getByRole('dialog');
    const joinable = await card.getByTestId('fc-join').count();
    if (/@dudu/.test((await card.textContent()) ?? '')) {
      expect(joinable).toBe(1);
      seen++;
    } else expect(joinable).toBe(0);
    await page.keyboard.press('Escape');
  }
  expect(seen).toBe(1);
});

test('"Entrar na sala dele" confere antes: sala que já acabou mostra o aviso e não entra', async ({ page }) => {
  await home(page);
  const friends = page.getByTestId('hub-friend');
  const n = await friends.count();
  for (let i = 0; i < n; i++) {
    await friends.nth(i).click();
    const card = page.getByRole('dialog');
    if (await card.getByTestId('fc-join').count()) {
      await card.getByTestId('fc-join').click();
      await expect(card.getByTestId('join-friend-gone')).toBeVisible();
      await expect(page).not.toHaveURL(/\/sala\//);
      return;
    }
    await page.keyboard.press('Escape');
  }
  throw new Error('nenhum amigo estava numa sala');
});
