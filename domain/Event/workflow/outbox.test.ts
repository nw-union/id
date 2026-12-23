import { describe, expect, it } from "bun:test";
import {
  errAsync,
  okAsync,
  unwrap,
  unwrapErr,
} from "@nw-union/nw-utils/lib/rslt/testing";
import { newDatabaseError, newExternalError } from "../../shared/error.ts";
import type { ClockPort, RandomPort } from "../../shared/port.ts";
import { mustVo, newUserId } from "../../shared/vo.ts";
import type { EventSenderPort, OutboxRepositoryPort } from "../port.ts";
import type { NewOutboxEvent, PendingEvent, Subscriber } from "../type.ts";
import {
  newEventEndpoint,
  newEventId,
  newEventType,
  newSubscriberId,
} from "../vo.ts";
import {
  backoffMs,
  buildEvents,
  clampLimit,
  DEFAULT_DELIVER_LIMIT,
  decideAfterFailure,
  MAX_ATTEMPTS,
  newOutboxWorkflow,
} from "./outbox.ts";

// ----------------------------------------------------------------------------
// Fake・テストデータ
// ----------------------------------------------------------------------------
const NOW = new Date("2026-12-01T00:00:00Z");
const MINUTE = 60 * 1000;

const clock: ClockPort = { now: () => NOW };
const random: RandomPort = {
  bytes: (length) => new Uint8Array(length).fill(7),
  float: () => 0,
};

const SOKO: Subscriber = {
  type: "Subscriber",
  clientId: mustVo(newSubscriberId("soko")),
  endpoint: mustVo(newEventEndpoint("https://soko.example/api/id/events")),
};

const pending = (id: number, attempts = 0): PendingEvent => ({
  type: "PendingEvent",
  id,
  jti: mustVo(newEventId(`jti-${"x".repeat(16)}-${id}`)),
  eventType: mustVo(newEventType("user.deleted")),
  subject: mustVo(newUserId("user1")),
  audience: SOKO.clientId,
  endpoint: SOKO.endpoint,
  attempts,
  occurredAt: NOW,
});

const newFakes = (
  init: {
    subscribers?: Subscriber[];
    due?: PendingEvent[];
    failSend?: (id: number) => boolean;
    failRemove?: boolean;
    notReady?: boolean;
  } = {},
) => {
  const enqueued: NewOutboxEvent[] = [];
  const removed: number[] = [];
  const rescheduled: { id: number; attempts: number; next: Date }[] = [];
  const dead: { id: number; attempts: number }[] = [];
  const sent: number[] = [];
  const repo: OutboxRepositoryPort = {
    listSubscribers: () => okAsync(init.subscribers ?? [SOKO]),
    enqueue: (events) => {
      enqueued.push(...events);
      return okAsync(undefined);
    },
    listDue: (_now, limit) => okAsync((init.due ?? []).slice(0, limit)),
    remove: (id) => {
      if (init.failRemove) return errAsync(newDatabaseError("remove"));
      removed.push(id);
      return okAsync(undefined);
    },
    reschedule: (id, attempts, next) => {
      rescheduled.push({ id, attempts, next });
      return okAsync(undefined);
    },
    markDead: (id, attempts) => {
      dead.push({ id, attempts });
      return okAsync(undefined);
    },
  };
  const sender: EventSenderPort = {
    checkReady: () =>
      init.notReady
        ? errAsync(newExternalError("not ready"))
        : okAsync(undefined),
    send: (event) => {
      sent.push(event.id);
      return init.failSend?.(event.id)
        ? errAsync(newExternalError("503"))
        : okAsync(undefined);
    },
  };
  return {
    wf: newOutboxWorkflow(repo, sender, clock, random),
    enqueued,
    removed,
    rescheduled,
    dead,
    sent,
  };
};

// ----------------------------------------------------------------------------
// Step
// ----------------------------------------------------------------------------
describe("buildEvents", () => {
  it("送り先ごとに 1 件作る", () => {
    // Act:
    const actual = buildEvents(
      mustVo(newEventType("user.deleted")),
      mustVo(newUserId("user1")),
      [SOKO, { ...SOKO, clientId: mustVo(newSubscriberId("other")) }],
      NOW,
      random.bytes,
    );

    // Assert:
    expect(actual.map((e): string => e.audience)).toEqual(["soko", "other"]);
    expect(actual[0]?.subject).toBe(mustVo(newUserId("user1")));
    expect(actual[0]?.occurredAt).toEqual(NOW);
    expect(actual[0]?.jti.length).toBeGreaterThanOrEqual(16);
  });
});

describe("backoffMs", () => {
  it.each([
    [1, 1 * MINUTE],
    [2, 2 * MINUTE],
    [3, 4 * MINUTE],
    [9, 256 * MINUTE],
    [10, 360 * MINUTE],
    [13, 360 * MINUTE],
  ])("%p 回目の後は %p ms", (attempts, expected) => {
    expect(backoffMs(attempts)).toBe(expected);
  });
});

describe("decideAfterFailure", () => {
  it("上限に達していなければ, 回数を 1 増やして送り直す", () => {
    expect(decideAfterFailure(0, NOW)).toEqual({
      kind: "retry",
      attempts: 1,
      next: new Date(NOW.getTime() + MINUTE),
    });
  });

  it("上限に達したら諦める", () => {
    expect(decideAfterFailure(MAX_ATTEMPTS - 1, NOW)).toEqual({
      kind: "dead",
      attempts: MAX_ATTEMPTS,
    });
  });
});

describe("clampLimit", () => {
  it.each([
    [undefined, DEFAULT_DELIVER_LIMIT],
    [0, DEFAULT_DELIVER_LIMIT],
    [1.5, DEFAULT_DELIVER_LIMIT],
    [10, 10],
    [1000, DEFAULT_DELIVER_LIMIT],
  ])("%p → %p", (input, expected) => {
    expect(clampLimit(input)).toBe(expected);
  });
});

// ----------------------------------------------------------------------------
// publishUserDeleted
// ----------------------------------------------------------------------------
describe("publishUserDeleted", () => {
  it("送り先ごとにイベントを積む", async () => {
    // Arrange:
    const { wf, enqueued } = newFakes();

    // Act:
    const actual = await wf.publishUserDeleted({ userId: "user1" });

    // Assert:
    expect(unwrap(actual)).toEqual({ queued: 1 });
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0]?.eventType).toBe(mustVo(newEventType("user.deleted")));
    expect(enqueued[0]?.audience).toBe(SOKO.clientId);
  });

  it("送り先がなければ何も積まない", async () => {
    // Arrange:
    const { wf, enqueued } = newFakes({ subscribers: [] });

    // Act:
    const actual = await wf.publishUserDeleted({ userId: "user1" });

    // Assert:
    expect(unwrap(actual)).toEqual({ queued: 0 });
    expect(enqueued).toEqual([]);
  });

  it("ユーザー ID が空なら ValidationError", async () => {
    const actual = await newFakes().wf.publishUserDeleted({ userId: "" });
    expect(unwrapErr(actual).type).toBe("ValidationError");
  });
});

// ----------------------------------------------------------------------------
// deliverEvents
// ----------------------------------------------------------------------------
describe("deliverEvents", () => {
  it("送れたものは消し, 送れなかったものは次の日時を延ばす", async () => {
    // Arrange:
    const { wf, removed, rescheduled, dead } = newFakes({
      due: [pending(1), pending(2, 3), pending(3, MAX_ATTEMPTS - 1)],
      failSend: (id) => id !== 1,
    });

    // Act:
    const actual = await wf.deliverEvents({});

    // Assert:
    expect(unwrap(actual)).toEqual({ delivered: 1, retrying: 1, dead: 1 });
    expect(removed).toEqual([1]);
    expect(rescheduled).toEqual([
      { id: 2, attempts: 4, next: new Date(NOW.getTime() + 8 * MINUTE) },
    ]);
    expect(dead).toEqual([{ id: 3, attempts: MAX_ATTEMPTS }]);
  });

  it("上限の数までしか送らない", async () => {
    // Arrange:
    const { wf, sent } = newFakes({ due: [pending(1), pending(2)] });

    // Act:
    await wf.deliverEvents({ limit: 1 });

    // Assert:
    expect(sent).toEqual([1]);
  });

  it("送る設定がなければ, 送らず, 回数も進めずに ExternalError", async () => {
    // Arrange: あと 1 回の失敗で諦めるもの
    const { wf, sent, rescheduled, dead } = newFakes({
      due: [pending(1, MAX_ATTEMPTS - 1)],
      notReady: true,
    });

    // Act:
    const actual = await wf.deliverEvents({});

    // Assert:
    expect(unwrapErr(actual).type).toBe("ExternalError");
    expect(sent).toEqual([]);
    expect(rescheduled).toEqual([]);
    expect(dead).toEqual([]);
  });

  it("送るものがなければ, 送る設定がなくても成功", async () => {
    const actual = await newFakes({ notReady: true }).wf.deliverEvents({});
    expect(unwrap(actual)).toEqual({ delivered: 0, retrying: 0, dead: 0 });
  });

  it("DB のエラーが出たら, そこで止めて返す", async () => {
    // Arrange:
    const { wf, sent } = newFakes({
      due: [pending(1), pending(2)],
      failRemove: true,
    });

    // Act:
    const actual = await wf.deliverEvents({});

    // Assert:
    expect(unwrapErr(actual).type).toBe("DatabaseError");
    expect(sent).toEqual([1]);
  });
});
