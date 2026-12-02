import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { encryptPayload, generateVapidKeys, sendPush, vapidAuthorization } from './webpush';

const b = (s: string) => Buffer.from(s, 'base64url');

describe('Web Push sem dependência', () => {
  it('criptografa exatamente como o exemplo do RFC 8291 (apêndice A)', () => {
    const body = encryptPayload(
      Buffer.from('When I grow up, I want to be a watermelon'),
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      {
        ephemeral: {
          privateKey: b('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
          publicKey: b('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'),
        },
        salt: b('DGv6ra1nlYgDCS1FRnbzlw'),
      },
    );
    expect(body.toString('base64url')).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('o aparelho consegue decifrar o que o servidor cifrou (ida e volta)', () => {
    const ua = createECDH('prime256v1');
    ua.generateKeys();
    const auth = Buffer.from('0123456789abcdef');
    const msg = Buffer.from(JSON.stringify({ title: 'Oi', body: 'Convite', url: '/sala/ABCD' }));
    const out = encryptPayload(msg, { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') });
    const salt = out.subarray(0, 16);
    expect(out.readUInt32BE(16)).toBe(4096);
    const idlen = out[20]!;
    const asPublic = out.subarray(21, 21 + idlen);
    const enc = out.subarray(21 + idlen);
    const shared = ua.computeSecret(asPublic);
    // o lado do aparelho (RFC 8291 §3.4)
    const ikm = Buffer.from(hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic]), 32));
    const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const d = createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(enc.subarray(enc.length - 16));
    const plain = Buffer.concat([d.update(enc.subarray(0, enc.length - 16)), d.final()]);
    expect(plain[plain.length - 1]).toBe(0x02);
    expect(plain.subarray(0, plain.length - 1).toString()).toBe(msg.toString());
  });

  it('rejeita chave ou segredo do aparelho inválidos', () => {
    expect(() => encryptPayload(Buffer.from('x'), { p256dh: 'AAAA', auth: 'BTBZMqHH6r4Tts7J_aSIgg' })).toThrow();
  });

  it('assina o VAPID com a chave privada e a pública confere', () => {
    const k = generateVapidKeys();
    const keys = { ...k, subject: 'mailto:teste@example.com' };
    const h = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, 1_000_000);
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)!;
    expect(m[4]).toBe(k.publicKey);
    expect(JSON.parse(Buffer.from(m[2]!, 'base64url').toString())).toEqual({ aud: 'https://fcm.googleapis.com', exp: 1000 + 12 * 3600, sub: 'mailto:teste@example.com' });
    const pub = b(k.publicKey);
    const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33, 65).toString('base64url') }, format: 'jwk' });
    expect(verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: 'ieee-p1363' }, b(m[3]!))).toBe(true);
  });

  it('sendPush: 201 é ok; 410 e 404 marcam a assinatura como morta; erro de rede não lança', async () => {
    const ua = createECDH('prime256v1');
    ua.generateKeys();
    const target = { endpoint: 'https://push.example/x', p256dh: ua.getPublicKey().toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') };
    const keys = { ...generateVapidKeys(), subject: 'mailto:a@b.c' };
    const msg = { title: 't', body: 'b', url: '/' };
    const res = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;
    expect(await sendPush(target, msg, keys, res(201))).toEqual({ ok: true, gone: false, status: 201 });
    expect(await sendPush(target, msg, keys, res(410))).toEqual({ ok: false, gone: true, status: 410 });
    expect((await sendPush(target, msg, keys, res(404))).gone).toBe(true);
    expect((await sendPush(target, msg, keys, res(500))).gone).toBe(false);
    const boom = (async () => { throw new Error('rede'); }) as unknown as typeof fetch;
    expect(await sendPush(target, msg, keys, boom)).toEqual({ ok: false, gone: false, status: 0 });
  });
});
