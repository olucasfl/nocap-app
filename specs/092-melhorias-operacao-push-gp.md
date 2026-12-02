# Spec 092: Operação, avisos no celular (push), Fox GP e espectador do Impostor

Pedido do Lucas (02/12/2026), itens 1, 2, 3, 5, 6, 7, 9, 16 e 18 da lista de melhorias. Status: **feita (02/12/2026), exceto o item 9 (notificações push), que está na branch `feat/notification` e ainda não foi para a `main`.** Falta calibrar o peso da liderança jogando (seção 7).

## 1. Itens e o que muda

| # | Item | Resumo |
|---|---|---|
| 1 | Site e API em versões diferentes | A API diz o que sabe fazer; o site avisa "servidor desatualizado" antes de falhar; passo de deploy documentado |
| 2 | Testes de integração das salas | Corrigir o descompasso de versões do Colyseus e rodar na CI |
| 3 | Erros de lint antigos | Zerar o lint e fazer a CI barrar novos |
| 5 | Presença que mente | Sala fechada some do "Entrar na sala dele"; aviso claro quando já acabou |
| 6 | Fox GP no meio da corrida | Quem chega com a corrida rolando **só assiste** |
| 7 | Erros por código | Telas decidem pelo `RoomErrorCode`, não pelo texto |
| 9 | Notificações push completas | iPhone e Android, convite de sala e sequência de dias em risco, liga e desliga no perfil |
| 16 | Espectador do Impostor | Cena própria (mesa, fala, votos), sem nada secreto |
| 18 | Fox GP | Calibrar o Arcade e **nova regra: o líder da corrida é mais lento** (sem tornar impossível) |

Ordem de entrega e dependências estão na seção 5.

## 2. Estado de hoje (medido no código)

- **Versões (1):** o site e a API são publicados à parte (Vercel e Render). A rota nova de salvar o perfil só existe na API nova; com a API velha o site mostra "404" só depois de a pessoa tentar. Não há como o site saber a versão da API.
- **Integração (2):** 10 arquivos `*.integration.test.ts` em `apps/api/src/rooms/` falham ao carregar com `@colyseus/core não exporta initializeRoomCache`: o `@colyseus/redis-driver` instalado é de uma geração mais nova que o `@colyseus/core`. Aparece quando a instalação não segue o `pnpm-lock.yaml`.
- **Lint (3):** cerca de 28 erros herdados (regras `react-hooks` não definidas, variáveis sem uso em `foxshot` e `ping`).
- **Presença (5):** `PresenceBeat` manda o batimento a cada 20 s (`PING_MS`) com `{state:'room', code}`. Ao sair ou fechar a sala o código só some no batimento seguinte, e o servidor guarda a atividade em memória por até 100 s (`ONLINE_MS`).
- **Fox GP (6, 18):** `FoxGpRoomEngine.joinableInPlay` aceita gente no meio da corrida (entra jogando). O Arcade usa `GP_ARC_*` em `packages/games/src/foxgp/constants.ts` (`GP_ARC_VMAX = 34`, etc.), com vácuo e DRS no `world.ts`. Há vários `[AJUSTAR]` por calibrar.
- **Erros (7):** o servidor já manda `error` + `errorCode` (spec 091). O cliente guarda `messageCode`, mas só `WatchOffer` usa; o resto compara texto (`joinErrorMessage`, `inviteIsDead`, `canWatchError`).
- **Push (9):** não existe service worker próprio (o `VitePWA` usa `registerType: 'prompt'`, só cache), nem tabela de assinaturas, nem agendador na API (não há `@nestjs/schedule`). O "dias seguidos" vem de `dailyStreak(visitDays, hoje)` (`matches.service.ts`, `stats.visit`).
- **Impostor (16):** quem assiste cai em `SpectatorRoom`, só com o ranking da sessão.

## 3. Decisões que precisam de "sim" explícito (RULES.md)

1. **Banco (item 9):** tabela nova `push_subscriptions` (migration `0012`, só cria; nada destrutivo). Sem ela não há como mandar push. Comando pronto na etapa 9.2.
2. **Dependência (item 9):** `web-push` na API (envio padrão Web Push/VAPID). Fora da stack do brief, então pergunto.
3. **Segredos (item 9):** par de chaves VAPID. A **pública** o site recebe sozinho pelo `GET /meta` (campo `pushKey`, sem variável no site); a **privada** e o contato (`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) ficam só nas variáveis do Render. Nunca em arquivo versionado. Eu gero o par com um comando e você cola no painel.
4. **Agendador (item 9):** o plano grátis do Render **dorme** sem acesso, então um relógio dentro da API não dispara. A lembrança de sequência precisa de um gatilho de fora: um **Cron Job do Render** ou um **GitHub Actions agendado** chamando `POST /internal/push/streak` com um segredo (`CRON_SECRET`). Recomendo o GitHub Actions (grátis, sem mexer no plano). Qual você prefere?
5. **Service worker (item 9):** trocar o PWA de "só cache" para um service worker nosso (`injectManifest`), que mantém o cache atual e acrescenta o push. Muda o jeito como o app atualiza; testo antes de lançar.

## 4. Itens em detalhe

### 1. Versão do servidor visível

- **API:** `GET /meta` (sem login) devolve `{ commit, features: string[] }`. `commit` vem de `RENDER_GIT_COMMIT`; `features` é uma lista fixa no código (`profile`, `push`, `room-codes`, ...). Cada recurso novo que o site exige entra aqui.
- **Site:** `lib/server-meta.ts` busca `/meta` uma vez por sessão (e ao abrir telas que dependem de recurso novo). `useServerFeature('profile')` devolve `true`, `false` ou `unknown` (API fora do ar ou velha demais para ter `/meta`).
- **Tela:** o editor do perfil, e depois as configurações de push, mostram "O servidor ainda está sendo atualizado. Tente de novo em alguns minutos." com o botão Salvar desligado, em vez de deixar tentar e falhar. Sem `/meta` (API antiga) conta como `false`.
- **Documentação:** `docs/DEPLOY.md` ganha "ordem de publicar": API primeiro (esperar o Render ficar verde), site depois; checar `/meta`.
- **Testes:** unitário de `useServerFeature` (3 estados) e e2e do perfil com `/meta` sem `profile`.

### 2. Integração das salas na CI

- **Causa e correção:** alinhar `@colyseus/core`, `@colyseus/redis-driver` e `@colyseus/redis-presence` na mesma versão (no `apps/api/package.json`, seguindo o `pnpm-lock.yaml`) e fixar `pnpm install --frozen-lockfile` como único jeito de instalar.
- **CI:** conferir o que já existe em `.github/workflows`; criar/ajustar um fluxo com `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm typecheck`, `pnpm lint` e `pnpm test` (inclui os testes de integração, com `poolMatchGlobs` em threads).
- **Pronto quando:** os 10 testes de integração passam localmente e na CI.

### 3. Lint zerado

- Rodar `pnpm lint`, agrupar por regra, corrigir à mão (sem `eslint-disable` em massa). As regras `react-hooks` não definidas são de plugin ausente na configuração: instalar/ativar o plugin já presente no repositório, não desligar a regra.
- A CI passa a falhar com qualquer erro de lint novo.
- **Pronto quando:** `pnpm lint` sai com 0 erros.

### 5. Presença que não mente

- **Sair/fechar:** ao sair da sala ou ser expulso, o site manda um batimento imediato com `menu`; ao fechar a sala, o servidor limpa a atividade `room` de quem estava nela (`PresenceService.clearRoom(code)` chamado em `onDispose` da sala e no `evict`).
- **Entrar na sala dele:** antes de entrar, o botão consulta `GET /rooms/:code/open` (sala existe? em lobby, em partida, cheia?) e mostra "Essa sala já acabou" ou oferece **Assistir** (partida em andamento) com o `WatchOffer` atual.
- **Frescor:** o batimento sobe a cada 15 s e também ao entrar/sair de sala; o "online" continua com 100 s de tolerância.
- **Testes:** unitário (`clearRoom` limpa só a atividade daquela sala) e e2e (amigo em sala fechada: botão mostra o aviso).

### 6. Fox GP: chegou no meio da corrida, só assiste

- `FoxGpRoomEngine.joinableInPlay` passa a valer só no lobby (fica falso na classificação, no grid e na corrida). Quem chega depois cai no caminho de espectador da spec 091: `entry.watch`, `GpRoomPlay` em modo espectador.
- O convite com a partida rolando já entra assistindo (`invite.playing`).
- **Testes:** engine (entrar na corrida é recusado como jogador e aceito como espectador), e2e `spectate-scenes` volta a cobrir `foxgp` (hoje é pulado).

### 7. Erros por código em todas as telas

- `lib/room-errors.ts`: tabela `RoomErrorCode -> { texto, acao }`. As telas passam a usar o código (`messageCode`) e só caem no texto do servidor quando o código é `GENERIC`.
- **Entrada na sala:** o servidor devolve `ServerError(409, "CODE|mensagem")` (o cliente separa; texto antigo sem `CODE|` continua valendo pela regra por texto, para sites desatualizados).
- Migrar `joinErrorMessage`, `inviteIsDead`, `canWatchError`, `WhyDialog` (motivos), `RoomConflictDialog` e o aviso de expulsão.
- **Testes:** unitários da tabela e do parser `CODE|mensagem`; os e2e atuais seguem passando.

### 9. Notificações push (sistema completo)

**O que chega:** (a) convite de sala; (b) "sua sequência de N dias acaba hoje" (lembrete) e, no dia seguinte, aviso curto de que perdeu, se a pessoa deixou ligado. Nada além disso.

**Servidor**
- Tabela `push_subscriptions` (`id`, `user_id`, `endpoint` único, `p256dh`, `auth`, `ua` curto, `created_at`, `last_ok_at`; o fuso não é guardado porque o dia das sequências é o de São Paulo para todos). Preferências por tipo ficam em `user_prefs.data.push = { invites: boolean, streak: boolean }` (padrão ligado), sem migração extra.
- `PushModule`: `POST /me/push/subscribe`, `DELETE /me/push/subscribe` (por endpoint), `GET/PUT /me/prefs/push`, `POST /internal/push/streak` (protegido por `CRON_SECRET`, chamado pelo agendador).
- Envio feito por nós com `node:crypto` (RFC 8291 e RFC 8292, conferido com o exemplo do próprio RFC), sem dependência nova; resposta 404/410 apaga a assinatura. Limite: no máximo 1 push de convite por pessoa a cada 20 s, 1 de sequência por dia.
- **Convite:** ao criar o convite (`invites.service.send`), se o convidado está **offline** (sem batimento recente) e tem assinatura e `invites: true`, manda push "@fulano te chamou para uma sala de Mini Golf", que ao tocar abre `/sala/CODIGO`. Online não recebe push (já vê o aviso no app).
- **Sequência:** o gatilho roda 1 vez por hora; para cada assinatura cuja hora local está entre 19h e 20h e que tem sequência >= 2 dias e ainda não visitou hoje (`visitDays`), manda o lembrete. O aviso de "perdeu" sai na primeira hora local depois da virada. Sem visitar, sem repetição.

**Site**
- **Service worker nosso** (seção 3, item 5): mantém o cache atual e trata os eventos `push` (mostra a notificação com título, texto, ícone e destino) e `notificationclick` (abre ou foca o app no destino).
- **Android e computador:** depois da primeira entrada com conta (e não na primeira tela), aparece **um** popup "Ligar os avisos?" (Pop Brutal, "Ligar" / "Agora não", e "Agora não" só volta a perguntar depois de 14 dias). O navegador **exige um toque** para pedir a permissão, então não dá para ligar sozinho; mas se a permissão já estiver concedida, o app assina em silêncio, sem popup.
- **iPhone:** o push só funciona com o app **instalado na Tela de Início** (iOS 16.4 ou mais novo). Fora do app instalado o popup mostra o passo a passo ("Compartilhar" > "Adicionar à Tela de Início") com a imagem; dentro do app instalado mostra o mesmo botão "Ligar".
- **Perfil:** seção "Notificações" com um interruptor geral ("Notificações neste aparelho") (liga/desliga a assinatura deste aparelho) e dois interruptores (Convites de sala, Sequência de dias). Se a permissão estiver negada no navegador, mostra como liberar. Usa `useServerFeature('push')` (item 1) para não mostrar nada com a API velha.
- **Privacidade:** o texto do push nunca traz código de sala além do link de destino, nem nome de quem não é amigo (convite de quem não é amigo vem como "alguém te chamou").

**Testes**
- API: assinatura (criar, repetir, apagar), preferências, regra de horário e de "já visitou hoje", limite por pessoa, apagar em 410; tudo com envio falso (sem rede).
- Site: popup (aparece uma vez, respeita os 14 dias), iOS fora do app (mostra o guia), perfil (interruptores salvam), com `Notification` e `PushManager` simulados no Playwright.
- Manual (depende de aparelho real, não dá para automatizar): Android Chrome, iPhone instalado e computador.

### 16. Espectador do Impostor

- Nova `ImpostorSpectator` (substitui o placar solto para esse jogo): mesa com as fichas de todos, quem está falando, a ordem, as pistas já ditas, quem já votou (sem dizer em quem, até a revelação) e o resultado. **Nunca** mostra papéis, palavra secreta nem quem é impostor antes do resultado público.
- O servidor já manda `mesa.participants/order/clues/voted/stage` a todos; só o papel é por pessoa. Conferir `extraSnapshot` do Impostor para não vazar nada ao espectador (teste que garante isso).
- **Testes:** unitário do snapshot do espectador (sem papéis) e e2e `spectate-scenes` com `impostor`.

### 18. Fox GP: calibragem e Arcade com líder mais lento

**Nova regra (Arcade, com e sem poderes): "peso da liderança".** O 1º lugar corre um pouco pior; quanto maior a vantagem, maior a penalidade, com teto. Nada de parede invisível nem de parar o carro:

- Só vale na corrida (não na classificação) e só para quem está em 1º **e** com vantagem sobre o 2º maior que `GP_LEAD_FREE_M` (hoje [AJUSTAR] ~12 m); abaixo disso, nenhuma penalidade.
- Penalidade cresce de forma suave com a vantagem até `GP_LEAD_FULL_M` (~80 m): **velocidade máxima até -7%** e **aceleração até -15%**. Tetos fixos, escolhidos por simulação de bots para o líder ainda poder ganhar com bom pilotamento. (O Arcade não tem vácuo, então não há bônus de vácuo para quem vem atrás.)
- Some assim que o 2º chega perto (suave, sem "degrau"). Não se aplica no Realista.
- A mesma conta roda no `world.ts` compartilhado (servidor e aparelhos iguais), para bot e gente; no online é uma **regra da sala** ("Ajuda para quem está atrás", ligada por padrão, só o líder muda) e no offline uma opção na tela inicial.
- HUD: uma faixa discreta "Peso da liderança" com ícone só quando está valendo, para a pessoa entender por que ficou mais lenta.
- Valores em `constants.ts` como `GP_LEAD_*`, marcados `[AJUSTAR]` até calibrar.

**Calibragem (sobrescreve os `[AJUSTAR]` conhecidos):**
- Rodar partidas simuladas com bots (já existem em `bots.ts`) em todas as pistas do Arcade, com e sem a regra, e medir: tempo de volta, diferença final entre 1º e 2º, quantas ultrapassagens por corrida, e quanto o líder perde. **Meta:** líder ainda vence em pelo menos ~55% das corridas de bots do mesmo nível (a regra aproxima, não vira o jogo), e nenhum bot é "impossível" de ultrapassar nem de vencer.
- Medir o celular como líder com 12 a 20 carros (envio de ~700 KB/s citado no HANDOFF): rodar a sala simulada e anotar uso de rede e quadros do servidor; se passar do limite, reduzir a frequência de envio dos carros distantes. Só dá para fechar com **aparelho real**; a parte do robô eu entrego.
- Ajustar os `[AJUSTAR]` que a simulação mostrar fora da faixa e deixar o resto anotado para a calibragem jogando.

**Testes:** unitários da curva (zero abaixo do mínimo, cresce, respeita os tetos, some perto do 2º, não vale no Realista nem na classificação), teste de simulação de bots (Arcade com/sem regra) e e2e da regra da sala (só o líder muda).

## 5. Passo a passo (ordem de entrega)

Cada etapa termina com testes, commit em `develop` e, quando você pedir, `main`. Marquei o que bloqueia.

**Etapa A, base e limpeza (sem decisão pendente)**
1. Item 3: lint zerado e CI barrando. 
2. Item 2: alinhar versões do Colyseus, passar os 10 testes de integração, CI completa.
3. Item 1: `GET /meta`, `useServerFeature`, aviso no perfil, `docs/DEPLOY.md`.

**Etapa B, salas**
4. Item 7: tabela de códigos de erro e migração das telas; join com `CODE|mensagem`.
5. Item 5: limpar presença ao sair/fechar, checagem antes de "Entrar na sala dele".
6. Item 6: Fox GP só assiste depois que a corrida começou.
7. Item 16: espectador do Impostor (com teste de não vazar papel).

**Etapa C, Fox GP**
8. Item 18a: regra "peso da liderança" no `world.ts` + opção na sala/offline + HUD + testes.
9. Item 18b: simulações de bots, medição de rede com 12 a 20 carros, ajuste dos `[AJUSTAR]`.

**Etapa D, push (depende dos "sim" 1 a 5 da seção 3)**
10. 9.1 service worker nosso (cache atual + eventos de push), testado sozinho.
11. 9.2 migration `0012_push_subscriptions` + `PushModule` (assinar, apagar, preferências), com testes de API. Comando: `pnpm --filter api db:generate` e, só com o seu "sim", `pnpm db:migrate`.
12. 9.3 envio do convite para quem está offline.
13. 9.4 gatilho de sequência (`/internal/push/streak`) + fluxo agendado no GitHub Actions (ou Cron do Render, o que você escolher) + `CRON_SECRET`.
14. 9.5 popup (Android/computador) e guia iPhone; 9.6 seção "Notificações" no perfil.
15. 9.7 teste manual em aparelhos reais (Android, iPhone instalado, computador) com o passo a passo escrito em `docs/`.

**Fechamento**
16. Varredura mobile (`mobile-audit`, `mobile-social`) com as telas novas (popup de push, avisos do perfil, espectador do Impostor, faixa do HUD do GP).
17. Atualizar spec 091/092, `specs/INDEX.md`, `ARCHITECTURE.md`, `docs/ROADMAP.md` e o HANDOFF.

## 6. Riscos

- **iPhone:** sem o app instalado na Tela de Início não existe push; o guia de instalação é parte do item, não detalhe.
- **Render grátis:** a primeira chamada depois de dormir pode levar ~50 s; o gatilho da sequência precisa tolerar isso (tentar de novo uma vez).
- **Peso da liderança:** mexe na sensação de corrida; por isso o teto baixo, a faixa no HUD e a opção de desligar.
- **Push e privacidade:** textos curtos, sem dados de quem não é amigo; a pessoa pode desligar tudo no perfil e a assinatura é apagada.

## 7. O que foi feito e o que falta (02/12/2026)

> **Item 9 (push):** o código está pronto e testado na branch `feat/notification` (migration `0012`, `apps/api/src/push/`, service worker, popup, seção Notificações no perfil, agendador e `docs/DEPLOY.md`), separado da `main` por decisão do Lucas até configurar chaves e testar em aparelho real. Na `main` não há push.

**Feito e testado:** 1 (`GET /meta`, `useServerFeature`, aviso no editor, `docs/DEPLOY.md`), 2 (os 10 arquivos de integração passam; CI em `.github/workflows/ci.yml`), 3 (lint com 0 erros), 5 (`clearRoom`, `GET /me/room/open/:code`, aviso "Essa sala já acabou", batimento a cada 15 s), 6 (Fox GP só assiste com a corrida andando), 7 (`CODIGO|mensagem` na entrada e `errorCode` na sala; as telas decidem por código), 16 (espectador do Impostor com a mesa pública, sem papel nem palavra: teste no motor), 18 (regra "peso da liderança", simulação de bots e medição de rede: 12 carros e 12 pessoas = 301 KB/s; 20 carros e 12 pessoas = 456 KB/s; 20 carros e 4 pessoas = 125 KB/s) e 9 (envio, assinaturas, preferências, convite offline, gatilho de sequência, popup, guia do iPhone, perfil).

**Falta (precisa de você ou de aparelho real):**
- Aplicar a migration `0012_push_subscriptions` (`pnpm db:migrate`) e configurar `VAPID_*` e `CRON_SECRET` no Render, mais `API_URL` e `CRON_SECRET` nos segredos do GitHub (passo a passo em `docs/DEPLOY.md`).
- Testar o push em Android, iPhone instalado e computador (nada disto roda sem aparelho).
- Calibrar o peso da liderança jogando (`GP_LEAD_*` seguem `[AJUSTAR]`); e medir um celular de verdade como líder (a rede foi medida por simulação do JSON do estado).
- Espectador do Impostor e do Fox GP (lado do site) sem e2e com gente de verdade; o e2e `spectate-scenes` cobre Ping, Atravessa!, Desmorona! e as rodadas, mas Impostor e Fox GP ficaram só nos testes de motor.
- `e2e/foxgp.spec.ts` tem testes que já falhavam antes (esperam o Arcade como padrão da tela inicial; o padrão é Realista).
