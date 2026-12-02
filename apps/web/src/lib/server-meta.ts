import { useQuery } from '@tanstack/react-query';
import { apiBase } from './api-client';

/** O que a API sabe fazer (`GET /meta`). Uma API antiga não tem a rota: isso conta como "sem recurso novo". */
export interface ServerMeta {
  commit: string;
  features: string[];
}

/** `true` / `false` / `'unknown'` (ainda carregando ou a API não respondeu: não bloqueia ninguém). */
export type FeatureState = true | false | 'unknown';

/** Função pura: o estado de um recurso a partir do que a API respondeu. `undefined` = carregando, `null` = sem resposta. */
export function featureState(meta: ServerMeta | null | undefined, feature: string, apiReached: boolean): FeatureState {
  if (meta === undefined) return 'unknown';
  if (meta === null) return apiReached ? false : 'unknown';
  return meta.features.includes(feature);
}

export const SERVER_META_KEY = ['server-meta'] as const;

/**
 * O servidor já tem este recurso? Sem `/meta` (API antiga, 404) devolve `false`; API fora do ar ou ainda carregando,
 * `'unknown'` (a tela segue normal e o erro, se vier, aparece na hora).
 */
export function useServerFeature(feature: string): FeatureState {
  const q = useQuery({
    queryKey: SERVER_META_KEY,
    queryFn: async () => {
      try {
        const res = await fetch(`${apiBase}/meta`, { headers: { accept: 'application/json' } });
        if (res.status === 404) return { old: true as const };
        if (!res.ok) return { down: true as const };
        const body = (await res.json()) as Partial<ServerMeta>;
        return { meta: { commit: String(body.commit ?? ''), features: Array.isArray(body.features) ? body.features.map(String) : [] } satisfies ServerMeta };
      } catch {
        return { down: true as const };
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
  const d = q.data;
  if (!d) return 'unknown';
  if ('old' in d) return false;
  if ('down' in d) return 'unknown';
  return featureState(d.meta, feature, true);
}
