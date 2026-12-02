import { Body, Controller, Delete, ForbiddenException, Get, Headers, HttpCode, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { AuthGuard, type AuthedRequest } from '../auth/auth.guard';
import { RateLimit, RateLimitGuard } from '../common/rate-limit';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PushService } from './push.service';

const b64u = z.string().regex(/^[A-Za-z0-9_-]+$/).min(8).max(200);
const subscribeSchema = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith('https://'), 'precisa ser https'),
  keys: z.object({ p256dh: b64u, auth: b64u }),
});
const endpointSchema = z.object({ endpoint: z.string().url().max(1000) });
const prefsSchema = z.object({ invites: z.boolean().optional(), streak: z.boolean().optional() }).strict();

/** Assinatura de notificações do aparelho e preferências (convites, sequência). Spec 092, item 9. */
@Controller('me/push')
@UseGuards(AuthGuard, RateLimitGuard)
export class PushController {
  constructor(private readonly push: PushService) {}

  /** Este aparelho e esta conta: quantos aparelhos assinados e as preferências. */
  @Get()
  @RateLimit({ limit: 60, windowMs: 60_000 })
  async state(@Req() req: AuthedRequest, @Query('endpoint') endpoint?: string) {
    const [st, prefs] = await Promise.all([this.push.state(req.user.id, endpoint), this.push.prefs(req.user.id)]);
    return { ...st, prefs: { invites: prefs.invites !== false, streak: prefs.streak !== false } };
  }

  @Post('subscribe')
  @HttpCode(200)
  @RateLimit({ limit: 20, windowMs: 60_000 })
  async subscribe(@Req() req: AuthedRequest, @Body(new ZodValidationPipe(subscribeSchema)) body: z.infer<typeof subscribeSchema>) {
    await this.push.subscribe(req.user.id, { endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth }, (req.headers?.['user-agent'] as string | undefined)?.slice(0, 200) ?? null);
    return { ok: true };
  }

  @Delete('subscribe')
  @HttpCode(200)
  @RateLimit({ limit: 20, windowMs: 60_000 })
  async unsubscribe(@Req() req: AuthedRequest, @Body(new ZodValidationPipe(endpointSchema)) body: z.infer<typeof endpointSchema>) {
    await this.push.unsubscribe(req.user.id, body.endpoint);
    return { ok: true };
  }

  @Put('prefs')
  @HttpCode(200)
  @RateLimit({ limit: 30, windowMs: 60_000 })
  async savePrefs(@Req() req: AuthedRequest, @Body(new ZodValidationPipe(prefsSchema)) body: z.infer<typeof prefsSchema>) {
    const p = await this.push.savePrefs(req.user.id, body);
    return { prefs: { invites: p.invites !== false, streak: p.streak !== false } };
  }
}

/** Confere o segredo do agendador em tempo constante. Sem `CRON_SECRET` configurado, ninguém entra. */
export function cronSecretOk(given: string | undefined, expected = process.env.CRON_SECRET): boolean {
  if (!expected || expected.length < 16 || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Gatilho chamado de fora (GitHub Actions, de hora em hora): lembrete de sequência e aviso de sequência perdida. */
@Controller('internal/push')
@UseGuards(RateLimitGuard)
export class PushCronController {
  constructor(private readonly push: PushService) {}

  @Post('streak')
  @HttpCode(200)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  async streak(@Headers('x-cron-secret') secret?: string) {
    if (!cronSecretOk(secret)) throw new ForbiddenException('Segredo inválido');
    return this.push.runStreak();
  }
}
