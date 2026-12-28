# Spec 093: Arena de Heróis (luta de super-heróis em terceira pessoa, online primeiro)

Pedido do Lucas (28/12/2026). Status: **rascunho; fase 0 feita (28/12/2026): núcleo com Rapier, previsão de rede e página de teste. Falta o Lucas aprovar a seção 9.**

## 1. O que é

Jogo de luta e arena de super-heróis em **terceira pessoa**, com **WASD**, para jogar **com amigos online (o foco)** e offline contra bots. Cada partida é numa arena urbana vertical (chão, escadas, rampas, plataformas, prédios, carros e caixas que a física empurra e arremessa).

## 2. Heróis

Começam **4 heróis originais**, um de cada arquétipo. Nomes e visual são **provisórios e trocáveis** (ficam em dados, não no código): a decisão de usar personagens de marcas (Marvel, DC) é do Lucas e está na seção 9.

| Herói (provisório) | Mobilidade | Ataque básico | Especial | Ultimate |
|---|---|---|---|---|
| **Armadura** (voador) | voo livre com impulso e inclinação do corpo | tiros rápidos com recuo leve | 4 mísseis teleguiados, explosão com força radial | raio contínuo e longo |
| **Tecelão** (balanço) | balanço de corda preso ao prédio mais próximo | combo de 3 golpes com avanço automático no alvo | puxa inimigo ou objeto e arremessa | prende todos num raio de 10 m por 2,5 s |
| **Bastião** (escudo) | corrida de soldado: mais rápido e menos dano frontal | golpe de escudo que bloqueia tiros frontais | arremesso do escudo que ricocheteia em até 3 alvos e volta | pulso no chão que derruba todos ao redor |
| **Estrondo** (martelo) | impulso em linha reta na direção da câmera | golpes lentos com muito empurrão | arremesso do martelo, aperte de novo para puxar quem está no caminho | raio do céu em área e chão eletrificado |

Todos usam **o mesmo esqueleto humanoide**: andar, correr, cair, levar dano e levantar são animações compartilhadas; só os golpes de cada um são próprios.

## 3. Modos e objetivo

Todo modo roda com **bots offline** e com **sala online** (2 a 8 pessoas).

- **Captura de Núcleo (modo principal, times 2x2 ou 3x3):** um reator cai no centro; o time que fica na zona sobe a barra até 100%. Obriga a usar empurrão, arremesso e física para tirar o inimigo da zona.
- **Duelo (1x1 e 2x2):** melhor de 3 rodadas, arena fechada.
- **Todos contra todos (1x1x1 e 1x1x1x1, até 8):** 10 abates ou mais pontos em 4 min.
- **Livre:** sem tempo nem vida, bonecos de treino, carros e caixas, troca de herói a qualquer momento. Não vale ranking.
- Regra do projeto: **só presets entram no ranking**; sala personalizada nunca.

## 4. Como é feito (decisões técnicas)

Pesquisa (28/12/2026): Babylon.js é mais completo e tem física própria, mas o NoCap inteiro é Three.js, e trocar de motor reescreve a camada de cena de todos os jogos. **Fica Three.js 0.170** (o repositório já usa PBR, bloom, SMAA, GLTFLoader e `SkeletonUtils`).

| Peça | Escolha |
|---|---|
| Física (servidor e aparelho) | **Rapier 3D** (`@dimforge/rapier3d-compat`, WebAssembly, Apache-2.0). Controlador de personagem cinemático (degrau, rampa, parede) e corpos rígidos para caixas e carros. |
| Onde mora | `packages/games/src/heroarena`, em TypeScript puro, exposto como `@nocap/games/heroarena` (subcaminho separado para o Rapier **não entrar** no pacote dos outros jogos). |
| Rede | **Servidor autoritativo a 60 Hz** (mesmo desenho do Counter Fox). O aparelho **prevê só o próprio herói** e se corrige pelo servidor; todo o resto (outros heróis, caixas, carros) é interpolado. |
| Animação | `AnimationMixer` com fusões (blend) por estado. Clipes de uma biblioteca CC0 com rig humanoide universal (Quaternius UAL) e ajuste de rig no Mesh2Motion; golpes próprios feitos à mão. Mixamo só como referência (exporta FBX e a licença é da Adobe). |
| Imagem | PBR, luz de ambiente (IBL), bloom nos raios, SMAA, tremor de câmera e **hit-stop** (congelar poucos quadros no impacto). Qualidade baixa, média e alta, como no Fox GP. |
| Câmera | terceira pessoa por cima do ombro com **colisão** (não atravessa parede nem carro). Feita e testada. |

### 4.1 O que a fase 0 já provou (medido)

- 17 testes em `packages/games/src/heroarena/heroarena.test.ts`: cair e pousar, correr, diagonal sem ganho, entrada com lixo, pulo, parede, degrau de 0,25 m (e não sobe 1 m), empurrar caixa, câmera com e sem parede, fila de entradas com limite, **previsão sem erro com rede perfeita** e **corrigida com 100 ms de atraso**.
- **Custo no servidor: ~0,07 ms por tick com 8 heróis e 5 coisas** (limite de teste 8 ms; orçamento do tick é 16 ms). No navegador, 0,05 a 0,08 ms por tick.
- Dois mundos com as mesmas entradas dão **exatamente** o mesmo resultado.
- Achado importante: reler a posição do Rapier (f32) depois do passo fazia a previsão (f64) divergir até 0,5 m ao deslizar numa parede. A posição do herói agora vem só do controlador.

### 4.2 Riscos conhecidos

- **Previsão contra coisas dinâmicas:** o aparelho não tem as caixas, então ao esbarrar numa o servidor corrige. Aceitável (a caixa é do servidor); vamos medir se incomoda.
- **WebSocket** (Colyseus 0.16.24): entradas por canal confiável sofrem com perda de pacote. O WebTransport do Colyseus 0.18 é experimental e subir de versão é decisão à parte.
- **CPU com carros e muitas explosões:** só medimos 5 coisas; repetir a medição a cada fase.
- **Celular:** nada de toque ainda (a página de teste é só teclado e mouse). Antes de qualquer fase pública, passar pelo `docs/MOBILE-GUIDE.md`.

## 5. Fases

0. **(feita)** Núcleo `HaWorld`, câmera, previsão, página `/fox-cap/heroi-teste`.
1. Sala Colyseus (`HeroArenaRoom` + `HaNetSim`), 2 heróis genéricos andando, interpolação dos outros, medir com 2 navegadores.
2. Primeiro herói completo (esqueleto, animação, golpes, dano, hitbox com compensação de atraso).
3. Captura de Núcleo com bots, depois online.
4. Os outros 3 heróis, um por vez.
5. Duelo, todos contra todos, Livre; telas, sons, ranking (só presets).

## 5.1 Interface e visual (fase 4, 28/12/2026)

Tema próprio (RULES.md, décima quinta exceção): `theme.css` com tokens `--hx-*`, fontes Saira Stencil One e Rajdhani, prefixo de classes `hx-`. Telas:

- **Menu** (`HeroArenaRoomPage`): criar sala, entrar por código, treinar sozinho e os 4 heróis com função e poderes.
- **Sala (lobby)**: código grande com botão de copiar, jogadores com o herói de cada um (a vaga é a ordem de entrada), líder começa.
- **HUD** (`HeroHud`): placa do herói com vida (barra com rastro do dano), abates, cartões de Q e E com recarga e brilho ao ficar pronto, mira, clarão vermelho ao tomar dano, aviso de vida baixa, tela de derrota, placar com TAB, ping e erro de previsão só se ligados nas opções.
- **Menu de pausa** (`HeroPauseMenu`, Esc ou botão Menu): continuar, opções, controles, sair da sala com confirmação. A partida não pausa (é online). Esc com o mouse capturado: o navegador solta o mouse e o `pointerlockchange` abre o menu.
- **Opções** (`settings.ts`, guardadas no aparelho): qualidade gráfica, sensibilidade, campo de visão, eixo vertical invertido, tremor ao tomar dano, mostrar desempenho.
- **Cenário** (`ArenaLook`): céu de fim de tarde em shader, concreto e caixas com textura desenhada por código (UV no espaço do mundo), faixas de luz e de perigo nos muros, emblema no chão, cidade ao fundo com janelas acesas, poeira no ar.

Direção da próxima rodada de interface e classes: `docs/DESIGN-HEROARENA.md`.

Ainda não: controles de toque (a partida é só teclado e mouse), som, escolha do herói no lobby (hoje é a ordem de entrada).

## 5.2 Bots, modos e treino (fase 5, 28/12/2026, pedido do Lucas)

- **Bots** (`packages/games/src/heroarena/bot.ts`): `HaBot` é puro e determinístico (semente fixa). Cada bot é um herói comum do `HaNetSim` (`addBot`), com a entrada gerada pelo cérebro a cada tick; por isso serve igual no servidor e no treino offline. Escolhe o alvo mais perto, mira com erro e velocidade de giro limitados, circula de lado, soca de perto, usa Q/E/Shift conforme o poder do herói (ofensivo, defesa, aproximação ou esquiva) e não recua para dentro do muro. Três dificuldades (Fácil, Médio, Difícil) mudam o tempo de reação, a mira, a velocidade e o uso de poderes. Medido (16 partidas de 3 min): difícil vence fácil 16 a 0; médio vence fácil 15 a 1; difícil contra difícil, 104 a 101 em abates.
- **Modos** (`modes.ts`): Treino livre (sem fim), Primeiro a 10 e 3 minutos. O `HaNetSim` decide o fim (`setMode`, `winner`); depois do fim ninguém abate e o quadro leva `w` (vaga de quem venceu, -1 empate) e `tl` (ticks que faltam). Nenhum modo vale ranking.
- **Treino offline** (`/fox-cap/heroi-treino`, `HeroTrainingPage`): escolhe herói (hangar), modo, de 1 a 7 bots e dificuldade. A partida é a MESMA tela da sala online (`HeroOnlinePlay`), ligada por `HeroLink`: a sala (Colyseus) ou `LocalGame`, que roda o `HaNetSim` no aparelho e entrega quadros a 30 Hz. O menu (Esc) pausa o jogo e tem "Sair do treino". O antigo `/fox-cap/heroi-teste` (só andar e pular) continua para testar física.
- **Sala online com bots**: o líder, no lobby, escolhe o modo (`configure`), adiciona/remove bots e completa a sala (`habot`: `add`, `remove`, `fill`, `level`; máximo 8 heróis somando pessoas e bots). Começa com 1 pessoa se houver pelo menos 1 bot. No fim o placar fica na tela por 9 s, a sala vai para `final` com o resultado e o líder volta ao lobby (`haback`).
- **Câmera**: a distância da câmera é suavizada (encosta rápido, solta devagar) para não piscar ao pular perto de chão e quinas.

## 6. Arquivos (fase 0)

- `packages/games/src/heroarena/`: `world.ts` (`HaWorld`), `camera.ts`, `net.ts` (`HaNetSim`, `HaPredictor`), `arena.ts` (cenário de teste), `constants.ts`, testes.
- `apps/web/src/games/heroarena/`: `HeroScene.ts`, `HeroArenaTestPage.tsx`, rota `/fox-cap/heroi-teste` (sem link no menu).
- `apps/web/vite.config.ts`: apelido do subcaminho no modo de desenvolvimento.

## 7. Licenças

Rapier: Apache-2.0 (ver `THIRD_PARTY_LICENSES.md`). Biblioteca de animação: conferir a licença no site oficial antes de usar qualquer clipe.

## 8. Regras do projeto que esta spec toca

- Dependência nova fora da stack do brief: **Rapier aprovado pelo Lucas em 28/12/2026**.
- Visual realista exige **nova exceção ao Pop Brutal** em `RULES.md` (como o Counter Fox e o Fox GP). Ainda não escrita.

## 9. Decisões do Lucas (abertas)

1. Personagens: **originais** (recomendado) ou de marcas licenciadas? Sem licença, um app público corre risco de remoção e não há modelos 3D liberados.
2. Aprovar a exceção visual do Pop Brutal para esta arena.
3. Nome do jogo e dos heróis.
