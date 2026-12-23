// イベント集約の入口の I/F（ユースケース）: EventUsecase と、Cmd / Evt。
// id で起きたこと（退会など）を、id でログインする自社のサービス（soko など）に知らせる。
// 送り先ごとに outbox（event_outbox テーブル）に積み、cron（crons/deliver-events.ts）が署名つきの Security Event Token（RFC 8417）を POST する。
// 設計は docs/design/split-from-soko.md の 5 章。出口の I/F（副作用）は port.ts に置く
import type { ResultAsync } from "@nw-union/nw-utils/lib/rslt";
import type { AppError } from "../shared/error.ts";

// ----------------------------------------------------------------------------
// Commands (workflow/outbox.ts)
// ----------------------------------------------------------------------------
/**
 * PublishUserDeleted 退会を知らせるイベントを積む
 *
 * イベントを受ける自社のサービス (events_uri を登録したクライアント) ごとに 1 件, outbox に積む.
 * 送るのは DeliverEvents. 送り先がなければ何もしない.
 * ユーザーを消す前に呼ぶ (消した後だと, 積めなかったときにイベントが失われる). ユーザーがいる間は送られないので, 退会に失敗しても届かない
 */
type PublishUserDeleted = (
  cmd: PublishUserDeletedCmd,
) => ResultAsync<PublishEventEvt, AppError>;

export type PublishUserDeletedCmd = { userId: string };
export type PublishEventEvt = {
  // 積んだイベントの数 (送り先の数)
  queued: number;
};

/**
 * DeliverEvents 積んだイベントを送る
 *
 * 送る日時が来たイベントを, 古いものから limit 件まで送る. 送れたものは outbox から消す.
 * 送れなかったものは, 回数に応じて次に送る日時を延ばす (指数的に. 最長 6 時間). MAX_ATTEMPTS 回送っても届かなければ諦める (行は残す).
 * 送れなかったことは失敗にしない.
 *
 * 失敗にするのは DB のエラーと, id の設定 (署名の鍵・発行者) が足りないとき (ExternalError).
 * 設定が足りないのは送り先のせいではないので, 送った回数に数えない (設定すれば, 残っているイベントが送られる)
 */
type DeliverEvents = (
  cmd: DeliverEventsCmd,
) => ResultAsync<DeliverEventsEvt, AppError>;

export type DeliverEventsCmd = { limit?: number };
export type DeliverEventsEvt = {
  delivered: number;
  // 送れず, 後で送り直すもの
  retrying: number;
  // 送れず, 諦めたもの
  dead: number;
};

// ----------------------------------------------------------------------------
// イベント集約 ユースケース
// ----------------------------------------------------------------------------
export interface EventUsecase {
  // Commands
  publishUserDeleted: PublishUserDeleted;
  deliverEvents: DeliverEvents;
}
