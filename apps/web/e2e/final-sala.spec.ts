import { expect, test } from '@playwright/test';
import { Client } from 'colyseus.js';

/**
 * Fim de partida das salas Mesmíssima, Já Deu?, Ecooo e Fut Fox (spec 091): tema do jogo, vencedor em destaque, pódio com
 * medalhas e a votação de "jogar de novo". Uma janela de verdade e um anfitrião em script (1 rodada, 10 s para escolher).
 * Só roda com `E2E_ROOMS=1` (sala em 3340, como golf-online.spec.ts).
 */
test.skip(!process.env.E2E_ROOMS, 'precisa do servidor de salas (E2E_ROOMS=1)');
test.beforeEach(({ page: _p }, info) => {
  test.skip(info.project.name !== 'desktop', 'um projeto basta');
});
test.setTimeout(120_000);

for (const size of [
  { name: 'celular', w: 390, h: 844 },
  { name: 'pc', w: 1280, h: 800 },
]) {
  test(`fim da sala da Mesmíssima com tema e pódio (${size.name})`, async ({ browser }) => {
    const host = await new Client('ws://localhost:3340').create('foxcap', { guest: true, nickname: 'Ana' });
    const code = host.roomId;
    host.onMessage('*', () => undefined);
    // a sala do Fox Cap! nasce sem jogo: o líder escolhe a Mesmíssima
    host.send('pickgame', { game: 'color' });
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, locale: 'pt-BR' });
    const page = await ctx.newPage();
    await page.addInitScript(() => localStorage.setItem('nocap-mute', '1'));
    await page.goto(`/sala/${code}`);
    await page.getByRole('dialog').locator('input').first().fill('Bia');
    await page.getByRole('button', { name: 'Entrar na sala' }).click();
    // o líder em script ajusta as regras e a Bia marca pronto
    await expect(page.getByRole('button', { name: /estou pronto/i }).first()).toBeVisible({ timeout: 20_000 });
    host.send('configure', { rounds: 1, pickMs: 10_000 });
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /estou pronto/i }).first().click();
    await page.waitForTimeout(500);
    host.send('start');
    // 1 rodada: mostra, escolhe (10 s), revela e vai ao pódio
    await expect(page.getByTestId('room-final')).toBeVisible({ timeout: 70_000 });
    await page.waitForTimeout(900);
    await expect(page.getByTestId('final-podium')).toBeVisible();
    await expect(page.getByRole('button', { name: /jogar de novo/i })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // visitante: o convite para criar conta é um popup (uma vez), sem texto de ranking nem de histórico
    await expect(page.getByTestId('guest-popup')).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('guest-popup')).not.toContainText(/ranking|histórico/i);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/final-sala-popup-${size.name}.png` });
    await page.getByRole('button', { name: 'Agora não' }).click();
    await expect(page.getByTestId('guest-popup')).toHaveCount(0);
    await page.screenshot({ path: `test-results/final-sala-${size.name}.png` });
    await host.leave();
  });
}
