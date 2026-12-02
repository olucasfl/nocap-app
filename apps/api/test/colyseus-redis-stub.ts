/**
 * O `colyseus` puxa `@colyseus/redis-driver` e `@colyseus/redis-presence` como pares opcionais, e a instalação traz uma
 * geração (0.18) que não combina com o `@colyseus/core` 0.16 e quebra o carregamento nos testes. Não usamos Redis (uma
 * instância só), então os testes trocam os dois por este vazio.
 */
export class RedisDriver {}
export class RedisPresence {}
