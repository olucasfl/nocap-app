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

async function twoInRoom(browser: import('@playwright/test').Browser, widthA = 1100) {
  const mk = async (width = 1100) => {
    const ctx = await browser.newContext({ viewport: { width, height: 700 }, locale: 'pt-BR' });
    const p = await ctx.newPage();
    await p.addInitScript(() => localStorage.setItem('nocap-mute', '1'));
    return p;
  };
  const A = await mk(widthA);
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
  return { A, B };
}

test('chat: menção com @, digitando, contador na aba, aviso de entrada e passar a liderança', async ({ browser }) => {
  // a Ana num aparelho estreito (abas): é onde o contador da aba Chat aparece
  const { A, B } = await twoInRoom(browser, 700);
  // aviso de entrada no chat da líder
  await A.getByText('Chat', { exact: true }).first().click();
  await expect(A.locator('.ch-sys', { hasText: 'Bia entrou na sala' })).toBeVisible();
  // a Ana volta para Jogadores; a Bia escreve no chat marcando a Ana
  await A.getByText(/^jogadores/i).first().click();
  await B.getByText('Chat', { exact: true }).first().click();
  const input = B.getByLabel('Mensagem');
  await input.click();
  await input.pressSequentially('oi @An', { delay: 40 });
  // sugestão de @ com a Ana
  await expect(B.getByTestId('chat-mentions')).toContainText('@Ana');
  await B.getByTestId('chat-mentions').getByRole('option', { name: '@Ana' }).click();
  await expect(input).toHaveValue('oi @Ana ');
  // enquanto a Bia digita, a Ana (em outra aba) vê "Bia está digitando…" ao abrir o chat
  await A.getByText('Chat', { exact: true }).first().click();
  await input.pressSequentially('vamos?', { delay: 60 });
  await expect(A.getByTestId('chat-typing')).toContainText('Bia está digitando');
  await A.getByText(/^jogadores/i).first().click();
  await input.press('Enter');
  // a Ana vê o contador "@1" na aba Chat (foi marcada) e, ao abrir, a marcação destacada
  await expect(A.locator('[role="tab"], .lb3-tab, button', { hasText: /^Chat\s*@1/ }).first()).toBeVisible({ timeout: 10_000 });
  await A.getByText(/^Chat/).first().click();
  await expect(A.locator('.ch-at.me')).toHaveText('@Ana');

  // passar a liderança: pelo cartão da Bia
  await A.getByText(/^jogadores/i).first().click();
  await A.locator('.lb3-tile', { hasText: 'Bia' }).getByTestId('tile-open').click();
  await A.getByTestId('pc-host').click();
  await A.getByTestId('pc-host-confirm').click();
  await expect(B.getByRole('button', { name: /começar/i }).first()).toBeVisible({ timeout: 10_000 });
  await expect(A.getByRole('button', { name: /começar/i })).toHaveCount(0);
  await A.getByText('Chat', { exact: true }).first().click();
  await expect(A.locator('.ch-sys', { hasText: 'Bia agora é líder' })).toBeVisible();
});

test('em partida: o líder tira alguém pelo botão da sala (Pessoas) e a pessoa vê o motivo', async ({ browser }) => {
  const { A, B } = await twoInRoom(browser);
  await B.getByRole('button', { name: /estou pronto/i }).first().click();
  await A.getByRole('button', { name: /começar/i }).first().click({ timeout: 20_000 });
  await expect(A.getByTestId('golf-time')).toBeVisible({ timeout: 20_000 });
  // botão da sala na partida: abre a folha e a aba Pessoas
  await A.getByTestId('room-chat-btn').click();
  await A.getByTestId('dock-tab-people').click();
  await expect(A.getByTestId('people-list')).toContainText('Bia');
  await A.getByTestId('pl-open').first().click();
  await expect(A.getByTestId('player-card')).toBeVisible();
  await A.getByTestId('pc-kick').click();
  await A.getByTestId('pc-kick-confirm').click();
  await expect(B).not.toHaveURL(/\/sala\//, { timeout: 15_000 });
  await expect(B.getByText(/líder tirou você/i)).toBeVisible({ timeout: 10_000 });
});

test('assistir: entra numa sala em partida sem vaga, vê o jogo, não age e vê o resultado no fim', async ({ browser }) => {
  const { A, B } = await twoInRoom(browser);
  await B.getByRole('button', { name: /estou pronto/i }).first().click();
  await A.getByRole('button', { name: /começar/i }).first().click({ timeout: 20_000 });
  await expect(A.getByTestId('golf-time')).toBeVisible({ timeout: 20_000 });
  const code = A.url().split('/sala/')[1]!.slice(0, 4);

  // uma terceira pessoa abre o link: a partida já começou, e ela pode assistir
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 }, locale: 'pt-BR' });
  const C = await ctx.newPage();
  await C.addInitScript(() => localStorage.setItem('nocap-mute', '1'));
  await C.goto(`/sala/${code}`);
  await nick(C, 'Caio');
  await expect(C.getByTestId('watch-offer')).toBeVisible({ timeout: 15_000 });
  await C.getByTestId('watch-offer').click();
  // a partida de verdade, em modo espectador: sem aviso de mira, com a barra "assistindo" e as pessoas
  await expect(C.getByTestId('golf-spectate')).toBeVisible({ timeout: 25_000 });
  await expect(C.locator('.mg-hint')).toHaveCount(0);
  await expect(C.getByTestId('golf-strokes')).toHaveCount(0);
  await C.waitForTimeout(500);
  await C.screenshot({ path: 'test-results/spectator-golf.png' });
  // os jogadores veem quem está assistindo (aba Pessoas) e o aviso no chat
  await A.getByTestId('room-chat-btn').click();
  await A.getByTestId('dock-tab-people').click();
  await expect(A.getByTestId('pl-watchers')).toContainText('1 pessoa assistindo');
  // quem assiste não ocupou vaga: a sala continua com 2 jogadores
  await expect(A.getByTestId('dock-tab-people')).toContainText('2');

  // fim: o líder encerra e quem assiste vê o resultado final na tela de espectador
  await A.getByRole('button', { name: /fechar|×/i }).first().click().catch(() => undefined);
  await A.getByTestId('golf-board-btn').click({ force: true });
  await A.getByTestId('golf-end').click();
  await expect(C.getByTestId('spectator-room')).toBeVisible({ timeout: 20_000 });
  await expect(C.getByTestId('sp-final')).toBeVisible();
  await C.screenshot({ path: 'test-results/spectator-final.png' });
  // celular em pé: nada corta nem rola para o lado, e as ações ficam à vista
  await C.setViewportSize({ width: 390, height: 844 });
  await C.waitForTimeout(400);
  expect(await C.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(C.getByTestId('sp-join')).toBeInViewport();
  await C.screenshot({ path: 'test-results/spectator-final-mobile.png' });
});
