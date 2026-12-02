import { createECDH, createCipheriv, createPrivateKey, hkdfSync, randomBytes, sign, type KeyObject } from 'node:crypto';

/**
 * Web Push sem dependência (spec 092, item 9): criptografia de mensagem `aes128gcm` (RFC 8291) e identificação do servidor
 * por VAPID (RFC 8292), só com o `node:crypto`. Quem recebe é o serviço de push do navegador (Google, Apple, Mozilla), por
 * HTTPS; o conteúdo só o aparelho consegue ler.
 */

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url');
const fromB64u = (s: string) => Buffer.from(s, 'base64url');

export interface PushKeys {
  /** Chave pública do servidor (65 bytes, base64url): vai também no site (`VITE_VAPID_PUBLIC_KEY`). */
  publicKey: string;
  /** Chave privada (32 bytes, base64url): só no ambiente do servidor. */
  privateKey: string;
  /** Contato (`mailto:` ou https) que o serviço de push pode usar. */
  subject: string;
}

export interface PushTarget {
  endpoint: string;
  /** Chave pública do aparelho (`p256dh`, base64url, 65 bytes). */
  p256dh: string;
  /** Segredo de autenticação do aparelho (base64url, 16 bytes). */
  auth: string;
}

/** Um par de chaves VAPID novo (script de geração). */
export function generateVapidKeys(): { publicKey: string; privateKey: string } {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

function privateKeyObject(keys: PushKeys): KeyObject {
  const pub = fromB64u(keys.publicKey);
  return createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: keys.privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
    format: 'jwk',
  });
}

/** O cabeçalho `Authorization` VAPID para um endpoint (vale 12 h). */
export function vapidAuthorization(endpoint: string, keys: PushKeys, nowMs = Date.now()): string {
  const aud = new URL(endpoint).origin;
  const header = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(Buffer.from(JSON.stringify({ aud, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: keys.subject })));
  const data = `${header}.${claims}`;
  const sig = sign('sha256', Buffer.from(data), { key: privateKeyObject(keys), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${data}.${b64u(sig)}, k=${keys.publicKey}`;
}

/** Criptografa `payload` para o aparelho (RFC 8291). `ephemeral` e `salt` só os testes trocam. */
export function encryptPayload(
  payload: Buffer,
  target: Pick<PushTarget, 'p256dh' | 'auth'>,
  opts: { ephemeral?: { privateKey: Buffer; publicKey: Buffer }; salt?: Buffer } = {},
): Buffer {
  const uaPublic = fromB64u(target.p256dh);
  const authSecret = fromB64u(target.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) throw new Error('chave p256dh inválida');
  if (authSecret.length !== 16) throw new Error('segredo auth inválido');
  const ecdh = createECDH('prime256v1');
  if (opts.ephemeral) ecdh.setPrivateKey(opts.ephemeral.privateKey);
  else ecdh.generateKeys();
  const asPublic = opts.ephemeral?.publicKey ?? ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const salt = opts.salt ?? randomBytes(16);
  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" 0x00 ua_public as_public)
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  if (payload.length > 3993) throw new Error('mensagem grande demais para um único registro');
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([0x02])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

export interface PushResult {
  ok: boolean;
  /** 404 e 410: a assinatura não existe mais (apagar). */
  gone: boolean;
  status: number;
}

/** Manda uma notificação. Nunca lança: o resultado diz se deu certo e se a assinatura morreu. */
export async function sendPush(
  target: PushTarget,
  message: { title: string; body: string; url: string; tag?: string },
  keys: PushKeys,
  fetchFn: typeof fetch = fetch,
): Promise<PushResult> {
  try {
    const body = encryptPayload(Buffer.from(JSON.stringify(message)), target);
    const res = await fetchFn(target.endpoint, {
      method: 'POST',
      headers: {
        authorization: vapidAuthorization(target.endpoint, keys),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: '3600',
        urgency: 'normal',
      },
      body,
    });
    return { ok: res.status >= 200 && res.status < 300, gone: res.status === 404 || res.status === 410, status: res.status };
  } catch {
    return { ok: false, gone: false, status: 0 };
  }
}
