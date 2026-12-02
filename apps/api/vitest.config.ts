import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const stub = fileURLToPath(new URL('./test/colyseus-redis-stub.ts', import.meta.url));

export default defineConfig({
  resolve: {
    // sem Redis (instância única): ver o comentário do stub
    alias: { '@colyseus/redis-driver': stub, '@colyseus/redis-presence': stub },
  },
  test: {
    // o alias acima só vale para o que o Vite processa: o `colyseus` e o que ele puxa passam por aqui
    server: { deps: { inline: [/colyseus/] } },
    setupFiles: ['./test/preload-maps.ts'],
    // Os testes com servidor Colyseus real não rodam em processo filho (o canal de mensagens dele
    // colide com o do Colyseus); em threads funcionam.
    poolMatchGlobs: [['**/*.integration.test.ts', 'threads']],
  },
});
