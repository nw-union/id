// ワークフロー: outbox (PublishUserDeleted 退会を知らせるイベントを積む・DeliverEvents 積んだイベントを送る)
import { match } from "@nw-union/nw-utils/lib/match";
import {
  err,
  ok,
  type Result,
  type ResultAsync,
  stepAsync,
  throughAsync,
} from "@nw-union/nw-utils/lib/rslt";
import type { AppError } from "../../shared/error.ts";
import type { ClockPort, RandomPort } from "../../shared/port.ts";
import { mustVo, newUserId, type UserId } from "../../shared/vo.ts";
import type { DeliverEventsEvt, EventUsecase } from "../api.ts";
import type { EventSenderPort, OutboxRepositoryPort } from "../port.ts";
import type { NewOutboxEvent, PendingEvent, Subscriber } from "../type.ts";
import { createEventId, type EventType, newEventType } from "../vo.ts";

/**
 * 1 回の DeliverEvents で送る数の上限の既定値 (cron の 1 回で終わる量にする)
 */
export const DEFAULT_DELIVER_LIMIT = 50;

/**
 * この回数送っても届かなければ諦める. 間隔は 1 分から倍々で最長 6 時間なので, 諦めるまでおよそ 1 日半
 */
export const MAX_ATTEMPTS = 14;

const MINUTE_MS = 60 * 1000;
const MAX_BACKOFF_MS = 6 * 60 * MINUTE_MS;

// ----------------------------------------------------------------------------
// 依存
// ----------------------------------------------------------------------------
type OutboxRepository = OutboxRepositoryPort;
type EventSender = Pick<EventSenderPort, "checkReady" | "send">;

// ----------------------------------------------------------------------------
// Step: イベントを作る
// ----------------------------------------------------------------------------
/**
 * 送り先ごとにイベントを作る
 */
export const buildEvents = (
  eventType: EventType,
  subject: UserId,
  subscribers: readonly Subscriber[],
  now: Date,
  randomBytes: (length: number) => Uint8Array,
): NewOutboxEvent[] =>
  subscribers.map((s) => ({
    type: "NewOutboxEvent",
    jti: createEventId(randomBytes(16)),
    eventType,
    subject,
    audience: s.clientId,
    endpoint: s.endpoint,
    occurredAt: now,
  }));

// ----------------------------------------------------------------------------
// Step: 送れなかったときの扱い
// ----------------------------------------------------------------------------
/**
 * n 回目 (1 始まり) に送れなかった後, 次に送るまでの時間. 1 分から倍々で, 最長 6 時間
 */
export const backoffMs = (attempts: number): number =>
  Math.min(MINUTE_MS * 2 ** Math.max(attempts - 1, 0), MAX_BACKOFF_MS);

export type FailureDecision =
  | { readonly kind: "retry"; readonly attempts: number; readonly next: Date }
  | { readonly kind: "dead"; readonly attempts: number };

/**
 * 送れなかったイベントを, 送り直すか諦めるか決める. attempts はこれまでに送った回数 (今回を含まない)
 */
export const decideAfterFailure = (
  attempts: number,
  now: Date,
): FailureDecision => {
  const tried = attempts + 1;
  return tried >= MAX_ATTEMPTS
    ? { kind: "dead", attempts: tried }
    : {
        kind: "retry",
        attempts: tried,
        next: new Date(now.getTime() + backoffMs(tried)),
      };
};

/**
 * 送る数の上限を決める. 1〜DEFAULT_DELIVER_LIMIT に収める
 */
export const clampLimit = (limit: number | undefined): number =>
  limit === undefined || !Number.isSafeInteger(limit) || limit < 1
    ? DEFAULT_DELIVER_LIMIT
    : Math.min(limit, DEFAULT_DELIVER_LIMIT);

const errorMessage = (e: AppError): string =>
  `${e.type}: ${e.message}`.slice(0, 500);

// ----------------------------------------------------------------------------
// 実装
// ----------------------------------------------------------------------------
type Outcome = "delivered" | "retrying" | "dead";

export const newOutboxWorkflow = (
  r: OutboxRepository,
  sender: EventSender,
  clock: ClockPort,
  random: RandomPort,
): Pick<EventUsecase, "publishUserDeleted" | "deliverEvents"> => {
  // 1 件送る. 送れなかったことは失敗にせず, 回数と次の日時を記録する (DB のエラーだけを返す)
  const deliverOne = async (
    event: PendingEvent,
  ): ResultAsync<Outcome, AppError> => {
    const sent = await sender.send(event);
    return match(sent)
      .ok(() => stepAsync(r.remove(event.id), (): Outcome => "delivered"))
      .err((e) => {
        const decision = decideAfterFailure(event.attempts, clock.now());
        return decision.kind === "dead"
          ? stepAsync(
              r.markDead(
                event.id,
                decision.attempts,
                clock.now(),
                errorMessage(e),
              ),
              (): Outcome => "dead",
            )
          : stepAsync(
              r.reschedule(
                event.id,
                decision.attempts,
                decision.next,
                errorMessage(e),
              ),
              (): Outcome => "retrying",
            );
      })
      .exhaustive();
  };

  return {
    /**
     * 退会を知らせるイベントを積む
     */
    publishUserDeleted: ({ userId }) =>
      stepAsync(
        // Step 1. バリデーション: string -> UserId
        newUserId(userId),
        // Step 2. 送り先を引く
        async (user) =>
          stepAsync(r.listSubscribers(), (subscribers) =>
            buildEvents(
              mustVo(newEventType("user.deleted")),
              user,
              subscribers,
              clock.now(),
              random.bytes,
            ),
          ),
        // Step 3. outbox に積む
        async (events) =>
          events.length === 0
            ? ok({ queued: 0 })
            : stepAsync(r.enqueue(events), () => ({ queued: events.length })),
      ),

    /**
     * 積んだイベントを送る. 送り先が同じでも 1 件ずつ順に送る (数は少ない)
     */
    deliverEvents: ({ limit }) =>
      stepAsync(
        // Step 1. 送る日時が来たものを引く
        r.listDue(clock.now(), clampLimit(limit)),
        // Step 2. 送るものがあれば, 送る準備ができているか確かめる. できていなければ, 回数を進めずに失敗にする
        throughAsync(async (events) =>
          events.length === 0 ? ok(undefined) : sender.checkReady(),
        ),
        // Step 3. 1 件ずつ送る. DB のエラーが出たら, そこで止める
        async (events): ResultAsync<DeliverEventsEvt, AppError> => {
          const counts: DeliverEventsEvt = {
            delivered: 0,
            retrying: 0,
            dead: 0,
          };
          for (const event of events) {
            const outcome: Result<Outcome, AppError> = await deliverOne(event);
            const stop = match(outcome)
              .ok((o) => {
                counts[o] += 1;
                return null;
              })
              .err((e) => e)
              .exhaustive();
            if (stop) return err(stop);
          }
          return ok(counts);
        },
      ),
  };
};
