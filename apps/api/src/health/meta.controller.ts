import { Controller, Get } from '@nestjs/common';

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
    return { commit: process.env.RENDER_GIT_COMMIT ?? process.env.GIT_COMMIT ?? 'dev', features: [...SERVER_FEATURES] };
  }
}
