# Spec 094: Arena de Heróis, modos, mapas, Ultimates e visual

Continua a spec 093. Pedido do Lucas (29/12/2026), com as regras do projeto liberadas por ele para este trabalho.

## Escopo
- 5 modos no servidor (`packages/games/src/heroarena/modes.ts`, `sim.ts`): Duelo e Arena 2v2 (melhor de 5, 90 s, zona de morte súbita), Dominação (captura, disputa, prorrogação), Caos todos contra todos (15 abates, orbs de cura e de Ultimate), Horda (ondas, chefe a cada 3, combo) e Treino (bonecos com DPS, recarga infinita, troca de herói).
- 5 mapas (`maps.ts`): Ponte Bifrost, Heliporto da Torre, Cruzamento Neon, Reator em Colapso e Sala de Simulação, com colisão, spawns, âncoras de teia, jump pads, portais e orbs.
- Ultimate no botão R (`ab: 4`), carga por dano causado, dano recebido, tempo e abate; 4 Ultimates, 4 passivas, status (lento, preso, acelerado), parry, balanço de teia.
- Cliente: `MapScenery.ts` (PBR procedural, luz volumétrica, reflexo planar, céu e partículas por mapa), HUD por modo, medidor circular da Ultimate, escudo, efeitos das Ultimates, troca de herói no treino (teclas 1 a 4), logo e miniaturas de mapa, hangar com partículas na GPU.

- Poder especial por herói (V ou botão direito, `ab: 5`): Micro-mísseis (Armadura), Armadilha de teia (Tecelão), Escudo ricochete (Bastião) e Martelo que volta (Estrondo); hitstop nos golpes fortes.

## Fora do escopo desta entrega
Modelos esqueléticos novos (os 4 heróis usam o manequim base vestido por `HeroGear`); bloom seletivo por máscara.

## Testes
`modes.test.ts` (27) mais os de `heroarena.test.ts`, `bots.test.ts` e os da sala na API. Verificação visual por Playwright em `.claude/shots/`.
