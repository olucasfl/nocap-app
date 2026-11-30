/**
 * O perfil que a pessoa escreve (spec 090): frase, cor do avatar, jogo favorito e o que os amigos podem ver. Vive em
 * `user_prefs` (chave `profile`), sem tabela nova, como o Mini Golf e o Fox GP. Tudo é opcional: quem nunca editou tem os
 * padrões e nada quebra.
 */
export interface StoredProfile {
  bio?: string;
  /** Posição na paleta de avatares do app (0 a 11). */
  avatarColor?: number;
  /** Id do jogo favorito (o mesmo dos recordes). */
  favoriteGame?: string;
  showOnline?: boolean;
  showActivity?: boolean;
  showRecords?: boolean;
}

export const PROFILE_BIO_MAX = 140;

/** O padrão de quem nunca editou: tudo visível aos amigos. */
export function profileWithDefaults(p: StoredProfile | null | undefined) {
  return {
    bio: p?.bio?.trim() ?? '',
    avatarColor: typeof p?.avatarColor === 'number' ? p.avatarColor : null,
    favoriteGame: p?.favoriteGame ?? null,
    showOnline: p?.showOnline ?? true,
    showActivity: p?.showActivity ?? true,
    showRecords: p?.showRecords ?? true,
  };
}

export interface FriendView {
  online: boolean;
  activity: unknown;
  lastSeenAt: string | null;
  lastPlayed: unknown;
}

/**
 * O que um amigo pode ver, respeitando a privacidade de quem é visto: sem "online" não há online nem "visto por último";
 * sem atividade some o "jogando X"; sem recordes as estatísticas saem (`stats: null`).
 */
export function friendProfileView<S>(
  stats: S,
  presence: FriendView,
  stored: StoredProfile | null | undefined,
  memberSince: Date | string | null,
) {
  const p = profileWithDefaults(stored);
  return {
    stats: p.showRecords ? stats : null,
    recordsHidden: !p.showRecords,
    online: p.showOnline ? presence.online : false,
    activity: p.showOnline && p.showActivity ? presence.activity : null,
    lastSeenAt: p.showOnline ? presence.lastSeenAt : null,
    lastPlayed: p.showRecords ? presence.lastPlayed : null,
    profile: {
      bio: p.bio,
      avatarColor: p.avatarColor,
      favoriteGame: p.favoriteGame,
      memberSince: memberSince ? new Date(memberSince).toISOString() : null,
    },
  };
}
