// Fecha as frestas finas entre peças do piso das fases do Mini Golf (spec 092).
// Uso: node tools/art/minigolf/seal-cracks.mjs [--check]
// A física é só o que o `solid` do JSON diz: onde dois pedaços de piso não se encostam, existe uma fresta, e a bola de 24 cm
// pode cair por ela até o "fora do campo" que aparece embaixo (parece chão, mas é limbo). Aqui, toda fresta com menos de
// MAX_GAP de largura, com piso nos dois lados na mesma altura, ganha um remendo (2 triângulos por célula de 10 cm) com a
// altura e o material do piso vizinho. Vãos maiores são desenho da fase (buracos de propósito) e ficam como estão.
// Rodar de novo não muda nada (as frestas já fechadas não aparecem mais). Com --check só conta e sai com erro se achar.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../../../packages/games/src/minigolf/levels/', import.meta.url));
const R = 0.1; // célula
const MAX_GAP = 0.45; // m: fresta mais estreita que isto é remendada
const SPAN = 6; // até 60 cm de cada lado para achar piso
const key = (ix, iz) => ix * 100003 + iz;
const check = process.argv.includes('--check');

function floorTris(d, minNy = 0.5) {
  const T = d.solid.t, F = d.solid.f, M = d.solid.m, out = [];
  for (let i = 0; i < M.length; i++) {
    if (F[i] & 1) continue; // fora do campo não é piso
    const o = i * 9;
    const a = [T[o], T[o + 1], T[o + 2]], b = [T[o + 3], T[o + 4], T[o + 5]], c = [T[o + 6], T[o + 7], T[o + 8]];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
    const l = Math.hypot(nx, ny, nz) || 1;
    if (ny / l < minNy) continue; // só o que serve de piso
    out.push({ a, b, c, nx, ny, nz, m: M[i], f: F[i] });
  }
  return out;
}
const inTri = (x, z, t) => {
  const { a, b, c } = t;
  const d0 = (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]);
  const d1 = (c[0] - b[0]) * (z - b[2]) - (c[2] - b[2]) * (x - b[0]);
  const d2 = (a[0] - c[0]) * (z - c[2]) - (a[2] - c[2]) * (x - c[0]);
  return (d0 >= 0 && d1 >= 0 && d2 >= 0) || (d0 <= 0 && d1 <= 0 && d2 <= 0);
};
const yAt = (x, z, t) => t.a[1] - (t.nx * (x - t.a[0]) + t.nz * (z - t.a[2])) / t.ny;

/** Células (10 cm) de frestas estreitas do piso jogável de uma fase: `{ ix, iz, y, m }` com a altura e o material do vizinho. */
export function findCracks(d) {
  const ts = floorTris(d);
  if (!ts.length) return [];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const t of ts) for (const p of [t.a, t.b, t.c]) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
  const floor = new Map(); // célula -> { y, m }
  const i0 = Math.floor(x0 / R), i1 = Math.ceil(x1 / R), j0 = Math.floor(z0 / R), j1 = Math.ceil(z1 / R);
  for (let ix = i0; ix <= i1; ix++) for (let iz = j0; iz <= j1; iz++) {
    const x = (ix + 0.5) * R, z = (iz + 0.5) * R;
    let best = null;
    for (const t of ts) {
      if (!inTri(x, z, t)) continue;
      const y = yAt(x, z, t);
      if (!best || y > best.y) best = { y, m: t.m };
    }
    if (best) floor.set(key(ix, iz), best);
  }
  const hole = d.holes[0];
  const gapCells = new Map();
  for (let ix = i0; ix <= i1; ix++) for (let iz = j0; iz <= j1; iz++) {
    if (floor.has(key(ix, iz))) continue;
    const x = (ix + 0.5) * R, z = (iz + 0.5) * R;
    if (Math.hypot(x - hole.p[0], z - hole.p[2]) < hole.r + 0.35) continue; // o copo é um corte de propósito
    const near = (dx, dz) => { for (let k = 1; k <= SPAN; k++) { const f = floor.get(key(ix + dx * k, iz + dz * k)); if (f) return { ...f, k }; } return null; };
    const l = near(-1, 0), r = near(1, 0), u = near(0, -1), dn = near(0, 1);
    const fx = l && r && Math.abs(l.y - r.y) < 0.2 ? { y: (l.y * r.k + r.y * l.k) / (l.k + r.k), m: l.k <= r.k ? l.m : r.m, w: (l.k + r.k - 1) * R } : null;
    const fz = u && dn && Math.abs(u.y - dn.y) < 0.2 ? { y: (u.y * dn.k + dn.y * u.k) / (u.k + dn.k), m: u.k <= dn.k ? u.m : dn.m, w: (u.k + dn.k - 1) * R } : null;
    const pick = fx && fz ? (fx.w <= fz.w ? fx : fz) : fx ?? fz;
    if (pick) gapCells.set(key(ix, iz), { ix, iz, ...pick });
  }
  // um grupo de células vizinhas só é remendado se o grupo todo é estreito (não corta um vão grande em pedaços)
  const seen = new Set(), keep = [];
  for (const c0 of gapCells.values()) {
    if (seen.has(key(c0.ix, c0.iz))) continue;
    const comp = [], st = [c0];
    seen.add(key(c0.ix, c0.iz));
    while (st.length) {
      const c = st.pop();
      comp.push(c);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nk = key(c.ix + dx, c.iz + dz), nc = gapCells.get(nk);
        if (nc && !seen.has(nk)) { seen.add(nk); st.push(nc); }
      }
    }
    if (comp.every((c) => c.w < MAX_GAP)) keep.push(...comp);
  }
  return keep;
}

/** Acrescenta ao `solid` do JSON os remendos das células (2 triângulos por célula, com 5 cm de folga para cada lado). */
export function patchCracks(d, cells) {
  for (const c of cells) {
    const xa = c.ix * R - 0.05, xb = (c.ix + 1) * R + 0.05, za = c.iz * R - 0.05, zb = (c.iz + 1) * R + 0.05, y = c.y;
    // sentido que dá a normal para cima (+y)
    d.solid.t.push(xa, y, za, xa, y, zb, xb, y, za, xb, y, za, xa, y, zb, xb, y, zb);
    d.solid.m.push(c.m, c.m);
    d.solid.f.push(0, 0);
  }
}

/** Folga mínima (m) entre o piso jogável e o "fora do campo" que fica logo abaixo dele. */
export const OOB_CLEARANCE = 0.3;
const SHALLOW = 0.14; // abaixo disto o fora do campo está ao alcance de uma bola que afunda no piso numa batida
const SINK = 0.2; // quanto o fora do campo raso desce (as paredes vão até 75 cm abaixo, então o chão de fora segue coberto)

/**
 * Em várias fases há um "fora do campo" (a grama) 10 cm abaixo do piso inteiro: uma bola que cai de uma rampa e afunda
 * mais de 10 cm no piso encosta nele e volta para a tacada anterior, como se tivesse caído no limbo. Os triângulos de fora do
 * campo que ficam a menos de 14 cm abaixo de um piso jogável descem mais 20 cm (a clareza passa de 10 para 30 cm).
 * Devolve quantos triângulos desceram.
 */
export function lowerShallowOob(d) {
  const floors = floorTris(d, 0.3); // inclui rampa íngreme: a bola também rola nela
  if (!floors.length) return 0;
  const T = d.solid.t, F = d.solid.f;
  let moved = 0;
  for (let i = 0; i < F.length; i++) {
    if (!(F[i] & 1) || F[i] & 2) continue; // só fora do campo que não é água
    const o = i * 9;
    const a = [T[o], T[o + 1], T[o + 2]], b = [T[o + 3], T[o + 4], T[o + 5]], c = [T[o + 6], T[o + 7], T[o + 8]];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const ny = u[2] * v[0] - u[0] * v[2], nl = Math.hypot(u[1] * v[2] - u[2] * v[1], ny, u[0] * v[1] - u[1] * v[0]) || 1;
    if (ny / nl < 0.5) continue; // só o que serve de chão (parede e barranco íngreme ficam)
    // pontos de teste: uma grade de 10x10 dentro do triângulo (as peças de grama são enormes e só uma parte fica sob o piso)
    const pts = [];
    for (let p = 0; p <= 10; p++) for (let q = 0; q <= 10 - p; q++) {
      const w0 = p / 10, w1 = q / 10, w2 = 1 - w0 - w1;
      pts.push([a[0] * w0 + b[0] * w1 + c[0] * w2, a[2] * w0 + b[2] * w1 + c[2] * w2, a[1] * w0 + b[1] * w1 + c[1] * w2]);
    }
    let shallow = false;
    for (const [x, z, ty] of pts) {
      for (const f of floors) {
        if (!inTri(x, z, f)) continue;
        const gap = yAt(x, z, f) - ty;
        if (gap > 0.001 && gap < SHALLOW) { shallow = true; break; }
      }
      if (shallow) break;
    }
    if (!shallow) continue;
    T[o + 1] -= SINK; T[o + 4] -= SINK; T[o + 7] -= SINK;
    moved++;
  }
  return moved;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  let total = 0;
  for (let n = 1; n <= 25; n++) {
    const file = `${DIR}level-${n}.json`;
    const d = JSON.parse(readFileSync(file, 'utf8'));
    const keep = findCracks(d);
    total += keep.length;
    if (keep.length) console.log(`fase ${n}: ${keep.length} células de fresta ${check ? 'achadas' : 'remendadas'}`);
    if (check) {
      const shallow = lowerShallowOob(JSON.parse(JSON.stringify(d)));
      if (shallow) { console.log(`fase ${n}: ${shallow} triângulos de fora do campo rasos demais`); total += shallow; }
      continue;
    }
    if (keep.length) patchCracks(d, keep);
    const low = lowerShallowOob(d);
    if (low) console.log(`fase ${n}: ${low} triângulos de fora do campo desceram ${SINK * 100} cm`);
    if (keep.length || low) writeFileSync(file, JSON.stringify(d));
  }
  console.log(`${total} células de fresta ${check ? 'achadas' : 'remendadas'} no total`);
  if (check && total > 0) process.exit(1);
}
