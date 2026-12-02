// Gera o par de chaves VAPID das notificações push (spec 092). Uso: node apps/api/scripts/gen-vapid.mjs
// A chave pública vai no ambiente da API (e o site a recebe pelo /meta); a privada fica SÓ no ambiente do servidor.
// Nunca cole a privada em arquivo versionado, commit, log ou chat.
import { createECDH, randomBytes } from 'node:crypto';

const ecdh = createECDH('prime256v1');
ecdh.generateKeys();
const b64u = (b) => Buffer.from(b).toString('base64url');
console.log('VAPID_PUBLIC_KEY=' + b64u(ecdh.getPublicKey()));
console.log('VAPID_PRIVATE_KEY=' + b64u(ecdh.getPrivateKey()));
console.log('VAPID_SUBJECT=mailto:seu-email@exemplo.com');
console.log('CRON_SECRET=' + b64u(randomBytes(32)));
