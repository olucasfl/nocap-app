# Design da Arena de Heróis (spec 093, fase 4)

Direção de design. Nada aqui copia a arte de outro jogo: as referências valem pelo que ensinam sobre clareza, ritmo e organização. Os heróis são originais; Homem-Aranha e Thor, ditos pelo Lucas, só servem de **arquétipo de função** (ágil e frágil, lento e forte).

## 1. O que estudei

**Dentro do NoCap** (código lido):
- **Mini Golf**: título grande em duas linhas, botões em pílula, painel de cor que cobre a tela e descobre na troca de fase (`.mg-wipe`, só `transform`, 0,6 s com curva `0.7,0,0.3,1`). O ritmo de "cobrir e descobrir" é o que dá cara de produto.
- **Fox GP**: a garagem mostra o carro em 3D no centro, arrastável com o mouse ou o dedo, com inércia e giro automático depois de ~3 s parado (`GpCarPreview`). A personalização é a própria tela.
- **Counter Fox**: mira dinâmica, marcador de acerto em X que muda de cor (cabeça, abate, blindagem), joystick flutuante na metade esquerda, botões de toque à direita, cartão "gire o aparelho" e botão de menu.

**Fora** (só li texto; não consegui ver capturas de tela desses jogos, então não afirmo detalhes de pixel):
- Marvel Rivals segue a estrutura do HUD do Overwatch: vida, poderes e recargas juntos na parte de baixo ([Epic Games](https://store.epicgames.com/news/how-marvel-rivals-aims-to-deliver-the-best-hero-shooter-in-the-multiverse), [Sportskeeda](https://www.sportskeeda.com/esports/cool-insanely-impractical-early-marvel-rivals-ui-concept-leaves-fans-divided)). Os conceitos sombrios e "difíceis de usar" foram trocados por algo simples e claro ([PC Gamer](https://www.pcgamer.com/uk/games/fps/marvel-rivals-hero-gallery-ui-used-to-look-a-lot-cooler-but-also-a-lot-harder-to-use/)). A seleção de heróis é um semicírculo rolável, agrupado por função.
- Queixas dos jogadores: pouca clareza de **direção do dano recebido**, da **própria vida** e de projéteis ([Sportskeeda](https://www.sportskeeda.com/esports/cool-insanely-impractical-early-marvel-rivals-ui-concept-leaves-fans-divided)).
- Boas práticas de HUD: número de dano colorido vale a pena ([PC Gamer](https://pcgamer.com/videogame-hud-elements-ranked)); marcador de acerto é muleta, melhor o alvo reagir ([PC Gamer](https://www.pcgamer.com/games/fps/hit-markers-are-an-fps-crutch/)); começar com tela vazia e só pôr o que merece ficar ([Strayspark](https://www.strayspark.studio/blog/game-ui-ux-design-principles)); golpe normal = clarão + número, golpe forte = clarão e número maiores, com uma pausa curta de ~50 ms.

**Segunda rodada (28/12/2026, depois de liberar os sites).** Não consegui ver capturas de tela de HUD: a Wikipedia só tem a arte de capa, o diário de arte do Marvel Rivals é um vídeo, o PC Gamer serve as fotos de outro endereço (bloqueado) e o gamesui.net estava fora do ar. O que deu para ler:
- **Dragon Ball Sparking! Zero** ([Prima Games](https://primagames.com/tips/understanding-the-hud-in-dragon-ball-sparking-zero), [Noobfeed](https://www.noobfeed.com/articles/dragon-ball-sparking!-zero-understanding-the-hud)): a vida é uma barra em **caixinhas** que somem uma a uma e muda de azul para laranja quando baixa; o ki é uma barra de 5 segmentos e uma segunda barra (Sparking) enche ao lado.
- **Dragon Ball FighterZ** ([guia da comunidade](https://testyourmight.com/threads/dragon-ball-fighterz-mechanics-guide.66392/)): a cor da barra conta o estado: verde é vida cheia, **vermelho é o dano do golpe ou combo atual** e azul é vida recuperável. É o "rastro" que já fiz, com significado.
- **Marvel Rivals** ([Nexus Mods](https://www.nexusmods.com/marvelrivals/mods/15804), [Fandom](https://marvelrivals.fandom.com/wiki/Ultimate_Abilities), [guia de HUD](https://mmokb.com/marvel-rivals-ui-and-settings-guide/)): cada herói tem poderes básicos e uma **ultimate** que carrega por porcentagem (e sozinha com o tempo); o contador de recarga nos ícones é uma **opção**; há opções de tamanho da interface e opacidade da barra de vida; efeitos de cura e debuff aparecem como **contorno e ícone na própria barra de vida**.

Decisões novas que saem daí: (a) barra de vida em segmentos que apagam um a um, azul no cheio e laranja no baixo, com o vermelho do último golpe por cima; (b) opções de **tamanho do HUD** e **opacidade**; (c) estado (guarda, esquiva) mostrado como contorno na placa de vida; (d) uma **ultimate** por herói, que carrega com dano dado e recebido e com o tempo, fica para depois da fase 4.

## 2. O que vamos fazer melhor

1. **O HUD tem a cor do herói que se vê**, não da arte conceitual: a cor sai do traje (Tecelão é azul-petróleo, então o HUD dele é azul-petróleo; o rosa é só acento).
2. **Dano que se sente**: o alvo pisca em branco, encolhe e tranca por uma fração de segundo; número flutuante colorido (somando golpes seguidos em ~0,6 s, maior se for forte); a barra de vida dele cai com rastro. Quem leva dano vê um **arco vermelho na direção** de quem bateu.
3. **Recarga dentro do ícone** (número no meio, varredura por cima, pulso ao ficar pronto): o olho não sai do poder.
4. **Hangar em vez de lista**: herói 3D no palco (arrastar gira, inércia, giro automático), nome gigante atrás, barras de VIDA, VELOCIDADE e DANO, tira de heróis embaixo; trocar de herói tem o painel de cor do Mini Golf cruzando a tela na cor do herói novo.
5. **Transições com a mesma linguagem**: menu → sala → contagem → partida cobrem e descobrem com o painel na cor do herói.
6. **Abates em cores** (feed no canto), "ESC" e "TAB" como teclas no canto de cima à direita (lugar padrão), sala e código só no menu e no placar.

## 3. Um desenho por aparelho

| | PC (mouse e teclado) | Tablet (toque, ≥600 px) | Celular deitado | Celular em pé |
|---|---|---|---|---|
| Entrada | WASD, mouse, Q, E, Shift, F ou clique | joystick flutuante à esquerda, arrastar a metade direita para olhar | igual ao tablet, tudo menor | só menus; a partida pede para girar (cartão como no Counter Fox) |
| Vida | placa embaixo à esquerda: retrato, nome, barra grossa com número | placa em cima à esquerda (o canto de baixo é do joystick) | só retrato e barra, sem nome | , |
| Poderes | 3 ícones embaixo à direita + soco pequeno | arco de botões grandes à direita (soco maior, 3 poderes e pulo ao redor) | igual, alvos de 44 px no mínimo | , |
| Placar | segurar TAB | botão no canto | botão no canto | , |
| Menu | ESC (teclas no canto de cima à direita) | botão de menu em cima à direita | igual | , |
| Hangar | palco à esquerda, painel à direita | palco em cima, tira de heróis embaixo | palco à esquerda, painel curto à direita | palco em cima, barras e tira embaixo, botões fixos no rodapé |

Regras comuns: áreas seguras, alvos de 44 px (docs/MOBILE-GUIDE.md), sem rolagem horizontal, só `transform` e `opacity` animam.

## 4. Classes e poderes

Três poderes por herói, sempre nesta ordem: **Q = dano**, **E = defesa (ou dano e defesa)**, **Shift = movimento**. O soco (F ou clique) continua em todos. Números iniciais, para ajustar jogando.

| Herói | Função | Vida | Velocidade | Dano | Q (dano) | E (defesa) | Shift (movimento) |
|---|---|---|---|---|---|---|---|
| **Tecelão** | Caçador: rápido e frágil | 75 | 1,25x | 1,25x | Fio: puxa o alvo e fere | Esquiva: fica intocável ~0,6 s e salta para trás | Balanço: arco longo para a frente |
| **Estrondo** | Trovão: forte e médio de lento | 125 | 0,92x | 1,35x | Trovão: relâmpago em área | Tempestade: onda que empurra e dá resistência curta | Voo: salto alto e longo |
| **Bastião** | Tanque: aguenta e esmaga | 170 | 0,85x | 0,9x | Impacto: onda no chão em volta | Guarda: dano cai para 30% por 2,5 s | Investida de escudo: avança e acerta o primeiro à frente |
| **Armadura** | Atirador: constante à distância | 100 | 1,0x | 1,0x | Rajada: raio reto | Escudo de energia: dano cai para 50% e dura menos | Impulso: arrancada a jato |

## 5. Cada herói tem cara, objeto e jeito de lançar

- **Tecelão**: capuz e jaqueta com tiras de tecido que balançam (pano simulado por correntes de pontos); fio de seda visível ligando a mão ao alvo; lança com dois dedos e o corpo se curva; esquiva em giro.
- **Estrondo**: maça de pedra com cristal que acende (segura na mão, vira a cada soco), capa que voa ao correr; para o Trovão ergue a maça e o raio cai do céu.
- **Bastião**: escudo hexagonal no braço, placas pesadas nos ombros, capa curta rígida; passos fazem a câmera tremer de leve; a guarda abaixa o corpo atrás do escudo.
- **Armadura**: placas que abrem para a Rajada (canhão no antebraço carrega e brilha), jatos nas botas acesos no Impulso.

## 6. Fases (em ordem)

1. **Classes e 3 poderes** no servidor (`packages/games`): vida, velocidade e dano por herói, `ab` de 1 a 3, testes. **Feito em 28/12/2026** (`HA_KITS`, `haKit`, `HaWorld.setSpeed`; quadro com 3 recargas nos índices 13 a 15; HUD provisório com 3 cartões e tecla Shift).
2. **Identidade**: pano simulado (`HeroCloth`, Verlet), objetos na mão (martelo do Estrondo, escudo do Bastião), animação de lançar própria por herói e por tipo de poder (`HA_ACT.cast`, `castDef`, `castMove`). **Feito.** Fio de seda (raio `pull`) e jatos nas botas da Armadura feitos.
3. **Hangar** com palco 3D (`HangarStage`), escolha de herói na sala (mensagem `hapick`, `picks` e `kit` no snapshot). **Feito.** Painel de transição na cor do herói (`.hx-wipe`) e retrato 3D na placa (`heroPortrait`) feitos.
4. **HUD do PC** e o retorno do dano: placa embaixo à esquerda com vida segmentada, poderes com ícone e recarga no canto direito, TAB e ESC em cima, números de dano somados, placas de nome nos inimigos, marca de acerto, arco vermelho na direção do dano, alvo piscando (`HeroFx`). **Feito.** Feed de abates e sons sintetizados (`HeroSfx`) feitos. Opções de tamanho e opacidade do HUD e pausa curta do alvo (hitstop de 70 ms) feitas.
5. **Toque**: direcional flutuante, olhar arrastando, botões em arco, cartão de girar no celular em pé (`HeroTouch`). **Feito** (testado em 844x390 emulado). Falta: teste em aparelho real.
6. **Acabamento**: sons, ajustes de números, varredura `mobile-audit`.
