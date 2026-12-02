import { Controller, Get } from '@nestjs/common';
import { pushKeysFromEnv } from '../push/push.service';

/**
 * O que esta API sabe fazer. O site consulta antes de mostrar uma tela que depende de recurso novo e avisa "servidor
 * desatualizado" em vez de deixar a pessoa tentar e falhar (spec 092, item 1). Todo recurso que o site passa a exigir
 * entra aqui.
 */
export const SERVER_FEATURES = ['profile', 'room-codes', 'room-error-codes', 'invites-playing'] as const;

@Controller('meta')
export class MetaController {
  @Get()
  meta() {
    // o push só existe com as chaves VAPID configuradas; a chave PÚBLICA vai junto para o aparelho poder assinar
    const pushKey = pushKeysFromEnv()?.publicKey ?? null;
    return {
      commit: process.env.RENDER_GIT_COMMIT ?? process.env.GIT_COMMIT ?? 'dev',
      features: pushKey ? [...SERVER_FEATURES, 'push'] : [...SERVER_FEATURES],
      pushKey,
    };
  }
}
