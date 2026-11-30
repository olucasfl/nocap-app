/**
 * Modo espectador do Mini Golf em sala: quem já terminou o buraco (encaçapou ou acabaram as tacadas) assiste a quem ainda
 * joga. Estado 0 = pronta, 1 = rolando, 2 = no buraco, 3 = sem tacadas.
 */

/** Quem pode ser assistido: todos que ainda jogam, menos eu, na ordem da sala. */
export function golfWatchList(ids: readonly string[], status: Readonly<Record<string, number>>, me: string): string[] {
  return ids.filter((id) => id !== me && (status[id] ?? 0) < 2);
}

/** Quem assistir agora: o escolhido, se ainda joga; senão o primeiro da lista (ou ninguém). */
export function golfPickWatch(list: readonly string[], chosen: string | null): string | null {
  return chosen !== null && list.includes(chosen) ? chosen : (list[0] ?? null);
}

/** O anterior (-1) ou o próximo (+1) da lista, dando a volta. Com menos de dois, fica quem está. */
export function golfCycleWatch(list: readonly string[], current: string | null, dir: 1 | -1): string | null {
  if (list.length < 2) return golfPickWatch(list, current);
  const i = Math.max(0, list.indexOf(current ?? ''));
  return list[(i + dir + list.length) % list.length]!;
}
