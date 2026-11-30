# Spec 091: Interações entre pessoas (salas, amigos, convites, chat e avisos)

Pedido do Lucas (30/11/2026). Status: **aprovada, em andamento.** As quatro primeiras são pedidos diretos; as demais (itens 5 a 25 da lista) o Lucas escolheu na lista de ideias.

## 1. O que está ruim hoje

Medido no código (30/11/2026):

- **Expulsar:** o servidor já aceita `kick` (`ColorRoomEngine.kick`, mensagem em `color.room.ts`), mas cada tela faz de um jeito: menu "..." na sala comum (`MembersPanel`), botão "×" no Counter Fox (`CounterFoxLobby`) e "×" com confirmação própria no Impostor (`ImpostorSala`). Não há padrão, e em partida não há onde expulsar.
- **Chat:** `Room.tsx` desenha o botão amarelo `RoomChatDock` em toda fase, inclusive nos lobbies que já têm a aba Chat (`LobbyShell`). O Impostor tem o seu (`SalaChatButton`). Resultado: ícone perdido por cima da sala.
- **Amizade:** só aparece dentro do menu "..." (`MembersPanel`), sem nenhum sinal visual de quem já é amigo.
- **Home:** os amigos online (até 6) aparecem em `Hub.tsx`, mas não são clicáveis nem dá para chamá-los.
- **Listas de pessoas:** três desenhos (sala comum, Counter Fox, Impostor), cada um com seus estados (líder, pronto, desconectado).
- **Avisos:** vários bloqueios não explicam o motivo (por que não posso começar, quem falta dar pronto, por que não posso convidar, por que não posso expulsar). O texto pequeno de "Falta 1 marcar pronto" é fácil de perder, e alguns erros do servidor só viram um aviso passageiro.

## 2. Metas

1. **Um jeito só** de ver e agir sobre uma pessoa, em qualquer tela: lista única (`PeopleList`) e cartão único (`PlayerCard`).
2. **Todo bloqueio explica o porquê e o que fazer** ("Por que não posso?").
3. Amigos e convites de um toque, inclusive em grupo, a partir da Home.
4. Líder com ferramentas completas (expulsar, passar a liderança) e todo mundo com controle sobre convivência (silenciar, bloquear).
5. Tudo seguindo `docs/MOBILE-GUIDE.md` (retrato e paisagem, áreas seguras, alvos de 44 px) e os tokens Pop Brutal; sem emoji.

## 3. Itens

Numeração da lista do Lucas. **Pedidos diretos:** P1 a P4.

### P1. Líder expulsa em todos os jogos online

- Todos os lobbies e as telas de partida usam o mesmo fluxo: tocar na pessoa abre o cartão (item 5), e o líder vê "Expulsar da sala" com confirmação padrão ("A pessoa sai e precisa do código para voltar").
- Servidor: `kick` já existe. Passa a valer também em partida nos jogos com sala em andamento, derruba a conexão com motivo (`kicked`) e guarda o `userId` numa lista da sala para a pessoa **não voltar com o mesmo código** (a lista dura enquanto a sala existir; convite novo do líder a limpa).
- Quem foi expulso vê o aviso "O líder tirou você da sala" (popup padrão, item 25) e volta à Home. Líder não expulsa a si mesmo.
- Cobertura: Fox Cap!, Fox GP, Mini Golf, Ping Fox!, Counter Fox, Fut Fox, Atravessa!, Desmorona!, Impostor (sala). Teste de servidor por jogo (motor) e teste de tela do cartão.

### P2. Chat só nas abas, sem ícone perdido

- **Lobby:** só a aba Chat (já existe no `LobbyShell`); o `RoomChatDock` não é desenhado em fase de lobby.
- **Partida:** o chat vira um botão **dentro da barra de cima do jogo** (mesmo lugar do botão de placar ou de sair), nunca flutuante. Cada jogo ganha o slot na sua barra (o Impostor já tem). O botão abre uma folha por cima do jogo.
- Contador de não lidas no botão e na aba (item 18).
- Teste de tela: nenhum `.gc.dock` no DOM do lobby; o botão existe na barra de cada jogo.

### P3. Home: amigos online clicáveis e chamar para uma sala

- Cada amigo online da Home vira um cartão tocável: tocar abre o cartão do jogador (item 5) com Perfil e "Chamar".
- **Modo seleção:** botão "Chamar amigos" liga caixas de seleção nos amigos online; barra fixa embaixo "Chamar N para uma sala" abre a escolha do jogo, cria a sala e envia o convite para todos de uma vez.
- Servidor: `POST /rooms/invites/batch` (lista de `@usuário` + código da sala; limite de 7 por chamada), usando `InvitesService.send` em laço, com resultado por pessoa ("enviado", "já está na sala", "convites demais"); o limite de 20 convites por minuto continua valendo.
- A lista passa de 6 para todos os online (rolagem), com a ordem: jogando agora, na sala, online.

### P4. Salas mostram se é amigo ou não

- A `PeopleList` (item 24) mostra em cada pessoa: selo **Amigo**, **Pedido enviado**, **Aceitar pedido**, ou o botão **Pedir amizade** (visível, não escondido). Convidados (sem conta) não têm ação de amizade e ganham o selo "Visitante".
- Mesmo selo no ranking final, no placar e no chat (nome com ponto de cor).
- Dados: a lista de amigos e pedidos já está no app (`useFriends`); a sala só conhece `userId`/`username`, então o cruzamento é no aparelho.

### 5. Cartão de jogador (`PlayerCard`)

Folha única (celular: sobe de baixo; PC: janela ao lado) aberta ao tocar em qualquer pessoa em qualquer tela: sala, ranking, final, chat, amigos.

- Topo: avatar, nome, @usuário, status ("online · jogando Mini Golf", "visto há 2 h"), selo de amizade.
- Ações (só as que fazem sentido): **Ver perfil**, **Pedir amizade / Remover amigo**, **Convidar para minha sala**, **Entrar na sala dele** (se estiver numa sala aberta), **Silenciar**, **Bloquear**, e para o líder **Expulsar** e **Passar a liderança**.
- Cada ação indisponível aparece apagada e, ao tocar, explica o motivo (item 25).

### 6. Perfil redesenhado

Segue a spec 090 sem mudanças (perfil de amigo e meu perfil, capas dos jogos nos recordes, "Agora" em destaque, privacidade) e ganha o botão **Entrar na sala dele**. A tabela `user_profile` e a migração continuam como na 090 (aplicação no banco só com um "sim" do Lucas).

### 7. "Jogaram com você"

- No fim de cada partida, e numa seção da tela de Amigos, as pessoas com quem se jogou nos últimos 14 dias, com o selo de amizade e "Pedir amizade" em um toque.
- Fonte: as partidas gravadas (`matches`) onde os dois participaram; se a tabela não guardar os participantes por partida, cria-se `recent_player` (aditiva: `user_id`, `other_id`, `last_game`, `last_at`). **Banco: só com "sim" do Lucas.**

### 9. Popup de convite premium

- Substitui o `InviteBanner`: cartão com o jogo (capa), quem chamou (avatar e selo de amizade), quantas pessoas já estão, botões **Entrar** e **Recusar**, "Ignorar por 1 h", e contagem de validade. Vários convites formam fila (um de cada vez, com "+2 convites").
- Convite que deixou de valer (sala cheia, fechada ou já em jogo) some com o aviso "A sala fechou" em vez de falhar ao tocar.
- Som curto e animação só de `transform`/`opacity`, respeitando `prefers-reduced-motion`.

### 10. Jogar de novo com os mesmos

- No fim da partida, um botão único cria a próxima sala e já leva todos os presentes (a revanche de hoje é por jogo e perde gente). Servidor: o líder pede `rematch-room`; a sala nova nasce com o mesmo jogo e regras, e cada pessoa recebe um convite com entrada automática (um toque em "Vamos").
- Quem não quer ir toca em "Agora não" e fica sem a sala.

### 12. Assistir (todos os jogos online)

Decisão do Lucas (30/11/2026): **todos os jogos online** podem ser assistidos, inclusive Mesmíssima, Já Deu?, Ecooo, Impostor e os de palavras: a pessoa espera e **vê o que os outros estão fazendo nas telas**, feito do jeito certo, não só um placar.

- **Como entra:** sala cheia ou em partida mostra "Assistir" ao lado de "Entrar" (e no cartão da pessoa, "Assistir a sala dele"). Espectador não ocupa vaga, não pontua, não aparece como jogador na lista (aparece numa linha "N assistindo") e pode usar o chat. Se a sala está no lobby e tem vaga, entra como jogador, como hoje.
- **Servidor:** novo papel `spectator` no motor base (`ColorRoomEngine`): entra por `joinAs: 'spectator'`, não conta em `maxPlayers` (limite próprio de 16 espectadores), recebe o mesmo instantâneo e os mesmos quadros da sala, **sem dados secretos** (papel do Impostor, palavra da vez da Mímica, cor ainda não revelada, mão de cada um nos jogos de palavras e cores: o instantâneo para espectador é montado por `snapshot(viewerId)` com `viewer = spectator`, que já filtra por pessoa) e **sem enviar nada** (todas as mensagens de jogo de espectador são ignoradas). Quem assiste vira jogador só no próximo lobby (botão "Entrar na próxima").
- **O que cada jogo mostra** (uma tela `SpectateView` por jogo, na mesma linguagem visual dele):
  - Corrida e ação em tempo real (Fox GP, Fut Fox, Ping Fox!, Atravessa!, Desmorona!, Counter Fox, Mini Golf): a cena do jogo em tempo real, seguindo quem está na frente ou a escolha do espectador (jogador anterior/próximo, como o Mini Golf já faz depois que a pessoa termina), com o placar ao vivo.
  - Cor, Tempo, Ecooo (rodadas): a tela da rodada em andamento (a cor ou o desafio) com quem já respondeu e, na revelação, as respostas de todos; o espectador não vê a resposta de ninguém antes do fim da rodada.
  - Palavras (Classic, Connect, Bee em sala): o andamento de cada pessoa (letras acertadas, grupos achados, pontos), sem revelar a palavra do dia antes do fim.
  - Social Table Games (Impostor e Mímica em sala): a mesma tela pública dos jogadores (fase, ordem de fala, quem já votou, placar, resultado), **sem** papéis nem palavras secretas; na Mímica, quem faz a mímica aparece e a palavra só na revelação.
  - Mesmíssima, Já Deu? e demais jogos de mesa em sala: a rodada e as respostas reveladas, no ritmo dos jogadores.
- **Etapas:** 12a) papel de espectador e instantâneo filtrado no servidor, com teste por jogo de que nada secreto vaza; 12b) botão "Assistir" e a faixa "assistindo"; 12c) uma `SpectateView` por jogo, na ordem: Mini Golf (já tem câmera), Fut Fox, Ping Fox!, Fox GP, Atravessa!, Desmorona!, Counter Fox, depois os de rodada (Cor, Tempo, Ecooo), palavras, Impostor, Mímica, Mesmíssima e Já Deu?. Cada jogo só ganha o botão quando a sua tela de espectador estiver pronta e testada; os que ainda não tiverem mostram o motivo ("a tela de espectador deste jogo ainda vai chegar").
- **Testes:** motor por jogo (espectador entra sem ocupar vaga, não vê segredo, não age, vira jogador no lobby seguinte) e e2e com duas janelas (uma jogando e uma assistindo) nos jogos já prontos.

### 13. Banner "Você tem uma sala em andamento"

- Na Home, se a pessoa está numa sala (já existe `/me/room`), um cartão fixo no topo: jogo, código, quantas pessoas, **Voltar para a sala** e **Sair**. Some ao entrar.

### 14. Passar a liderança

- Cartão da pessoa (líder): **Passar a liderança** com confirmação. Se o líder sai ou cai por mais de 30 s, a liderança passa sozinha para a pessoa que entrou primeiro, com aviso na sala. Servidor: `transferHost` no motor base e testes.

### 15. Silenciar e bloquear

Decisão do Lucas: **sem denúncia.**

- **Silenciar (na sala):** só para mim, some o chat da pessoa até eu sair da sala.
- **Bloquear (conta):** a pessoa não manda convite nem pedido de amizade, e some do chat para mim; lista em Amigos > Bloqueados com "Desbloquear". Tabela aditiva `user_block` (`user_id`, `blocked_id`, `created_at`).
- **Banco: só com "sim" do Lucas.**

### 18. Chat melhor (sem mensagens rápidas)

- **Menção com @:** digitar `@` abre as pessoas da sala; a mensagem menciona, a pessoa vê o nome destacado e a aba/botão pisca com "mencionou você".
- **"Digitando…":** evento leve `chat:typing` (no máximo 1 por 2 s), indicador por pessoa abaixo da lista.
- **Não lidas por aba:** contador no botão da barra e na aba Chat do lobby, zerando ao abrir; menções contam em separado.
- Servidor: `RoomChat` ganha menções (lista de `userId` por mensagem, validada contra membros) e o evento de digitação, sem guardar nada no banco. Limites e o `CHAT_MAX_LEN` ficam como estão.

### 19. Avisos de entrada e saída

- Linha de sistema no chat ("Ana entrou", "Bia saiu", "Caio foi tirado da sala", "Dani agora é líder") e um toque curto na lista (a pessoa aparece com uma animação de `transform`/`opacity`). Eventos vêm do servidor (`system` no `RoomChat`).

### 24. Lista única de pessoas (`PeopleList`)

- Componente único para todos os jogos: avatar (cor da conta), nome, selo de amizade (P4), coroa de líder, **pronto**, **desconectado**, sinal da conexão (quando houver), "(você)", e o toque abre o cartão (5).
- Substitui `MembersPanel`, a lista do `CounterFoxLobby` e a do `ImpostorSala`, mantendo as particularidades de cada jogo por meio de **slots** (por exemplo, o time no Fut Fox e a cor no Impostor).

### 25. Avisos e popups padronizados ("Por que não posso?")

Um catálogo de motivos que o servidor e o app compartilham, cada um com **texto claro** e **o que fazer**:

| Situação | Hoje | Passa a ser |
| --- | --- | --- |
| Começar sem o mínimo de pessoas | texto pequeno | "Faltam 1 pessoa para começar. Chame amigos." com botão Convidar |
| Pessoas sem "pronto" | "Falta 1 marcar pronto" | lista de quem falta ("Bia e Caio ainda não deram pronto") e botão "Chamar atenção" (toque curto no aparelho deles) |
| Começar sem configurar | possível ou erro mudo | aviso com o que está padrão e "Começar assim" ou "Configurar" |
| Não-líder tentando algo | botão apagado sem explicação | tocar explica ("Só o líder escolhe o jogo") |
| Sala cheia, fechada ou já em partida | erro que some | popup com o motivo e "Assistir" (item 12) ou "Voltar" |
| Convite repetido, já na sala, convites demais | mensagem curta | aviso no cartão, com quanto tempo falta |
| Jogo que pede conta (Counter Fox) para visitante | erro | popup com "Criar conta" e "Voltar" |
| Chat fechado, mensagem longa, silenciado | silêncio | aviso na hora no próprio campo |
| Conexão caiu | faixa | "Reconectando…" com o que ainda funciona, e o resultado ao voltar |
| Expulso, líder mudou, sala encerrada | variado | popup padrão com o motivo |

- Servidor: `RoomError` ganha um `code` estável (`NEED_PLAYERS`, `NOT_READY`, `NOT_HOST`, `ROOM_FULL`, `ROOM_CLOSED`, `NEED_ACCOUNT`, `KICKED`...) e o instantâneo da sala ganha `startBlockers` (lista de motivos para o "Começar" do líder). O texto fica no app (`reasons.ts`), com a mesma tabela usada nos testes.
- App: **um** componente de popup (`SocialSheet`/`ConfirmDialog` padronizados) e um **toast** padrão, no lugar dos três usados hoje (`ConfirmDialog`, `Confirm` do Impostor, `showNotice`). Botão desabilitado vira botão "apagado" que ainda recebe toque e explica.

## 4. Banco de dados (aditivo; nada é apagado nem alterado)

Todas dependem de um "sim" do Lucas, e cada migração é um arquivo novo em `apps/api/drizzle/`, aplicado por ele (`pnpm db:migrate`):

- `user_profile` (spec 090).
- `user_block` (item 15).
- `recent_player` (item 7), só se `matches` não bastar.

Nada do que é feito em memória (lista de expulsos, silenciados, menções, digitando, convites) precisa de banco.

## 5. Fases (cada uma termina com testes, mobile-audit, docs e commit)

**Andamento (30/11/2026):** feitos e testados em janelas reais e na varredura de celular (11 tamanhos): P1 expulsar em qualquer fase (cartão e folha Pessoas), P2 sem botão de chat solto no lobby e chat com Pessoas nas telas de partida e finais, P3 amigos online clicáveis e chamar vários, P4 selo de amizade, 5 cartão, 6 perfil (spec 090, sem migração: `user_prefs`), 7 Jogaram com você (só no aparelho), 9 convite premium, 12 assistir (servidor para todos os jogos; Mini Golf ao vivo; os outros jogos mostram fase, tempo, placar e pessoas), 13 banner de sala já existia, 14 passar a liderança, 18 chat com @, digitando e não lidas, 19 avisos de entrada e saída, 24 lista e cartão em todas as salas, 25 "por que não posso começar" nos lobbies, e telas de fim de partida com o tema do jogo. **Pendentes:** 10 (jogar de novo com os mesmos: hoje é a votação de revanche de cada jogo), 15 (bloquear; silenciar já existe) e `RoomError.code` no servidor, a tela de espectador com a cena de cada jogo (além do Mini Golf) e "Entrar na sala dele" (a presença ainda não leva o código da sala).

1. **Fundação (25, 24, 5):** `reasons.ts` e `RoomError.code`; popup, toast e botão apagado padrão; `PeopleList` e `PlayerCard` ligados à sala comum (substituem `MembersPanel`); selo de amizade (P4).
2. **Sala (P1, 14, 19):** expulsar padronizado em todos os jogos (inclusive em partida), passar a liderança, avisos de entrada/saída; Counter Fox e Impostor passam a usar a lista e o cartão únicos.
3. **Chat (P2, 18):** fim do `RoomChatDock` solto, botão na barra de cada jogo, menção, digitando, não lidas por aba.
4. **Home e convites (P3, 9, 13):** amigos online clicáveis, seleção em grupo, `invites/batch`, popup de convite, banner de sala em andamento.
5. **Pós-partida (10, 7):** jogar de novo com os mesmos, "Jogaram com você".
5b. **Assistir (12), em etapas:** papel de espectador no servidor e uma tela de espectador por jogo, na ordem do item 12 (todos os jogos online).
6. **Convivência (15):** silenciar e bloquear (depende do "sim" do banco).
7. **Perfil (6):** spec 090, com "Entrar na sala dele" e o cartão (depende do "sim" do banco).

Cada fase pode ir para a `main` sozinha (só com o pedido do Lucas). As fases 6 e 7 só vão para a `main` depois da migração aplicada.

## 6. Testes

- **Servidor (motores, sem rede):** `kick` em cada jogo, lista de expulsos, `transferHost` (manual e por queda), `startBlockers`, menções e digitando, `rematch-room`, `invites/batch` (limites e resultados).
- **App:** testes de componente da `PeopleList`/`PlayerCard`/popup; teste de ponta a ponta com duas e três janelas (`E2E_ROOMS=1`, como `golf-online.spec.ts`): expulsar, passar liderança, chat com menção, convite em grupo, sala em andamento.
- **Mobile:** `mobile-audit` nos 11 tamanhos e nas orientações para cartão, popup de convite, lista e barra de seleção da Home.

## 7. Riscos e decisões

- Trocar `MembersPanel`, a lista do Counter Fox e a do Impostor mexe em telas muito usadas: a troca é feita jogo a jogo, com os testes de tela existentes passando antes de seguir.
- "Assistir" em todos os jogos é a maior parte do trabalho: cada jogo precisa de uma tela de espectador e de um instantâneo sem segredos. Por isso vai em etapas por jogo, e cada jogo só ganha o botão quando a sua tela estiver pronta e testada (nunca um espectador vendo papel ou palavra secreta).
- Os convites atuais valem para qualquer pessoa com conta; bloquear (15) muda isso (convite de bloqueado é recusado em silêncio, sem avisar a pessoa bloqueada).
- Itens de banco só andam com o "sim" explícito do Lucas.

## 8. Decisões do Lucas (30/11/2026)

1. **Fut Fox e times:** o time continua sendo escolhido na própria lista de pessoas (slot da `PeopleList`).
2. **Assistir:** todos os jogos online, inclusive Mesmíssima e os de mesa; o espectador espera e vê o que as pessoas estão fazendo nas telas (item 12).
3. **Denúncia:** não existe; fica só silenciar e bloquear (item 15).
