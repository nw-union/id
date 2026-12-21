#!/usr/bin/env bun
// イベント（Security Event Token）の署名の鍵（ES256）を作る。
//
//   bun scripts/generate-event-key.mjs
//
// 出力された 1 行の JSON を、net の secret EVENT_SIGNING_KEY に入れる（例: bunx void secret put EVENT_SIGNING_KEY）。
// 公開鍵は net の /api/events/jwks で配られる。受け取る側（soko など）は、それで署名を確かめる。
// 鍵を作り直すと、受け取る側がキャッシュしている公開鍵では確かめられなくなるので、受け取る側のキャッシュが切れてから入れ替える
import { calculateJwkThumbprint, exportJWK, generateKeyPair } from "jose";

const { privateKey, publicKey } = await generateKeyPair("ES256", {
  extractable: true,
});
const pub = await exportJWK(publicKey);
const kid = await calculateJwkThumbprint(pub);
const jwk = { ...(await exportJWK(privateKey)), kid, alg: "ES256" };
console.log(JSON.stringify(jwk));
