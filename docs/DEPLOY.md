# Deploy: API no Render, web na Vercel

Plano escolhido pelo Lucas (2026-10-06). O Fly.io deixou de ter plano grátis para conta nova.

## Web (Vercel)

- Projeto apontando para `apps/web` (root directory), framework Vite.
- Build: `pnpm --filter @nocap/web build` (o `turbo` já compila `packages/games` antes). Saída: `apps/web/dist`.
- `apps/web/vercel.json` reescreve todas as rotas para `index.html` (o app é SPA: `/amigos`, `/sala/ABCD`...).
- Variáveis: `VITE_SITE_URL` = URL pública do site (ex.: `https://nocap.vercel.app`, para a prévia do link ao compartilhar) e `VITE_API_URL` = URL pública da API no Render (ex.: `https://nocap-api.onrender.com`). O cliente das salas troca `https` por `wss` sozinho.

## API (Render, Web Service)

- Root: raiz do repositório. Build: `pnpm install --frozen-lockfile && pnpm --filter @nocap/games build && pnpm --filter @nocap/api build`. Start: `pnpm --filter @nocap/api start` (roda `node dist/main.js`).
- Node 22 (ver `.nvmrc`). Porta: o Render define `PORT`, a API já lê.
- Variáveis (nunca no git):
  - `DATABASE_URL` (transaction pooler do Supabase, 6543)
  - `BETTER_AUTH_SECRET` (obrigatória em produção; assina o login **e** as sessões do Tempo: trocar invalida partidas do Tempo em andamento)
  - `API_URL` = URL pública da própria API
  - `WEB_ORIGIN` = URL da Vercel (uma só; previews da Vercel não passam no CORS)
- **Uma instância só.** As salas moram na memória do processo.
- **Salas somem quando o serviço reinicia** (deploy, queda, plano grátis dormindo). Quem estava numa sala volta ao início.

## Plano grátis do Render

- Dorme após 15 min sem tráfego (conta requisição HTTP e mensagem de WebSocket) e leva cerca de 1 min para acordar.
- O Lucas vai usar o **UptimeRobot** chamando `GET /health` a cada 5 min para ele não dormir. Funciona; 750 h grátis por mês cobrem 1 serviço ligado 24 h (~744 h).
- Não há garantia de que o Render aceite isso para sempre. Se for um problema, o plano pago mais barato não dorme.

## Pendências antes de abrir ao público

- **Limite de login por IP:** o Better Auth lê o IP em `X-Forwarded-For` (já configurado). Atrás do Render o primeiro valor é o do cliente, mas ele pode ser forjado. Revisar `advanced.ipAddress.trustedProxies` antes de abrir.
- Limite de buscas em `/users/search` (hoje sem limite além do login).
- Verificação de e-mail e "esqueci a senha" (precisa de provedor de e-mail).

## Ordem de publicar (spec 092)

O site (Vercel) e a API (Render) são publicados à parte; um recurso novo que depende dos dois só funciona quando os dois estão na mesma versão.

1. Publique a **API** primeiro (Render: *Manual Deploy → Deploy latest commit*, se o deploy automático estiver desligado) e espere o status ficar verde.
2. Confira `GET <URL da API>/meta`: ele devolve `{ commit, features }`. O `commit` deve ser o mesmo da `main`, e `features` deve listar o recurso novo.
3. Só depois publique o **site** (Vercel).
4. Se a API ficar para trás, o site avisa "O servidor ainda está sendo atualizado" nas telas que dependem de recurso novo (o editor do "Sobre mim", as configurações de aviso) em vez de falhar ao salvar.

Para um recurso novo que o site exige da API, acrescente o nome dele em `SERVER_FEATURES` (`apps/api/src/health/meta.controller.ts`) e use `useServerFeature('nome')` no site.

Se o build da API falhar no Render, abra o log, procure a primeira linha `error TS` e corrija; a CI (`.github/workflows/ci.yml`) roda o mesmo build e os testes a cada push.

## Notificações push (spec 092, item 9)

Sem estas variáveis o push fica desligado (o site nem mostra o popup nem a seção Notificações).

1. **Banco:** a tabela das assinaturas vem da migration `0012_push_subscriptions`. Ela só cria a tabela (nada é apagado). Aplique com `pnpm db:migrate`, depois de conferir o `DATABASE_URL_MIGRATIONS`.
2. **Chaves:** rode `node apps/api/scripts/gen-vapid.mjs` e cole as quatro linhas nas variáveis de ambiente do serviço da API no Render: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (um `mailto:` seu) e `CRON_SECRET`. A privada e o `CRON_SECRET` nunca vão para arquivo, commit, log ou chat. O site descobre a chave pública sozinho pelo `GET /meta`.
3. **Agendador:** o fluxo `.github/workflows/streak-push.yml` chama `POST /internal/push/streak` de hora em hora. No GitHub (Settings, Secrets and variables, Actions) crie `API_URL` (a URL da API, sem barra no fim) e `CRON_SECRET` (o mesmo valor da API). Rode uma vez à mão (Run workflow) para conferir.
4. **Ordem:** migration, variáveis da API, deploy da API (confira `/meta`: deve trazer `push` em `features` e a `pushKey`), depois o site.
5. **Teste em aparelho de verdade** (não dá para automatizar): Android Chrome (popup, ligar, convite com o app fechado), iPhone (instalar na Tela de Início, abrir pelo ícone, ligar no Perfil) e computador. Peça a um amigo para convidar você para uma sala com o app fechado e confira a notificação.

O lembrete de sequência sai às 19h (horário de São Paulo) para quem tem 2 dias ou mais e ainda não entrou no dia; o aviso de que perdeu sai às 9h do dia seguinte. No máximo um de cada por pessoa por dia. Convites só chegam por push a quem está fora do app.
