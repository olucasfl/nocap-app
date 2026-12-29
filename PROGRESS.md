# PROGRESS.md: Arena de Heróis, refatoração completa (spec 094)

Estado salvo aqui para sobreviver a compactação de contexto. Cada fase só vira `[x]` quando compila (`tsc`), os testes passam e o build funciona.

Ordem de execução (por dependência): 4 (lógica) → 6 (modos) → 7 (arenas) → 3 (modelos e câmera) → 2 (gráficos) → 5 (HUD) → 1 (tela inicial) → QA.

- [ ] **Fase 1:** logo, tela inicial 3D ao vivo (hangar), cartões dos heróis e seletor de modos
- [ ] **Fase 2:** gráficos PBR, IBL, pós-processamento, reflexo planar, luz volumétrica
- [ ] **Fase 3:** modelos articulados, câmera, estados de animação, game feel
- [~] **Fase 4 (servidor feito, falta visual/partículas):** kits PvP dos 4 heróis, Ultimate carregável, partículas em GPU
- [ ] **Fase 5:** HUD de combate completo
- [~] **Fase 6 (regras e bots no servidor prontos e testados; falta HUD e lobby):** os 5 modos de jogo
- [~] **Fase 7 (colisão, spawns, âncoras e pads prontos e testados; falta o visual):** os 5 mapas

## Decisões
- Heróis: Aracnídeo, Armadura Tech, Deus do Trovão e Supersoldado (nomes genéricos do pedido; visual e poderes autorais). Ficam nos mesmos 4 índices de `HA_KITS` (Tecelão, Armadura, Estrondo, Bastião).
- Sem `three-mesh-bvh` nem `three-nebula`: colisão continua no Rapier, partículas em `InstancedMesh`/`Points` próprios.
- Verificação final com Playwright instalado no ambiente (os MCPs só carregam depois de reiniciar a sessão).
- Trabalho na branch `claude/optimistic-hopper-c99o6c`.

## Diário

- Servidor (`packages/games/src/heroarena/sim.ts`, `maps.ts`, `modes.ts`): ult no botão R (`ab: 4`), status, passivas, times, rodadas, dominação, caos com orbs, horda e treino com bonecos. 1208 testes verdes.
