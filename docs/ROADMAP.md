# Roadmap: passo a passo até o projeto ficar pronto

Marque `[x]` ao concluir. Cada passo termina com commit (Conventional Commits) e push. Toda feature nova
começa com uma spec em `specs/`. Decisões em aberto: `docs/PROJECT-BRIEF.md` seção 6.

## Etapa 0: base do projeto ✅

- [x] Monorepo pnpm + Turborepo, TS strict, ESLint, Prettier
- [x] `apps/web` (React 19, Vite, TanStack Router/Query, Zustand, PWA), `apps/api` (NestJS, Drizzle), `packages/games`
- [x] `.env.example`, `.gitignore`, docs, `.claude/` (rules, commands, skills), specs
- [x] `pnpm build` e `pnpm test` passando

## Etapa 1: jogo da Cor solo + PWA

- [ ] 0. Trocar a senha do Supabase e preencher `.env`
- [x] 1. **`feat(games): color game logic`**: `hsbToRgb`, `rgbToLab`, `deltaE2000`, `score`, `generateRound`, presets `classic` (3s) e `flash` (0.4s). Testes: 3 pares de Sharma, determinismo da seed, nota 0 a 10. Spec: `specs/001-color-game.md`
- [x] 2. **`feat(api): matches and daily`**: `GET /health` (feito), `GET /games/color/daily`, `POST /matches` (recalcula nota pela seed), `GET /players/:guestId/matches` (keyset); `db:generate` + `db:migrate` no Supabase
- [x] 3. **`feat(web): color game`**: Hub, início, memorizar, recriar (sliders HSB), resultado (contagem, carimbo, tremor), final, `sfx.ts`, `guestId`
- [x] 4. **`feat(web): pwa`** (feito; falta só o teste offline num Chrome real e trocar a logo provisória): ícones 192/512/maskable (`@vite-pwa/assets-generator`), precache, metas iOS, prompt de atualização, fila offline (IndexedDB)
- [x] 5. **`feat(web): history`** (feito: lista paginada + detalhe alvo × você; falta ver contra o banco real): aba Histórico ligada à API
- [ ] 6. Critério de pronto: partida completa salva no Supabase com nota recalculada; app instala e o solo abre offline

## Etapa 1b: ajustes pedidos após o primeiro teste (PENDENTE, nada implementado)

Feedback do Lucas ao jogar a Cor. Cada item tem spec; a ordem sugerida é a da lista (a nota primeiro, porque é pequena e muda o ranking).

- [x] **Nota da Cor mais generosa e mais fina (curva v2 implementada; falta validar 12 e 1,6 jogando):** hoje "longe, mas não tanto" dá 0 e "bem perto" dá 7 a 8. Meta: ~3 em ΔE 20, ~9 em ΔE 3 a 4. Candidata e tabela em `specs/001-color-game.md` (fecha brief #3)
- [x] **Jogo rápido (1 rodada)** na Cor (feito; o Tempo ganha o `quick` na Etapa 4) e no Tempo: preset `quick`, ranking próprio. `specs/006-jogo-rapido.md`
- [x] **Modo noturno** no app inteiro (Automático/Claro/Escuro), implementado direto por decisão do Lucas (sem telas de referência escuras). `specs/005-modo-noturno.md` (fecha brief #12)

Podem rodar antes ou depois do passo 4 (PWA); o modo noturno toca o manifesto/`theme-color`, então convém fazer junto ou logo depois dele.

## Etapa 2: contas e ranking

- [x] Auth: Better Auth escolhido; cadastro (usuário, nome, e-mail, senha 2x), login por usuário ou e-mail, convidado → conta (spec 007). Falta: Google e e-mail (verificação/recuperação)
- [x] Recordes por modo e Daily com sequência (Perfil e card do Daily no Hub), conta soma os aparelhos vinculados
- [x] Ranking global por jogo/modo e período, em Postgres (spec 008); Redis só se o volume pedir

- [x] Daily por jogo (1 Cor + 1 Tempo/dia), rankings por jogo, conta obrigatória para jogar, perfil com Recordes e dias seguidos, salas da Cor e do Tempo (spec 010)

## Etapa 3: amigos e salas

- [x] Amigos (@username, pedidos com aceite, lista, ranking entre amigos; spec 009). Faltam: online agora, convites para sala (vêm com as salas)
- [x] Salas Colyseus para a Cor: código de 4 letras, lobby, regras, revelação lado a lado, pódio, revanche, reconexão (spec 004). Convites para amigos pelo lobby e pela aba Amigos feitos (aviso por consulta a cada 5 s; sem push)
- [ ] Ranking entre amigos, confronto direto. Spec: `specs/004-rooms-multiplayer.md`

## Etapa 4: jogo do Tempo

- [x] Tempo solo: Clássico, Rápido, Sem estourar e Daily (spec 002). Faltam: Sequência e salas do Tempo
- [x] Curva da nota (#4) e anti-trapaça (#6): propostas implementadas, **falta o Lucas validar**

## Etapa 5: modos extras e conquistas

- [ ] Cor: Contagem regressiva, Interferência, Paleta, Às cegas; conquistas; novos jogos

## Etapa 5b: Ecooo e jogos novos

- [x] **Ecooo solo** (Clássico, Escalada, Velocidade, Reverso, Daily): spec `specs/012-eco.md`
- [x] **Ecooo em sala, Corrida** (motor `eco-room.engine.ts`, testes; falta jogar ao vivo)
- [x] **Ecooo em sala, Siga o Líder** (`eco-leader-room.engine.ts`, `leader.ts`, testes; falta jogar ao vivo e calibrar)
- [x] **Atravessa! (14/10/2026, `specs/028-atravessa.md`):** estilo Crossy Road em 3D (Three.js), biomas contínuos (grama, deserto, noite), solo e só Infinito; substituiu o Sinal Vermelho, que foi removido. Falta jogar e calibrar (escuridão, veículos, toras) e ouvir o som
- [x] **Atravessa! online e largada (15/10/2026, `specs/030` e `031`):** largada sempre na horta com 4 linhas de recuo; sala de até 8 pessoas (Infinito com rodadas e espectar; Checkpoint com mapas de 100 a 1000 m e timer), cores e nomes sobre as raposas, sem colisão (pronto para ter). Falta jogar ao vivo com amigos e calibrar; histórico de sala fica para depois.
- [ ] **Jogar o Ecooo ao vivo e calibrar** (Velocidade, faixas de nota, coeficiente do líder)
- [x] **Ecooo ajustes (08/10/2026):** botão aceso mais nítido; Siga o Líder rebalanceado (3 toques sem regra, depois 4 com 1 regra, 5 com 2, e variedade crescente; máximo de 12 toques); nota final por porcentagem (média das rodadas); rodadas em múltiplos do número de jogadores
- [ ] **Próximo jogo novo: Tribunal do Absurdo** (logo depois de terminar o Ecooo). Depois, Intervalo (na fila). Ponte e Regras Vivas ficam em **standby**. Descrição de cada um em `docs/JOGOS-FUTUROS.md`

## Etapa 5c: pedidos do Lucas em 07/10/2026 (PENDENTES, só escritos)

Ainda sem prioridade definida contra as salas do Ecooo. Cada item tem a sua spec:

- [x] **Chat nas salas com amigos** (feito, falta testar ao vivo) (todos os jogos de sala; no Já Deu? nunca durante a contagem; no Intruso só na votação): `specs/014-chat-sala.md`
- [x] **Aba Convidar nova no lobby (feito, falta testar ao vivo):** sai o botão Convidar do topo; a aba ganha o botão explícito de enviar o link escolhendo o app, atalhos diretos e a lista de amigos organizada: `specs/013-lobby-sala.md` (seção "Pendente")
- [x] **Modos do Já Deu? em sala (Sequência sincronizada feita; Sem estourar e modos novos ficam como estão):** a Sequência não faz sentido online (virou só uma rodada normal com alvo curto); melhorar o **Sem estourar** online e offline. **Há perguntas para o Lucas responder antes de implementar:** `specs/002-time-game.md` (seção "Pendente")
- [x] **Histórico de sala de todos os jogos, só com quem jogou e a colocação** (feito; falta testar ao vivo)

- [x] **Editar nome e trocar @usuário** no Perfil (15 dias de intervalo e de reserva; migration 0004 gerada, falta rodar `pnpm db:migrate`)
- [ ] **Aba separada de Rankings** (tirar o ranking de dentro de cada jogo e criar uma aba própria, mais intuitiva): `specs/015-aba-rankings.md`

## Etapa 5d: Maratona (o jogo mais complexo)

- [x] **NoCap! fases 1 a 8 implementadas e testadas ao vivo** (falta validar a Arena X1 com 2 pessoas reais e calibrar): `specs/016-maratona.md`

## Etapa 7: Word's (jogos de palavras), 19/10/2026

- [x] **Word's** (grupo) e a **base de palavras em português** (coleção MIT `fserb/pt-br` + revisão humana): `specs/032-words-grupo-e-base.md`
- [~] **Classic Word's** (estilo Termo: 1, 2 e 4 palavras e o Daily; API, tela de jogo e páginas prontas, faltam imagem de compartilhar, sons, tela do Daily com abas e jogar ao vivo): `specs/033-classic-words.md`
- [x] **Telas próprias do Word's** (Classic, Connect e Bee no estilo do Fox Cap!): `specs/065-words-telas-proprias.md`
- [x] **Connect Word's** (offline, 130 fases por dificuldade, progresso salvo no aparelho; sem Daily nem ranking): `specs/034-connect-words.md`
- [x] **Bee Word's** (offline, 200 fases por dificuldade, progresso salvo no aparelho; sem Daily nem ranking): `specs/035-bee-words.md`
- Ordem sugerida de construção: base de palavras → Classic → Bee → Connect (o Connect depende de **conteúdo escrito à mão**, a parte mais lenta; dá para produzir os puzzles em paralelo).

## Etapa 9: Counter Fox (spec 056 e 057), 03 a 04/11/2026

- [x] Arena de teste: tiro, recuo, dano estilo CS, loja, granadas, faca, 8 armas.
- [x] Mapa Duna (inspirado na Dust 2), partida de mata-mata com 1 a 9 bots, 10 pontos por abate e 5 por assistência, tempo de 2 a 10 min, tela de preparar e de resultado.
- [ ] Jogar e ajustar: dificuldade dos bots, equilíbrio das armas, visual do mapa, desempenho no celular.
- [x] Menu principal e opções do Counter Fox, sala online (lobby com abas, chat, convite) e servidor autoritativo do mata-mata (spec 057 §8).
- [x] (07/11/2026) Radar estilo CS, ícones do kill feed, times só em cor (aliados desligados por `FS_TEAMS_ACTIVE`), troca de arma instantânea, sniper com 2 zooms por clique, partida sem o menu do Esc ao abrir, aba "Outros jogos", chat estilo CS e tela própria (`GameLanding`) dos demais jogos do Fox Cap! (spec 058).
- [x] Mapa de Treino (8 áreas, pista de distância, estande), mapa grande (M), cartão no Fox Cap!, convidar e entrar/espectar no meio da partida, só com conta, ícones de arma dos modelos 3D (spec 057 §8b).
- [ ] Online: arma no chão e controles de celular; bomba de verdade e ranking: fora da spec 057.
- [x] (10/11/2026) **Fox GP** (spec 078, branch `feat/fox-gp`): motor, treino contra bots, sala online e pódio. Falta calibrar os [AJUSTAR] jogando e testar em celular real.
- [x] (10/11/2026) **Fox GP, atualização** (spec 079): física, colisão, online com o líder simulando, volta lançada individual, 3 câmeras, pista da Marina, tema do artifact, garagem, pódio. Teste com duas janelas verde em 11/11/2026.
- [x] (11/11/2026) **Fox GP v2** (spec 080): física Arcade ou Realista, DRS e vácuo no lugar do turbo, bots com perfil, 20 carros, gráficos e carro novos, HUD, menu Comandos, avisos em fila, volta lançada manual, som do motor. Falta medir um celular como líder com 20 carros e calibrar jogando.
- [x] (14/11/2026) **Mini Golf** (spec 082): offline em 3D com as 20 fases do Open Golf (iguais às originais) mais o Grande Circuito em 3 dificuldades (física portada do Open Golf, texturas, sons, letreiros), bola personalizável na Home, melhor marca por fase e bola na conta, e sala online com colisão entre as bolas (também escolhível na sala do Fox Cap!). (27/11/2026) Sala online revista: colisão e rede refeitas no aparelho, espectador, cena de acerto, tabela na pausa e placar completo no fim; teste de duas janelas em `e2e/golf-online.spec.ts` e `e2e/golf-flow.spec.ts`. Falta só conferir em aparelhos reais (iPhone, rede de verdade).
- [~] (17/11/2026) **Impostor / Social Table Games** (spec 088): categoria `/mesa`, modo Mesa e modo Sala online prontos (4 modos, 659 palavras, ranking da sessão, sons e personagens 3D); falta testar com gente de verdade.
- [~] (18/11/2026) **Mímica / Social Table Games** (spec 089): modo Mesa pronto com 4 modos (Clássico e Speed, em Times e Individual), roubo entre times, 10 temas, placar animado e tema preto e violeta; 45 testes de tela nos 11 tamanhos; falta jogar com gente de verdade e calibrar as palavras.
- [x] (12/11/2026) **Fox GP v3** (spec 081, branch `feat/fox-gp-v3`): Arcade virou kart (drift, turbo de 3 níveis, kart 3D do `racing-kart.zip` com a raposa, Bala Track extraída do `.usdz` com placas de turbo e pilhas de pneus), Realista com física de F1 (marchas, freio, curva pelo pneu), 12 carros sem travar, carros 2× maiores, garagem por veículo com 24 cores e 12 desenhos, sala sem escolher cor e com bots, avisos de pneu e box, lembrete da volta lançada, DNF de 2 min para todos, sons novos. Falta calibrar jogando e medir um celular como líder.
- [x] (16/11/2026) **Fox GP, Arcade com poderes** (spec 085): o Arcade tem dois modos, Corrida e Poderes (caixas na Bala Track, 12 itens próprios, item pela posição, bots usando, sons, sala online com o líder simulando). Os itens são ideias de jogos de kart refeitas do zero (nenhuma arte de terceiros). Falta calibrar jogando, botão de toque melhor e teste no celular.

## Etapa 6: produção

- [ ] Cloudflare Pages (web), Fly.io (api + Colyseus), Upstash (Redis), domínio, monitoramento

- Night Hunt (spec 083), 15/11/2026: fase 1 feita (motor do Slash, 1 herói, 1 mapa, 32 conquistas, telas e transições). Próximo: confirmar licença da arte, save na conta, ranking, mais heróis e mapas.

- Night Hunt (spec 083), 15/11/2026, fase 2: 5 heróis, 3 mapas, 15 melhorias, 7 evoluções, reroll/pular/banir, 51 conquistas, save na conta (`user_prefs`), robô e simulador, testes de tela. Falta: licença da arte, ranking e Daily no servidor.
- [x] (30/11/2026) **Interações entre pessoas** (spec 091) e **perfil** (spec 090): expulsar e passar a liderança, cartão de jogador com selo de amizade, chat com @, "digitando" e não lidas, convite premium, amigos online clicáveis e chamar vários, assistir à sala, fim de partida com tema, Jogaram com você e perfil novo (frase, cor, favorito, privacidade). Faltam: bloquear, jogar de novo com os mesmos, tela de espectador com a cena dos outros jogos.
- [x] (02/12/2026) **Operação e Fox GP** (spec 092): `/meta` e aviso de servidor desatualizado, CI (build, tipos, lint, testes com Colyseus real), lint zerado, presença sem mentira, erros por código, Fox GP só assiste com a corrida andando, espectador do Impostor e líder mais lento no Arcade ("peso da liderança"). As **notificações push** (item 9) estão prontas na branch `feat/notification`, fora da `main` até configurar as chaves e testar em aparelho real. Falta calibrar o peso da liderança jogando.
- [~] (29/12/2026) **Arena de Heróis, modos, mapas e Ultimates** (spec 094): 5 modos, 5 mapas, Ultimate no R, passivas e times no servidor; cliente com cenários PBR, HUD por modo e hangar. Faltam poderes novos e modelos próprios.
- [~] (28/12/2026) **Arena de Heróis** (spec 093): fases 0, 1 e 2 (parcial) feitas (núcleo `HaWorld` com Rapier, servidor autoritativo a 60 Hz com previsão do aparelho, câmera de terceira pessoa com colisão, sala Colyseus `heroarena` com até 8 heróis genéricos, página `/fox-cap/heroi-sala`; erro de previsão pela rede real: mediana 1 mm, pior caso abaixo de 20 cm). Fase 2: herói articulado por juntas (`HeroRig`) com corrida, pulo, soco, dano e queda, soco com dano/empurrão/morte/respawn decidido pelo servidor. Fase 3 (base técnica do visual, exceção aprovada em 28/12/2026): `HeroModel` carrega `.glb` com esqueleto e toca `AnimationMixer` (parado, andar, correr, pulo, soco, morte), pós-processamento (bloom, SMAA) e seletor de qualidade baixa/média/alta; os heróis usam o manequim humanoide da Universal Animation Library (Quaternius, CC0) com 26 clipes (jab, cross, gancho, uppercut, dano, morte, corrida, pulo), pintado por vaga. Visual dos 4 heróis originais (Armadura, Tecelão, Bastião, Estrondo) montado em cima do manequim por `HeroGear.ts` (peças lisas presas aos ossos, brilho que pulsa). Fase 4a (classes): vida, velocidade e dano por herói e 3 poderes (Q dano, E defesa, Shift movimento). Fase 4 (interface e visual): tema próprio, menu, sala, HUD, placar, menu de pausa (Esc) com opções, céu e cenário novos. Fase 2b: poderes de cada herói (Q e E, recarga, efeitos desenhados pelo servidor-evento): Armadura (Rajada, Impulso), Tecelão (Fio que puxa, Salto), Bastião (Guarda, Impacto), Estrondo (Trovão, Investida). Fase 4b: escolha de herói no hangar 3D (`hapick`), pano simulado, objetos na mão e animações de poder por herói, HUD novo (PC, tablet e celular), números de dano, placas dos inimigos, arco de dano e controles de toque. Feed de abates, sons, opções do HUD, hitstop, transição na cor do herói, retrato 3D e jatos feitos; setas do teclado olham. Fase 5 (pedido do Lucas): bots em 3 dificuldades, modos (Treino livre, Primeiro a 10, 3 minutos), treino offline com escolha de herói e modo (`/fox-cap/heroi-treino`, mesma tela da sala) e sala online com bots (líder adiciona, remove e completa), placar e resultado no fim. Falta: testes em aparelho real, texturas de tecido e metal, cenário com texturas PBR, efeitos de impacto, poderes do kit, teste com 2 navegadores.
