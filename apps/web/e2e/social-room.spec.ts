import { expect, test, type Page } from '@playwright/test';

/**
 * Interações na sala (spec 091, fase 1) com duas janelas de verdade: o chat só existe na aba (nada flutuante no lobby),
 * "Começar" bloqueado explica o motivo, o selo de amizade e o cartão da pessoa, e o líder tira alguém da sala.
 * Só roda com `E2E_ROOMS=1` (mesmo preparo de golf-online.spec.ts).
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

test('sala: sem chat solto, motivo de não começar, cartão da pessoa e expulsar', async ({ browser }) => {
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

  // o chat é a aba: nenhum botão amarelo flutuante no lobby, nas duas janelas
  await expect(A.getByTestId('room-chat')).toHaveCount(0);
  await expect(B.getByTestId('room-chat')).toHaveCount(0);

  // Começar sem todo mundo pronto: o botão ainda recebe o toque e explica quem falta
  // (aria-disabled: o Playwright esperaria para sempre um botão "apagado", mas a pessoa consegue tocar)
  await A.getByRole('button', { name: /começar/i }).first().click({ force: true });
  await expect(A.getByTestId('why-dialog')).toBeVisible();
  await expect(A.getByTestId('why-dialog')).toContainText(/ainda não deu pronto/i);
  await expect(A.getByTestId('why-dialog')).toContainText('Bia');
  await A.getByRole('button', { name: 'Entendi' }).click();

  // a Bia é visitante (entrou só com apelido): o selo aparece na lista e no cartão, sem pedido de amizade
  const tileBia = A.locator('.lb3-tile', { hasText: 'Bia' });
  await expect(tileBia.getByTestId('tile-rel')).toHaveText(/visitante/i);
  await tileBia.getByTestId('tile-open').click();
  await expect(A.getByTestId('player-card')).toBeVisible();
  await expect(A.getByTestId('pc-badge')).toHaveText(/visitante/i);
  await A.waitForTimeout(500);
  await A.screenshot({ path: 'test-results/player-card.png' });

  // tirar da sala: pede confirmação e a Bia sai
  await A.getByTestId('pc-kick').click();
  await A.getByTestId('pc-kick-confirm').click();
  await expect(A.getByTestId('golf-lobby').locator('li')).toHaveCount(1, { timeout: 15_000 });
  await expect(B).not.toHaveURL(/\/sala\//, { timeout: 15_000 });
});
