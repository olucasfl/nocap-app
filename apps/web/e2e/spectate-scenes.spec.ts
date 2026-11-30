import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Assistir de verdade (spec 091, item 12): quem assiste Fox GP, Ping Fox!, Atravessa! e Desmorona! vê a cena da partida
 * (a mesma câmera de quem joga, sem agir) em vez de só a tabela. Precisa do servidor de salas (E2E_ROOMS=1).
 */
test.skip(!process.env.E2E_ROOMS, 'precisa do servidor de salas (E2E_ROOMS=1)');
test.beforeEach(({ page: _p }, info) => {
  test.skip(info.project.name !== 'desktop', 'um projeto basta');
});
test.setTimeout(180_000);

async function nick(page: Page, name: string) {
  await page.getByRole('dialog').locator('input').first().fill(name);
  await page.getByRole('button', { name: 'Entrar na sala' }).click();
}
const mk = async (browser: Browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 }, locale: 'pt-BR' });
  const p = await ctx.newPage();
  await p.addInitScript(() => localStorage.setItem('nocap-mute', '1'));
  return p;
};
async function home(p: Page) {
  await p.goto('/');
  await p.getByRole('button', { name: 'Agora não' }).click({ timeout: 8000 }).catch(() => undefined);
  await p.getByTestId('hub-room-toggle').click();
}

const GAMES: { id: string; play: string }[] = [
  { id: 'foxgp', play: 'gp-play' },
  { id: 'pingpong', play: 'png-play' },
  { id: 'atravessa', play: 'atr-play' },
  { id: 'desmorona', play: 'dsm-play' },
  { id: 'color', play: 'spectator-stage' },
  { id: 'time', play: 'spectator-stage' },
  { id: 'eco', play: 'spectator-stage' },
];

for (const g of GAMES) {
  test(`assistir ${g.id}: a cena da partida aparece para quem assiste`, async ({ browser }) => {
    const A = await mk(browser);
    await home(A);
    await A.getByTestId('hub-create-room').click();
    await nick(A, 'Ana');
    await A.waitForURL(/\/sala\//);
    const code = A.url().split('/sala/')[1]!.slice(0, 4);
    const B = await mk(browser);
    await home(B);
    await B.getByTestId('hub-room-code').fill(code);
    await B.getByRole('button', { name: 'Entrar', exact: true }).click();
    await nick(B, 'Bia');
    await B.waitForURL(/\/sala\//);
    await A.getByRole('tab', { name: /Jogos/i }).click();
    await A.getByTestId(`pick-${g.id}`).click();
    await expect(A.getByTestId('themed-lobby')).toHaveAttribute('data-game', g.id, { timeout: 20_000 });
    await B.getByRole('button', { name: /ESTOU PRONTO/i }).click();
    await A.getByRole('button', { name: /COMEÇAR/i }).click({ force: true });
    if (g.play !== 'spectator-stage') await A.getByTestId(g.play).waitFor({ timeout: 30_000 });
    else await A.waitForTimeout(1500);

    const C = await mk(browser);
    await C.goto(`/sala/${code}`);
    await nick(C, 'Caio');
    // Fox GP aceita gente no meio da corrida (entra para jogar): só os outros jogos oferecem "assistir"
    test.skip(g.id === 'foxgp', 'Fox GP deixa entrar no meio da corrida');
    await expect(C.getByTestId('watch-offer')).toBeVisible({ timeout: 15_000 });
    await C.getByTestId('watch-offer').click();
    await expect(C.getByTestId(g.play)).toBeVisible({ timeout: 30_000 });
    await expect(C.getByTestId('spectator-room')).toHaveCount(0);
    await C.waitForTimeout(2500);
    await C.screenshot({ path: `test-results/spectate-${g.id}.png` });
    const errors: string[] = [];
    C.on('pageerror', (e) => errors.push(e.message));
    await C.waitForTimeout(1500);
    expect(errors).toEqual([]);
  });
}
