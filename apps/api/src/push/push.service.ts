import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/client';
import { DB } from '../db/db.module';
import { pushSubscriptions, userPrefs, userVisits } from '../db/schema';
import { sendPush, type PushKeys, type PushResult } from './webpush';

/** O que a pessoa liga e desliga no perfil (`user_prefs.data.push`); sem nada gravado, tudo ligado. */
export interface PushPrefs {
  invites?: boolean;
  streak?: boolean;
  /** Dia (São Paulo) do último lembrete de sequência e do último aviso de sequência perdida: no máximo 1 de cada por dia. */
  lastStreakDay?: string;
  lastLostDay?: string;
}

export type PushKind = 'invites' | 'streak';

export interface PushMessage {
  title: string;
  body: string;
  /** Para onde o toque leva (caminho dentro do app). */
  url: string;
  tag?: string;
}

/** Janela (hora de São Paulo) em que o lembrete de sequência sai e em que sai o aviso de que perdeu. */
export const STREAK_REMIND_HOUR = 19;
export const STREAK_LOST_HOUR = 9;

const DAY_MS = 86_400_000;
const dayNum = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);

/** Data e hora em São Paulo (o dia do NoCap vira à meia-noite de lá, como o das sequências). */
export function saoPauloNow(now: Date): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}

/**
 * Situação da sequência de dias seguidos de uma pessoa para o aviso: `remind` = a sequência (>= 2) acaba hoje se ela não
 * entrar; `lost` = faz exatamente um dia que ela perdeu uma sequência (>= 2). `length` é o tamanho dessa sequência.
 */
export function streakSituation(days: string[], today: string): { kind: 'remind' | 'lost' | 'none'; length: number } {
  const set = [...new Set(days.map(dayNum))].sort((a, b) => a - b);
  const last = set[set.length - 1];
  if (last === undefined) return { kind: 'none', length: 0 };
  let run = 1;
  for (let i = set.length - 1; i > 0 && set[i]! - set[i - 1]! === 1; i--) run++;
  const gap = dayNum(today) - last;
  if (gap === 1 && run >= 2) return { kind: 'remind', length: run };
  if (gap === 2 && run >= 2) return { kind: 'lost', length: run };
  return { kind: 'none', length: 0 };
}

/** Chaves VAPID do ambiente; sem elas o push fica desligado (o resto do app segue igual). */
export function pushKeysFromEnv(env: NodeJS.ProcessEnv = process.env): PushKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: env.VAPID_SUBJECT ?? 'mailto:contato@nocap.app' };
}

/** No máximo um push de convite por pessoa neste intervalo (evita rajada se alguém convida várias vezes). */
const INVITE_PUSH_GAP_MS = 20_000;

@Injectable()
export class PushService {
  private readonly lastInvitePush = new Map<string, number>();
  /** Envio trocável nos testes. */
  send: (target: { endpoint: string; p256dh: string; auth: string }, msg: PushMessage, keys: PushKeys) => Promise<PushResult> = sendPush;
  now: () => Date = () => new Date();

  constructor(@Inject(DB) private readonly db: Db | null) {}

  get keys(): PushKeys | null {
    return pushKeysFromEnv();
  }

  /** A chave pública que o aparelho precisa para assinar; `null` com o push desligado. */
  get publicKey(): string | null {
    return this.keys?.publicKey ?? null;
  }

  async subscribe(userId: string, sub: { endpoint: string; p256dh: string; auth: string }, ua: string | null): Promise<void> {
    if (!this.db) return;
    await this.db
      .insert(pushSubscriptions)
      .values({ userId, endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth, ua })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, p256dh: sub.p256dh, auth: sub.auth, ua } });
  }

  async unsubscribe(userId: string, endpoint: string): Promise<void> {
    if (!this.db) return;
    const rows = await this.db.select({ id: pushSubscriptions.id, userId: pushSubscriptions.userId }).from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
    // só a dona da assinatura apaga
    for (const r of rows) if (r.userId === userId) await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, r.id));
  }

  /** Quantos aparelhos desta conta estão assinados, e se `endpoint` (este aparelho) é um deles. */
  async state(userId: string, endpoint?: string): Promise<{ devices: number; thisDevice: boolean }> {
    if (!this.db) return { devices: 0, thisDevice: false };
    const rows = await this.db.select({ endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    return { devices: rows.length, thisDevice: !!endpoint && rows.some((r) => r.endpoint === endpoint) };
  }

  async prefs(userId: string): Promise<PushPrefs> {
    if (!this.db) return {};
    const [row] = await this.db.select({ data: userPrefs.data }).from(userPrefs).where(eq(userPrefs.userId, userId));
    return ((row?.data as { push?: PushPrefs } | undefined)?.push ?? {}) as PushPrefs;
  }

  async savePrefs(userId: string, patch: Partial<Pick<PushPrefs, 'invites' | 'streak'>>): Promise<PushPrefs> {
    if (!this.db) return {};
    const [row] = await this.db.select({ data: userPrefs.data }).from(userPrefs).where(eq(userPrefs.userId, userId));
    const old = (row?.data ?? {}) as Record<string, unknown> & { push?: PushPrefs };
    const push: PushPrefs = { ...(old.push ?? {}), ...patch };
    const data = { ...old, push };
    await this.db.insert(userPrefs).values({ userId, data }).onConflictDoUpdate({ target: userPrefs.userId, set: { data, updatedAt: new Date() } });
    return push;
  }

  private async deliver(userId: string, msg: PushMessage): Promise<number> {
    const keys = this.keys;
    if (!this.db || !keys) return 0;
    const subs = await this.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    let ok = 0;
    for (const s of subs) {
      const r = await this.send({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, msg, keys);
      if (r.ok) {
        ok++;
        await this.db.update(pushSubscriptions).set({ lastOkAt: this.now() }).where(eq(pushSubscriptions.id, s.id));
      } else if (r.gone) await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
    }
    return ok;
  }

  /** Convite de sala para quem está fora do app. `fromFriend`: quem não é amigo vira "alguém", sem nome. */
  async notifyInvite(toUserId: string, info: { fromUsername: string; fromFriend: boolean; gameLabel: string | null; code: string }): Promise<boolean> {
    if (!this.keys || !this.db) return false;
    const prefs = await this.prefs(toUserId);
    if (prefs.invites === false) return false;
    const t = this.now().getTime();
    if (t - (this.lastInvitePush.get(toUserId) ?? 0) < INVITE_PUSH_GAP_MS) return false;
    this.lastInvitePush.set(toUserId, t);
    const who = info.fromFriend ? `@${info.fromUsername}` : 'Alguém';
    const what = info.gameLabel ? ` para uma sala de ${info.gameLabel}` : ' para uma sala';
    return (await this.deliver(toUserId, { title: 'Convite para jogar', body: `${who} te chamou${what}.`, url: `/sala/${info.code}`, tag: `invite-${info.code}` })) > 0;
  }

  /**
   * Roda 1 vez por hora (agendador de fora): lembra quem está prestes a perder a sequência (à noite) e avisa quem acabou de
   * perder (de manhã). No máximo 1 de cada por pessoa por dia.
   */
  async runStreak(): Promise<{ reminded: number; lost: number }> {
    const out = { reminded: 0, lost: 0 };
    if (!this.keys || !this.db) return out;
    const { day, hour } = saoPauloNow(this.now());
    const wantRemind = hour === STREAK_REMIND_HOUR;
    const wantLost = hour === STREAK_LOST_HOUR;
    if (!wantRemind && !wantLost) return out;
    const subs = await this.db.select({ userId: pushSubscriptions.userId }).from(pushSubscriptions);
    const users = [...new Set(subs.map((s) => s.userId))];
    if (users.length === 0) return out;
    const visits = await this.db.select({ userId: userVisits.userId, day: userVisits.day }).from(userVisits).where(inArray(userVisits.userId, users));
    const byUser = new Map<string, string[]>();
    for (const v of visits) byUser.set(v.userId, [...(byUser.get(v.userId) ?? []), v.day]);
    for (const userId of users) {
      const prefs = await this.prefs(userId);
      if (prefs.streak === false) continue;
      const st = streakSituation(byUser.get(userId) ?? [], day);
      if (wantRemind && st.kind === 'remind' && prefs.lastStreakDay !== day) {
        const sent = await this.deliver(userId, { title: 'Sua sequência acaba hoje', body: `Você está com ${st.length} dias seguidos no NoCap. Entre hoje para não perder.`, url: '/', tag: 'streak' });
        if (sent > 0) {
          await this.markPrefs(userId, { lastStreakDay: day });
          out.reminded++;
        }
      } else if (wantLost && st.kind === 'lost' && prefs.lastLostDay !== day) {
        const sent = await this.deliver(userId, { title: 'Sua sequência acabou', body: `Você perdeu a sequência de ${st.length} dias. Que tal começar outra hoje?`, url: '/', tag: 'streak-lost' });
        if (sent > 0) {
          await this.markPrefs(userId, { lastLostDay: day });
          out.lost++;
        }
      }
    }
    return out;
  }

  private async markPrefs(userId: string, patch: Pick<PushPrefs, 'lastStreakDay' | 'lastLostDay'>) {
    if (!this.db) return;
    const [row] = await this.db.select({ data: userPrefs.data }).from(userPrefs).where(eq(userPrefs.userId, userId));
    const old = (row?.data ?? {}) as Record<string, unknown> & { push?: PushPrefs };
    const data = { ...old, push: { ...(old.push ?? {}), ...patch } };
    await this.db.insert(userPrefs).values({ userId, data }).onConflictDoUpdate({ target: userPrefs.userId, set: { data, updatedAt: new Date() } });
  }
}
