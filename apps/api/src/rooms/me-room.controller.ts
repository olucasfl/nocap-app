import { BadRequestException, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthedRequest } from '../auth/auth.guard';
import { leaveMyRoom, myRoomInfo } from './color.room';
import { InvitesService } from './invites.service';

/**
 * "Em que sala eu estou?" e "sair dela", direto pelo servidor. O app usa para mostrar o aviso
 * "Você está na sala ..." e para o botão Sair funcionar mesmo quando a conexão da sala já caiu.
 */
@Controller('me/room')
@UseGuards(AuthGuard)
export class MeRoomController {
  constructor(private readonly invites: InvitesService) {}

  /** A sala ainda existe e dá para entrar? Usado antes de "Entrar na sala dele" (spec 092, item 5). */
  @Get('open/:code')
  open(@Param('code') code: string) {
    if (!/^[A-Za-z]{4}$/.test(code)) throw new BadRequestException('Código inválido');
    return this.invites.roomStatus(code);
  }

  @Get()
  current(@Req() req: AuthedRequest) {
    return { room: myRoomInfo(req.user.id) };
  }

  @Post('leave')
  @HttpCode(200)
  leave(@Req() req: AuthedRequest) {
    return { left: leaveMyRoom(req.user.id) };
  }
}
