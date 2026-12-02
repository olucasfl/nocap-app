const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3333';

export const apiBase = BASE;

/** Token da sessão (plugin bearer do Better Auth); sem conta, a requisição segue anônima. */
function authHeader(): Record<string, string> {
  try {
    const token = localStorage.getItem('nocap-token');
    return token ? { authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Corpo da resposta de erro (corpo da resposta do servidor). */
    readonly body?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...authHeader(), ...init?.headers },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(res.status, body?.message ?? res.statusText, body);
  }
  // 204 (apagar) não tem corpo
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Única porta de saída do web para a API. */
export const apiClient = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  delete: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'DELETE', ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
};
