# PROGRESS.md: Arena de Heróis, refatoração completa (spec 094)

Estado salvo aqui para sobreviver a compactação de contexto. Cada fase só vira `[x]` quando compila (`tsc`), os testes passam e o build funciona.

Ordem de execução (por dependência): 4 (lógica) → 6 (modos) → 7 (arenas) → 3 (modelos e câmera) → 2 (gráficos) → 5 (HUD) → 1 (tela inicial) → QA.

- [x] **Fase 1:** logo SVG animada, hangar 3D com partículas GPU, órbita e teletransporte, cartões com passiva e Ultimate, seletor de modos com miniatura do mapa
- [x] **Fase 2:** PBR procedural limpo, névoa escura, bloom, reflexo planar, luz volumétrica suave, prédios de vidro
- [~] **Fase 3:** paletas e peças novas dos 4 heróis, câmera over-the-shoulder com FOV dinâmico feitos; hitstop feito; faltam trails nos golpes, IK e modelos esqueléticos próprios
- [~] **Fase 4 (feita: Ultimates, poderes especiais V, efeitos no cliente):** kits PvP dos 4 heróis, Ultimate carregável, partículas em GPU
- [x] **Fase 5:** HUD com Ultimate circular, escudo, barra por modo, mira por herói, placar com times
- [x] **Fase 6:** os 5 modos de jogo
- [x] **Fase 7:** os 5 mapas

## Decisões
- Heróis: Aracnídeo, Armadura Tech, Deus do Trovão e Supersoldado (nomes genéricos do pedido; visual e poderes autorais). Ficam nos mesmos 4 índices de `HA_KITS` (Tecelão, Armadura, Estrondo, Bastião).
- Sem `three-mesh-bvh` nem `three-nebula`: colisão continua no Rapier, partículas em `InstancedMesh`/`Points` próprios.
- Verificação final com Playwright instalado no ambiente (os MCPs só carregam depois de reiniciar a sessão).
- Trabalho na branch `claude/optimistic-hopper-c99o6c`.

## Diário

- Servidor (`packages/games/src/heroarena/sim.ts`, `maps.ts`, `modes.ts`): ult no botão R (`ab: 4`), status, passivas, times, rodadas, dominação, caos com orbs, horda e treino com bonecos. 1208 testes verdes.
- Cliente (29/12): mapas, HUD por modo, tecla R e botão touch, troca de herói no treino (1 a 4), logo, miniaturas, hangar com partículas, carros compostos, escudo redondo, núcleo do reator vazado. Verificação por Playwright sem erros de console.
