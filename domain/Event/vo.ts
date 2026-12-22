import { bytesToBase64url } from "@nw-union/nw-utils/lib/url";
import { type InferVo, newVo, v } from "@nw-union/nw-utils/lib/vo";
import { mustVo } from "../shared/vo.ts";

/**
 * EventType イベントの種類. いまは退会だけ
 *
 * SET (RFC 8417) の events のキーには, この前に EVENT_TYPE_PREFIX を付けた URI を使う
 */
export const EVENT_TYPES = ["user.deleted"] as const;
export const newEventType = newVo(
  "EventType",
  v.chain(
    v.string,
    v.check((s: string) => (EVENT_TYPES as readonly string[]).includes(s)),
  ),
);
export type EventType = InferVo<typeof newEventType>;

/**
 * EventId イベントの ID (SET の jti). 受け取る側は, これで重複を捨てる
 */
export const newEventId = newVo(
  "EventId",
  v.chain(v.string, v.minLength(16), v.maxLength(64)),
);
export type EventId = InferVo<typeof newEventId>;

/**
 * イベントの ID を作る (128 bit の乱数の base64url)
 */
export const createEventId = (bytes: Uint8Array): EventId =>
  mustVo(newEventId(bytesToBase64url(bytes)));

/**
 * SubscriberId イベントを受けるクライアントの ID (OAuth の client_id)
 */
export const newSubscriberId = newVo(
  "SubscriberId",
  v.chain(v.string, v.minLength(1), v.maxLength(255)),
);
export type SubscriberId = InferVo<typeof newSubscriberId>;

/**
 * EventEndpoint イベントを POST する URL. https だけ (開発用に localhost の http も許す)
 */
export const isEventEndpoint = (s: string): boolean => {
  try {
    const url = new URL(s);
    if (url.username || url.password || url.hash) return false;
    if (url.protocol === "https:") return true;
    return (
      url.protocol === "http:" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
};
export const newEventEndpoint = newVo(
  "EventEndpoint",
  v.chain(v.string, v.maxLength(2048), v.check(isEventEndpoint)),
);
export type EventEndpoint = InferVo<typeof newEventEndpoint>;
