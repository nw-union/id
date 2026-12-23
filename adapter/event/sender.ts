// イベントの送信: Security Event Token（RFC 8417）を作り、Push 型の配信（RFC 8935）で送り先に POST する。
// 署名の鍵は環境変数 EVENT_SIGNING_KEY（ES256 の秘密鍵の JWK。scripts/generate-event-key.mjs で作る）。
// better-auth の jwt プラグインの鍵は、リクエストのない cron からは使えないので、イベント専用の鍵にする。
// 公開鍵は /api/events/jwks（routes/api/events/jwks.ts）で配る
import { rslt } from "@nw-union/nw-utils/lib/rslt";
import {
  calculateJwkThumbprint,
  importJWK,
  type JWK,
  type JWTPayload,
  SignJWT,
} from "jose";
import type { EventSenderPort } from "../../domain/Event/port.ts";
import type { PendingEvent } from "../../domain/Event/type.ts";
import { newExternalError } from "../../domain/shared/error.ts";

/** SET の events のキー（イベントの種類を表す URI）の前に付けるもの */
export const eventTypeUri = (issuer: string, eventType: string) =>
  `${issuer}/events/${eventType}`;

/** 送るのに待つ時間の上限 */
const TIMEOUT_MS = 10 * 1000;

export type EventSigningKey = {
  privateJwk: JWK;
  publicJwk: JWK;
  kid: string;
};

/**
 * 環境変数の JWK（JSON の文字列）を読む. ES256（P-256）の秘密鍵として使えなければ null
 */
export const parseEventSigningKey = async (
  raw: string | undefined,
): Promise<EventSigningKey | null> => {
  if (!raw) return null;
  try {
    const jwk = JSON.parse(raw) as JWK;
    if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d) return null;
    const { d: _d, ...pub } = jwk;
    // 形は合っていても使えない鍵（値の写し間違いなど）は、送るときではなくここで落とす
    await importJWK(jwk, "ES256");
    const kid = jwk.kid ?? (await calculateJwkThumbprint(pub));
    return {
      privateJwk: { ...jwk, kid, alg: "ES256" },
      publicJwk: { ...pub, kid, alg: "ES256", use: "sig" },
      kid,
    };
  } catch {
    return null;
  }
};

/**
 * SET の中身
 */
export const buildSetPayload = (
  issuer: string,
  event: PendingEvent,
): JWTPayload => ({
  iss: issuer,
  aud: event.audience,
  sub: event.subject,
  jti: event.jti,
  iat: Math.floor(event.occurredAt.getTime() / 1000),
  events: {
    [eventTypeUri(issuer, event.eventType)]: {
      subject: { format: "opaque", id: event.subject },
    },
  },
});

/**
 * 送信の adapter を作る. 鍵か発行者（id の origin）がなければ, checkReady も send も ExternalError
 */
export const newEventSender = (
  issuer: string | undefined,
  getKey: () => Promise<EventSigningKey | null>,
  fetcher: typeof fetch = fetch,
): EventSenderPort => {
  const readConfig = async () => {
    const key = await getKey();
    if (!issuer || !key)
      throw new Error(
        "イベントの署名の鍵（EVENT_SIGNING_KEY）か発行者（ID_ORIGIN）が未設定か、正しくありません",
      );
    return { issuer, key };
  };
  return {
    checkReady: () =>
      rslt.tryAsync(
        async () => {
          await readConfig();
        },
        (e) =>
          newExternalError(
            "イベントを送る設定がないので、送らずに残しています",
            e,
          ),
      ),

    send: (event) =>
      rslt.tryAsync(
        async () => {
          const { issuer, key } = await readConfig();
          const token = await new SignJWT(buildSetPayload(issuer, event))
            .setProtectedHeader({
              alg: "ES256",
              kid: key.kid,
              typ: "secevent+jwt",
            })
            .sign(await importJWK(key.privateJwk, "ES256"));
          const res = await fetcher(event.endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/secevent+jwt",
              Accept: "application/json",
            },
            body: token,
            redirect: "manual",
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
          if (res.status < 200 || res.status >= 300)
            throw new Error(`HTTP ${res.status}`);
        },
        (e) =>
          newExternalError(`イベントを送れませんでした: ${event.endpoint}`, e),
      ),
  };
};
