import { Injectable } from '@nestjs/common';
import { matchMaker } from 'colyseus';
import { limiter } from '../common/rate-limit';
import { FriendsService } from '../friends/friends.service';
import { PushService } from '../push/push.service';
import { InvitesStore } from './invites.store';

/** Nome do jogo no texto da notificação. */
const PUSH_GAME_LABEL: Record<string, string> = {
  color: 'Mesmíssima',
  time: 'Já Deu?',
  eco: 'Ecooo',
  impostor: 'Impostor',
  atravessa: 'Atravessa!',
  desmorona: 'Desmorona!',
  foxgp: 'Fox GP',
  golf: 'Mini Golf',
  bola: 'Fut Fox',
  pingpong: 'Ping Fox!',
  foxshot: 'Counter Fox',
};

/** Convites para sala: para qualquer pessoa com conta, e em qualquer fase: no lobby (ou no Fut Fox, em partida) entra para jogar se tem vaga; no meio da partida entra assistindo. */
@Injectable()
export class InvitesService {
  readonly store = new InvitesStore();

  constructor(
    private readonly friends: FriendsService,
    private readonly push: PushService,
  ) {}

  /** Chamado pela sala. Quem não existe (ou é você mesmo) recebe o erro de volta. */
  async send(
    from: { id: string; username: string },
    toUsername: string,
    code: string,
    /** A sala sabe quem já está nela (ninguém convida quem já entrou). */
    alreadyIn: (userId: string) => boolean = () => false,
  ) {
    if (!limiter.hit(`invite|${from.id}`, 20, 60_000).ok) {
      throw new Error('Convites demais em pouco tempo. Espere um instante.');
    }
    const to = await this.friends.userByUsername(toUsername);
    if (to.id === from.id) throw new Error('Você já está na sala');
    if (alreadyIn(to.id)) throw new Error(`@${to.username} já está na sala`);
    this.store.add({
      toUserId: to.id,
      fromUserId: from.id,
      fromUsername: from.username,
      code,
    });
    // quem está fora do app recebe também a notificação (sem travar nem derrubar o convite se ela falhar)
    void this.pushInvite(from, to.id, code).catch((e) => console.error('falha no push do convite', e));
    return { username: to.username };
  }

  /** Notificação do convite para quem está offline e liga isso no perfil (spec 092, item 9). */
  private async pushInvite(from: { id: string; username: string }, toId: string, code: string): Promise<void> {
    if (!this.push.keys) return;
    const presence = await this.friends.activityOf(toId);
    if (presence.online) return; // quem está no app já vê o aviso dentro dele
    const [fromFriend, info] = await Promise.all([this.friends.areFriends(toId, from.id), this.openInfo(code)]);
    await this.push.notifyInvite(toId, { fromUsername: from.username, fromFriend, gameLabel: info?.game ? (PUSH_GAME_LABEL[info.game] ?? null) : null, code });
  }

  /** A sala existe, está no lobby e não lotou: devolve o que o convite mostra (jogo e gente), ou null. */
  private async openInfo(code: string): Promise<{ playing?: boolean; game: string | null; members: number | null; max: number | null } | null> {
    try {
      const room = await matchMaker.getRoomById(code);
      if (!room || room.locked) return null;
      const metadata = room.metadata as
        | { phase?: string; joinable?: boolean; game?: string; members?: number; max?: number }
        | undefined;
      // quem assiste ocupa conexão mas não vaga: a lotação vem dos metadados da sala (jogadores), não de `room.clients`
      const full = metadata?.members != null && metadata?.max != null ? metadata.members >= metadata.max : room.clients >= room.maxClients;
      // em partida a pessoa entra assistindo (sem vaga): só some quando a sala lotou de gente, vagas e plateia
      const seats = metadata?.phase === 'lobby' || metadata?.joinable === true;
      const open = seats ? !full : room.clients < room.maxClients;
      if (!open) return null;
      return {
        playing: !seats,
        game: metadata?.game ?? null,
        members: metadata?.members ?? room.clients,
        max: metadata?.max ?? room.maxClients,
      };
    } catch {
      return null;
    }
  }

  /** A sala `code` ainda existe e dá para entrar? `playing`: a partida começou (só dá para assistir). */
  async roomStatus(code: string): Promise<{ open: boolean; playing: boolean; game: string | null }> {
    const info = await this.openInfo(code.toUpperCase());
    return info ? { open: true, playing: !!info.playing, game: info.game } : { open: false, playing: false, game: null };
  }

  async listFor(userId: string) {
    const codes = this.store.codesFor(userId);
    const open = new Map<string, { playing?: boolean; game: string | null; members: number | null; max: number | null }>();
    for (const code of codes) {
      const info = await this.openInfo(code);
      if (info) open.set(code, info);
    }
    return this.store
      .listFor(userId, (code) => open.has(code))
      .map((i) => ({
        id: i.id,
        code: i.code,
        from: { username: i.fromUsername },
        createdAt: new Date(i.createdAt).toISOString(),
        game: open.get(i.code)?.game ?? null,
        playing: open.get(i.code)?.playing ?? false,
        members: open.get(i.code)?.members ?? null,
        max: open.get(i.code)?.max ?? null,
      }));
  }

  decline(userId: string, id: string) {
    return { removed: this.store.remove(userId, id) };
  }

  /** Entrou na sala: os convites dela deixam de valer. */
  consume(userId: string, code: string) {
    this.store.consumeCode(userId, code);
  }
}
