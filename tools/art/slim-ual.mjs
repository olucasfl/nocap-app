// Ferramenta de trabalho (fora do package.json): recorta a Universal Animation Library (Quaternius, CC0) em arquivos
// leves para a Arena de Heróis. Uso: node slim-ual.mjs <ual1.glb> <ual2.glb> <pastaSaida>
// Precisa de @gltf-transform/core e @gltf-transform/functions instalados fora do repositório (NODE_PATH).
import { NodeIO } from '@gltf-transform/core';
import { prune, dedup } from '@gltf-transform/functions';
import { mkdirSync } from 'node:fs';

const [ual1, ual2, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const io = new NodeIO();

const KEEP1 = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Punch_Jab', 'Punch_Cross', 'Kick',
  'Hit_Chest', 'Hit_Head', 'Hit_Shoulder_L', 'Hit_Shoulder_R', 'Death01', 'Death02', 'Spell_Simple_Shoot', 'Spell_Double_Shoot_Loop', 'Idle_Tired_Loop'];
const KEEP2 = ['Melee_Hook', 'Melee_Uppercut', 'Melee_Knee', 'Melee_Combo', 'Hit_Knockback', 'DoubleJump', 'Sword_Block'];

async function slim(src, keep, dst, keepMesh) {
  const doc = await io.read(src);
  const root = doc.getRoot();
  // dispor só a animação deixa as chaves (accessors) para trás: leva os canais e amostradores junto
  for (const a of root.listAnimations()) {
    if (keep.includes(a.getName())) continue;
    a.listChannels().forEach((c) => c.dispose());
    a.listSamplers().forEach((x) => x.dispose());
    a.dispose();
  }
  if (!keepMesh) for (const n of root.listNodes()) { if (n.getMesh()) n.setMesh(null); if (n.getSkin()) n.setSkin(null); }
  await doc.transform(prune({ keepLeaves: false }), dedup(), prune());
  await io.write(dst, doc);
  console.log(dst, root.listAnimations().length, 'clips');
}
await slim(ual1, KEEP1, `${out}/hero.glb`, true);
await slim(ual2, KEEP2, `${out}/hero-moves.glb`, false);
