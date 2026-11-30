import { apiClient } from './api-client';
import { GAME_LABELS } from './activity';

/** O perfil que a pessoa escreve (spec 090): vive na conta (`/me/prefs/profile`). Tudo é opcional. */
export interface MyProfile {
  bio?: string;
  avatarColor?: number;
  favoriteGame?: string;
  showOnline?: boolean;
  showActivity?: boolean;
  showRecords?: boolean;
}

export const BIO_MAX = 140;

export const fetchMyProfile = () => apiClient.get<{ profile: MyProfile }>('/me/prefs/profile');

/** `null` apaga a cor e o jogo favorito; campos ausentes ficam como estão. */
export const saveMyProfile = (p: {
  bio?: string;
  avatarColor?: number | null;
  favoriteGame?: string | null;
  showOnline?: boolean;
  showActivity?: boolean;
  showRecords?: boolean;
}) => apiClient.put<{ profile: MyProfile }>('/me/prefs/profile', p);

/** As 12 cores do avatar (posição guardada na conta). A cor do texto em cima é sempre escura. */
export const AVATAR_COLORS = [
  '#ff7d26',
  '#ffd23f',
  '#33c27f',
  '#4d8dff',
  '#ff9ecf',
  '#9a5cff',
  '#2fd6d0',
  '#e5303a',
  '#b8f03a',
  '#ff5a4d',
  '#f4f4ef',
  '#8a94ad',
];

/** A cor do avatar de quem não escolheu: estável pelo @usuário. */
export function avatarColorOf(username: string, chosen: number | null | undefined): string {
  if (typeof chosen === 'number' && AVATAR_COLORS[chosen]) return AVATAR_COLORS[chosen]!;
  let h = 0;
  for (const ch of username) h = (h * 31 + ch.charCodeAt(0)) % AVATAR_COLORS.length;
  return AVATAR_COLORS[h]!;
}

/** Os jogos que se pode escolher como favorito (os mesmos nomes do resto do app). */
export const FAVORITE_GAMES: { id: string; label: string }[] = Object.entries(GAME_LABELS)
  .filter(([id]) => id !== 'words')
  .map(([id, label]) => ({ id, label }));

export const favoriteLabel = (id: string | null | undefined) => (id ? (GAME_LABELS[id] ?? null) : null);

/** "Membro desde nov/2026". */
export function memberSince(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const month = d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  return `Membro desde ${month}/${d.getFullYear()}`;
}
