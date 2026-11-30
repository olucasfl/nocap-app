import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { DEVICES, measure, setDevice } from './mobile-lib';

/**
 * Interações em sala (spec 091) em tamanho de celular, com as áreas seguras emuladas: lobby com selo e cartão da pessoa,
 * "por que não posso começar", chat com sugestão de @, partida vista por quem assiste, folha Pessoas e a tela final de
 * quem assiste. Mesmo preparo do mobile-online.spec.ts (E2E_ROOMS=1, sala em 3340, vite em 5180).
 * ONLINE_DEV filtra aparelhos; ONLINE_OUT muda a pasta de saída.
 */
test.skip(!process.env.E2E_ROOMS, 'precisa do servidor de salas (E2E_ROOMS=1)');
const OUT = process.env.ONLINE_OUT ?? 'test-results/mobile-social';
const only = (process.env.ONLINE_DEV ?? 'se,pixel,se-land,iph15-land,ipad').split(',');

async function nick(page: Page, name: string) {
  await page.getByRole('dialog').locator('input').first().fill(name);
  await page.getByRole('button', { name: 'Entrar na sala' }).click();
}

for (const d of DEVICES.filter((x) => only.includes(x.name))) {
  test(`social ${d.name}`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'desktop', 'um projeto basta');
    test.setTimeout(240_000);
    mkdirSync(OUT, { recursive: true });
    const report: string[] = [];
    const mk = async () => {
      const ctx = await browser.newContext({ locale: 'pt-BR', viewport: { width: d.w, height: d.h } });
      const p = await ctx.newPage();
      await p.addInitScript(() => localStorage.setItem('nocap-mute', '1'));
      const cdp = await ctx.newCDPSession(p);
      await setDevice(p, cdp, d);
      return p;
    };
    const check = async (label: string, p: Page) => {
      await p.waitForTimeout(600);
      await p.screenshot({ path: `${OUT}/${label}-${d.name}.png` });
      for (const m of await measure(p, d)) report.push(`${label}: ${m}`);
    };
    const dismiss = (p: Page) => p.getByRole('button', { name: 'Agora não' }).click({ timeout: 6000 }).catch(() => undefined);

    const A = await mk();
    await A.goto('/minigolf');
    await dismiss(A);
    await A.getByTestId('mg-online').click();
    await A.getByTestId('mg-create').click();
    await nick(A, 'Ana');
    await A.waitForURL(/\/sala\//);
    const code = A.url().split('/sala/')[1]!.slice(0, 4);
    const B = await mk();
    await B.goto('/minigolf');
    await dismiss(B);
    await B.getByTestId('mg-online').click();
    await B.getByTestId('mg-code').fill(code);
    await B.getByRole('button', { name: 'Entrar', exact: true }).click();
    await nick(B, 'Bia');
    await B.waitForURL(/\/sala\//);
    await expect(A.getByTestId('golf-lobby').locator('li')).toHaveCount(2, { timeout: 20_000 });

    // lobby: lista com selo, cartão da pessoa e o aviso "por que não posso começar"
    await check('lobby', A);
    await A.locator('.lb3-tile', { hasText: 'Bia' }).getByTestId('tile-open').click();
    await expect(A.getByTestId('player-card')).toBeVisible();
    await check('cartao', A);
    await A.getByRole('button', { name: 'Fechar' }).click();
    await A.getByRole('button', { name: /começar/i }).first().click({ force: true });
    await expect(A.getByTestId('why-dialog')).toBeVisible();
    await check('por-que', A);
    await A.getByRole('button', { name: 'Entendi' }).click();

    // chat com sugestão de @
    await A.getByText('Chat', { exact: true }).first().click();
    const input = A.getByLabel('Mensagem');
    await input.click();
    await input.pressSequentially('oi @B', { delay: 30 });
    await expect(A.getByTestId('chat-mentions')).toBeVisible();
    await check('chat-mencao', A);
    await A.getByText(/^jogadores/i).first().click();

    // partida: quem assiste vê o jogo, e a folha Pessoas abre
    await B.getByRole('button', { name: /estou pronto/i }).first().click();
    await A.getByRole('button', { name: /começar/i }).first().click({ timeout: 20_000 });
    await expect(A.getByTestId('golf-time')).toBeVisible({ timeout: 25_000 });
    const C = await mk();
    await C.goto(`/sala/${code}`);
    await nick(C, 'Caio');
    await expect(C.getByTestId('watch-offer')).toBeVisible({ timeout: 20_000 });
    await check('assistir-oferta', C);
    await C.getByTestId('watch-offer').click();
    await expect(C.getByTestId('golf-spectate')).toBeVisible({ timeout: 30_000 });
    await check('assistir-golf', C);
    await A.getByTestId('room-chat-btn').click();
    await A.getByTestId('dock-tab-people').click();
    await check('pessoas', A);

    // fim: a tela de quem assiste
    await A.getByRole('button', { name: /fechar o chat/i }).click().catch(() => undefined);
    await A.getByTestId('golf-board-btn').click({ force: true });
    await A.getByTestId('golf-end').click();
    await expect(C.getByTestId('sp-final')).toBeVisible({ timeout: 25_000 });
    await check('assistir-final', C);

    writeFileSync(`${OUT}/social-${d.name}.json`, JSON.stringify(report, null, 1));
    expect(report, report.join('\n')).toEqual([]);
  });
}
