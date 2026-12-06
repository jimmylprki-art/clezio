/* global crypto, process */
// Gera a chave do push (VAPID) e imprime em JSON para ir direto ao secret:
//   node scripts/vapid-key.mjs | npx wrangler secret put VAPID_PRIVATE_JWK
// Rode uma vez só: trocar a chave desliga os alarmes de quem já ativou.
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
process.stdout.write(JSON.stringify({ kty, crv, x, y, d }));
