import type { UserId } from "../shared/vo.ts";
import type { EventEndpoint, EventId, EventType, SubscriberId } from "./vo.ts";

/**
 * イベントを受ける自社のサービス (net でログインするクライアントのうち, events_uri を登録したもの)
 */
export interface Subscriber {
  readonly type: "Subscriber";
  // OAuth のクライアント ID (SET の aud)
  readonly clientId: SubscriberId;
  // イベントを POST する URL
  readonly endpoint: EventEndpoint;
}

/**
 * 積むイベント (まだ保存していない)
 */
export interface NewOutboxEvent {
  readonly type: "NewOutboxEvent";
  readonly jti: EventId;
  readonly eventType: EventType;
  readonly subject: UserId;
  readonly audience: SubscriberId;
  readonly endpoint: EventEndpoint;
  // 起きた日時 (SET の iat). 最初に送る日時もこれにする
  readonly occurredAt: Date;
}

/**
 * 送る日時が来たイベント
 */
export interface PendingEvent {
  readonly type: "PendingEvent";
  readonly id: number;
  readonly jti: EventId;
  readonly eventType: EventType;
  readonly subject: UserId;
  readonly audience: SubscriberId;
  readonly endpoint: EventEndpoint;
  // これまでに送った回数
  readonly attempts: number;
  readonly occurredAt: Date;
}
