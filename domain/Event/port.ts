import type { ResultAsync } from "@nw-union/nw-utils/lib/rslt";
import type { AppError } from "../shared/error.ts";
import type { NewOutboxEvent, PendingEvent, Subscriber } from "./type.ts";

/**
 * outbox (送信待ちのイベント) のリポジトリ
 */
export interface OutboxRepositoryPort {
  // イベントを受ける自社のサービスの一覧 (oauthClient のうち, skipConsent で metadata に events_uri があるもの)
  listSubscribers(): ResultAsync<Subscriber[], AppError>;

  // イベントを積む. 最初に送る日時は occurredAt.
  // 同じ種類・対象・送り先で, まだ諦めていないものがあれば置き換える (退会に失敗してやり直したときに, 二重に送らないように)
  enqueue(events: NewOutboxEvent[]): ResultAsync<void, AppError>;

  // 送る日時が now 以前で, 諦めていないイベント (古い順に limit 件まで).
  // user.deleted は, 対象のユーザーがまだいる間 (退会が終わっていないか, 失敗した) は返さない
  listDue(now: Date, limit: number): ResultAsync<PendingEvent[], AppError>;

  // 送れたイベントを消す
  remove(id: number): ResultAsync<void, AppError>;

  // 送れなかったイベントの回数と次に送る日時を更新する
  reschedule(
    id: number,
    attempts: number,
    nextAttemptAt: Date,
    lastError: string,
  ): ResultAsync<void, AppError>;

  // 送るのを諦める (行は残す. 手で調べて送り直す)
  markDead(
    id: number,
    attempts: number,
    now: Date,
    lastError: string,
  ): ResultAsync<void, AppError>;
}

/**
 * イベントを送る (署名つきの SET を作って POST する). 2xx 以外の応答・通信の失敗は ExternalError
 */
export interface EventSenderPort {
  // 送る準備 (署名の鍵と発行者の設定) ができているか. できていなければ ExternalError
  checkReady(): ResultAsync<void, AppError>;

  send(event: PendingEvent): ResultAsync<void, AppError>;
}
