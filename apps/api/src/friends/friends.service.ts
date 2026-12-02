import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { FriendRelation, FriendshipRow, UserRef } from './friends.repository';
import { FriendsRepository } from './friends.repository';
import { friendProfileView } from './profile';
import { PresenceService, type Activity, type LastPlayed, type Presence } from './presence.service';

/** Pedidos de amizade enviados e ainda sem resposta (anti-spam). */
export const MAX_PENDING_OUT = 50;

export type RelationState = 'none' | 'friends' | 'outgoing' | 'incoming';

/** Só @usuário sai daqui: nome real, e-mail e ids de usuário ficam no servidor. */
export interface PublicUser {
  username: string;
}

@Injectable()
export class FriendsService {
  constructor(
    private readonly repo: FriendsRepository,
    private readonly presence?: PresenceService,
  ) {}

  private async userOrFail(username: string): Promise<UserRef> {
    const user = await this.repo.findUserByUsername(username.trim().toLowerCase());
    if (!user) throw new NotFoundException('Não achamos ninguém com esse usuário');
    return user;
  }

  /** Estado da relação de `me` com `other`, olhando a linha (em qualquer direção). */
  private stateOf(me: string, row: FriendshipRow | null): RelationState {
    if (!row) return 'none';
    if (row.status === 'accepted') return 'friends';
    return row.requesterId === me ? 'outgoing' : 'incoming';
  }

  /** `a` e `b` são amigos (pedido aceito)? */
  async areFriends(a: string, b: string): Promise<boolean> {
    const rows = await this.repo.relationsWith(a, [b]);
    return rows.some((r) => r.status === 'accepted');
  }

  async search(me: string, q: string): Promise<(PublicUser & { state: RelationState })[]> {
    const users = await this.repo.searchUsers(q.trim().toLowerCase(), me, 10);
    const rows = await this.repo.relationsWith(
      me,
      users.map((u) => u.id),
    );
    return users.map((u) => ({
      username: u.username,
      state: this.stateOf(
        me,
        rows.find((r) => r.requesterId === u.id || r.addresseeId === u.id) ?? null,
      ),
    }));
  }

  async list(me: string) {
    const rows: FriendRelation[] = await this.repo.listFor(me);
    const pick = (f: (r: FriendRelation) => boolean) =>
      rows.filter(f).map((r) => ({ username: r.otherUsername }));
    const friendRows = rows.filter((r) => r.status === 'accepted');
    // Online, última visita e último jogo de cada amigo (sem isso a lista ainda funciona).
    const ids = friendRows.map((r) => (r.requesterId === me ? r.addresseeId : r.requesterId));
    const [seen, played] = this.presence
      ? await Promise.all([this.presence.of(ids), this.presence.lastPlayed(ids)])
      : [new Map<string, Presence>(), new Map<string, LastPlayed>()];
    return {
      friends: friendRows.map((r, i) => ({
        username: r.otherUsername,
        online: seen.get(ids[i]!)?.online ?? false,
        activity: seen.get(ids[i]!)?.activity ?? null,
        lastSeenAt: seen.get(ids[i]!)?.lastSeenAt ?? null,
        lastPlayed: played.get(ids[i]!) ?? null,
      })),
      incoming: pick((r) => r.status === 'pending' && r.addresseeId === me),
      outgoing: pick((r) => r.status === 'pending' && r.requesterId === me),
    };
  }

  /** Online, última visita e última partida de uma pessoa (perfil de amigo). */
  async activityOf(userId: string) {
    if (!this.presence) return { online: false, activity: null, lastSeenAt: null, lastPlayed: null };
    const [seen, played] = await Promise.all([
      this.presence.of([userId]),
      this.presence.lastPlayed([userId]),
    ]);
    return {
      online: seen.get(userId)?.online ?? false,
      activity: seen.get(userId)?.activity ?? null,
      lastSeenAt: seen.get(userId)?.lastSeenAt ?? null,
      lastPlayed: played.get(userId) ?? null,
    };
  }

  /** O perfil de um amigo como ele quer ser visto (privacidade aplicada): frase, cor, favorito, online, atividade e recordes. */
  async friendView<S>(userId: string, stats: S) {
    const [presence, row] = await Promise.all([this.activityOf(userId), this.repo.profileRow(userId)]);
    return friendProfileView(stats, presence, row.profile, row.createdAt);
  }

  /** A conta está com o app aberto (batimento). */
  ping(userId: string, activity?: Activity | null) {
    return this.presence?.touch(userId, activity);
  }

  /** Se a outra pessoa já tinha pedido, o pedido cruzado vira amizade na hora. */
  async request(me: string, username: string): Promise<{ state: RelationState }> {
    const other = await this.userOrFail(username);
    if (other.id === me) throw new BadRequestException('Você não pode adicionar você mesmo');

    const existing = await this.repo.findBetween(me, other.id);
    if (!existing && (await this.repo.countOutgoingPending(me)) >= MAX_PENDING_OUT) {
      throw new BadRequestException('Você tem pedidos demais esperando resposta. Cancele alguns.');
    }
    if (existing) {
      if (existing.status === 'accepted') throw new ConflictException('Vocês já são amigos');
      if (existing.requesterId === me) throw new ConflictException('Pedido já enviado');
      await this.repo.accept(existing.id);
      return { state: 'friends' };
    }
    await this.repo.create(me, other.id);
    return { state: 'outgoing' };
  }

  /** Aceita um pedido que a outra pessoa te mandou. */
  async accept(me: string, username: string) {
    const other = await this.userOrFail(username);
    const row = await this.repo.findBetween(me, other.id);
    if (!row || row.status !== 'pending' || row.addresseeId !== me) {
      throw new NotFoundException('Não há pedido dessa pessoa para você');
    }
    await this.repo.accept(row.id);
    return { state: 'friends' as const };
  }

  /** Recusa um pedido recebido (apaga sem avisar quem pediu). */
  async decline(me: string, username: string) {
    const other = await this.userOrFail(username);
    const row = await this.repo.findBetween(me, other.id);
    if (!row || row.status !== 'pending' || row.addresseeId !== me) {
      throw new NotFoundException('Não há pedido dessa pessoa para você');
    }
    await this.repo.remove(row.id);
    return { state: 'none' as const };
  }

  /** Remove um amigo ou cancela um pedido que você enviou. */
  async remove(me: string, username: string) {
    const other = await this.userOrFail(username);
    const row = await this.repo.findBetween(me, other.id);
    const canRemove = row && (row.status === 'accepted' || row.requesterId === me);
    if (!row || !canRemove) throw new NotFoundException('Vocês não são amigos');
    await this.repo.remove(row.id);
    return { state: 'none' as const };
  }

  /** A pessoa com esse @usuário, só se for amiga de `me` (convite para sala). */
  async friendByUsername(me: string, username: string): Promise<UserRef> {
    const other = await this.userOrFail(username);
    const row = await this.repo.findBetween(me, other.id);
    if (!row || row.status !== 'accepted') {
      throw new ForbiddenException('Só dá para convidar amigos');
    }
    return other;
  }

  /** Qualquer pessoa com esse @usuário (convite para sala não exige amizade). */
  async userByUsername(username: string): Promise<UserRef> {
    return this.userOrFail(username.trim().toLowerCase().replace(/^@/, ''));
  }

  /** Ids da pessoa e dos amigos aceitos (para o ranking entre amigos). */
  async circleOf(me: string): Promise<string[]> {
    return [me, ...(await this.repo.friendIds(me))];
  }
}
