import { expect, test } from '@playwright/test';
import { installApi } from './mock-api';

/** Perfil redesenhado (spec 090): do amigo (frase, "agora", favorito) e o meu (editar o "sobre mim"). */
test.beforeEach(({ page: _p }, info) => {
  test.skip(info.project.name !== 'desktop', 'um projeto basta');
});

test('perfil do amigo mostra frase, o que está jogando agora, favorito e números', async ({ page }) => {
  await installApi(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/amigos/ana');
  await page.getByRole('button', { name: 'Agora não' }).click({ timeout: 1500 }).catch(() => undefined);
  await expect(page.getByTestId('profile-hero')).toContainText('@ana');
  await expect(page.getByTestId('profile-bio')).toContainText('Rei do minigolf');
  await expect(page.getByTestId('now-card')).toContainText('Jogando Mini Golf');
  await expect(page.getByTestId('favorite-card')).toContainText('Mini Golf');
  await expect(page.getByTestId('profile-hero')).toContainText(/Membro desde mar\/2026/i);
  await expect(page.getByRole('heading', { name: 'Recordes' })).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/perfil-amigo.png' });
});

test('meu perfil: editar o "sobre mim" salva frase, cor, favorito e privacidade', async ({ page }) => {
  await installApi(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/perfil');
  await page.getByRole('button', { name: 'Agora não' }).click({ timeout: 1500 }).catch(() => undefined);
  await page.getByTestId('about-open').click();
  const sheet = page.getByTestId('about-editor');
  await expect(sheet).toBeVisible();
  await sheet.getByLabel(/Frase/).fill('Jogo de tudo um pouco');
  await sheet.getByRole('radio', { name: 'Cor 4' }).click();
  await sheet.getByRole('radio', { name: 'Mini Golf' }).click();
  await page.screenshot({ path: 'test-results/perfil-editar.png' });
  await sheet.getByTestId('about-tab-privacy').click();
  await expect(sheet.getByTestId('priv-records')).toHaveAttribute('aria-checked', 'true');
  await sheet.getByTestId('priv-records').click();
  await expect(sheet.getByTestId('priv-records')).toHaveAttribute('aria-checked', 'false');
  await page.screenshot({ path: 'test-results/perfil-privacidade.png' });
  await sheet.getByTestId('about-save').click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId('profile-bio')).toContainText('Jogo de tudo um pouco');
  await expect(page.getByTestId('favorite-card')).toContainText('Mini Golf');
  await page.screenshot({ path: 'test-results/perfil-meu.png' });
});

test('servidor antigo (sem /meta): o editor avisa antes e não deixa salvar', async ({ page }) => {
  (globalThis as { __oldServer?: boolean }).__oldServer = true;
  try {
    await installApi(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/perfil');
    await page.getByRole('button', { name: 'Agora não' }).click({ timeout: 1500 }).catch(() => undefined);
    await page.getByTestId('about-open').click();
    await expect(page.getByTestId('about-server-old')).toBeVisible();
    await expect(page.getByTestId('about-save')).toBeDisabled();
  } finally {
    (globalThis as { __oldServer?: boolean }).__oldServer = false;
  }
});
