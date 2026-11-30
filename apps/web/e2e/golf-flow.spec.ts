import { expect, test, type Page } from '@playwright/test';

/**
 * Mini Golf em sala com DUAS janelas de verdade (spec 082): criar a sala pela tela do Mini Golf, entrar por código, regras,
 * contagem, tacada (a de uma janela aparece na outra), placar no TAB e o pódio quando o líder encerra. Só roda com
 * `E2E_ROOMS=1` (mesmo preparo de foxgp-online.spec.ts):
 *
 *   pnpm --filter api exec esbuild scripts/rooms-only.ts --bundle --platform=node --outfile=/tmp/rooms-only.cjs && node /tmp/rooms-only.cjs
 *   VITE_API_URL=http://localhost:3340 pnpm --filter web exec vite --port 5180 --strictPort
 *   E2E_ROOMS=1 E2E_PORT=5180 pnpm --filter web exec playwright test e2e/golf-online.spec.ts --project=desktop
 */
test.skip(!process.env.E2E_ROOMS, 'precisa do servidor de salas (E2E_ROOMS=1)');
test.beforeEach(({ page: _page }, info) => {
  test.skip(info.project.name !== 'desktop', 'um projeto basta');
});
test.setTimeout(120_000);

async function nick(page: Page, name: string) {
  await page.getByRole('dialog').locator('input').first().fill(name);
  await page.getByRole('button', { name: 'Entrar na sala' }).click();
}

test.setTimeout(300_000);

/**
 * Dá tacadas fracas seguidas, esperando a bola parar entre uma e outra (o aviso de mira volta quando ela pára), até a
 * bola entrar ou acabarem as 16 tacadas. Devolve o texto da cena do resultado (que dura 3 s) se a pegou.
 */
async function shootUntilDone(page: Page): Promise<string> {
  const cv = page.locator('canvas').first();
  const box = (await cv.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height * 0.63;
  const scene = page.getByTestId('golf-holed');
  const spectate = page.getByTestId('golf-spectate');
  const hint = page.locator('.mg-hint');
  let text = '';
  const done = async () => {
    if (await scene.isVisible()) text = await scene.innerText();
    return (await scene.isVisible()) || (await spectate.isVisible());
  };
  for (let i = 1; i <= 16; i++) {
    await expect(hint.or(scene).or(spectate)).toBeVisible({ timeout: 40_000 });
    if (await done()) break;
    // a câmera ainda está chegando na bola parada: espera assentar para o clique cair em cima dela
    await page.waitForTimeout(1500);
    if (await done()) break;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 70, { steps: 4 });
    await page.mouse.up();
    // olha a cena do resultado enquanto a bola rola (ela só dura 3 s)
    for (let k = 0; k < 14; k++) {
      await page.waitForTimeout(250);
      if (await done()) return text;
    }
  }
  await expect(scene.or(spectate)).toBeVisible({ timeout: 30_000 });
  await done();
  return text;
}

test('fim de buraco: cena de acerto, espectador, tabela na pausa, próximo buraco e ranking com placar completo', async ({ browser }) => {
  const mk = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 }, locale: 'pt-BR' });
    const p = await ctx.newPage();
    await p.addInitScript(() => localStorage.setItem('nocap-mute', '1'));
    return p;
  };
  const A = await mk();
  await A.goto('/minigolf');
  await A.getByRole('button', { name: 'Agora não' }).click({ timeout: 8000 }).catch(() => undefined);
  await A.getByTestId('mg-online').click();
  await A.getByTestId('mg-create').click();
  await nick(A, 'Ana');
  await A.waitForURL(/\/sala\//);
  const code = A.url().split('/sala/')[1]!.slice(0, 4);
  const B = await mk();
  await B.goto('/minigolf');
  await B.getByRole('button', { name: 'Agora não' }).click({ timeout: 8000 }).catch(() => undefined);
  await B.getByTestId('mg-online').click();
  await B.getByTestId('mg-code').fill(code);
  await B.getByRole('button', { name: 'Entrar', exact: true }).click();
  await nick(B, 'Bia');
  await B.waitForURL(/\/sala\//);
  await expect(A.getByTestId('golf-lobby').locator('li')).toHaveCount(2, { timeout: 20_000 });
  await B.getByRole('button', { name: /estou pronto/i }).first().click();
  await A.getByRole('button', { name: /começar/i }).first().click({ timeout: 20_000 });
  await expect(A.getByTestId('golf-time')).toBeVisible({ timeout: 20_000 });
  await expect(B.getByTestId('golf-time')).toBeVisible({ timeout: 20_000 });

  // a Ana taca até a bola entrar (ou acabarem as tacadas): cena do resultado e vira espectadora da Bia, que ainda joga
  const scene = await shootUntilDone(A);
  expect(scene).toMatch(/acertou!|acabou!/i);
  await A.screenshot({ path: 'test-results/golf-cele.png' });
  await expect(A.getByTestId('golf-holed')).toBeHidden({ timeout: 8000 });
  await expect(A.getByTestId('golf-spectate')).toBeVisible();
  await expect(A.getByTestId('golf-spectate')).toContainText(/assistindo/i);
  await expect(A.getByTestId('golf-spectate')).toContainText('Bia');
  await A.screenshot({ path: 'test-results/golf-spectate.png' });
  // quem espectou não consegue tacar
  await expect(A.locator('.mg-hint')).toHaveCount(0);

  // a Bia termina: pausa com a tabela nas duas janelas e, no fim dela, o buraco 2 com a transição
  await shootUntilDone(B);
  await expect(A.getByTestId('golf-cleared')).toBeVisible({ timeout: 20_000 });
  await expect(B.getByTestId('golf-cleared-sheet')).toBeVisible();
  await expect(A.getByTestId('golf-cleared-sheet').locator('tbody tr')).toHaveCount(2);
  await A.screenshot({ path: 'test-results/golf-cleared.png' });
  await expect(A.getByTestId('golf-intro')).toBeVisible({ timeout: 20_000 });
  await expect(A.locator('.mg-name')).toHaveCount(0);
  await expect(A.getByTestId('golf-time')).toBeVisible({ timeout: 20_000 });
  // nomes: no máximo um por bola (nada de nomes velhos parados da fase anterior)
  await expect.poll(async () => A.locator('.mg-name').count(), { timeout: 10_000 }).toBeLessThanOrEqual(2);

  // encerra: ranking final com o placar completo
  await A.getByTestId('golf-board-btn').click();
  await A.getByTestId('golf-end').click();
  await expect(A.getByTestId('golf-final')).toBeVisible({ timeout: 15_000 });
  await expect(A.getByTestId('golf-final-sheet')).toBeVisible();
  await expect(B.getByTestId('golf-final-sheet')).toBeVisible({ timeout: 15_000 });
  await A.screenshot({ path: 'test-results/golf-final.png' });
});
