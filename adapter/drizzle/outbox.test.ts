import { Database as Sqlite } from "bun:sqlite";
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { unwrap } from "@nw-union/nw-utils/lib/rslt/testing";
import { drizzle } from "drizzle-orm/bun-sqlite";
import type { NewOutboxEvent } from "../../domain/Event/type.ts";
import {
  createEventId,
  newEventEndpoint,
  newEventType,
  newSubscriberId,
} from "../../domain/Event/vo.ts";
import { mustVo, newUserId } from "../../domain/shared/vo.ts";
import { newOutboxRepository, parseEventsUri, toSubscriber } from "./outbox.ts";
import type { Database } from "./util.ts";

// 送ってよいかの確認は SQL の中で行うので、本物の SQLite とマイグレーションで確かめる
describe("enqueue・listDue", () => {
  const MIGRATIONS = new URL("../../db/migrations/", import.meta.url);
  const NOW = new Date("2026-12-23T00:00:00Z");

  const setup = () => {
    const sqlite = new Sqlite(":memory:");
    for (const f of readdirSync(MIGRATIONS).sort())
      if (f.endsWith(".sql"))
        sqlite.run(readFileSync(new URL(f, MIGRATIONS), "utf8"));
    sqlite.run(
      "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'n', 'u1', 0, 0, 0)",
    );
    const repo = newOutboxRepository(drizzle(sqlite) as unknown as Database);
    const event = (seed: number): NewOutboxEvent => ({
      type: "NewOutboxEvent",
      jti: createEventId(new Uint8Array(16).fill(seed)),
      eventType: mustVo(newEventType("user.deleted")),
      subject: mustVo(newUserId("u1")),
      audience: mustVo(newSubscriberId("soko")),
      endpoint: mustVo(newEventEndpoint("https://soko.example/events")),
      occurredAt: NOW,
    });
    return { sqlite, repo, event };
  };

  it("user.deleted は, ユーザーが消えるまで返さない", async () => {
    const { sqlite, repo, event } = setup();
    unwrap(await repo.enqueue([event(1)]));
    expect(unwrap(await repo.listDue(NOW, 10))).toEqual([]);

    sqlite.run("DELETE FROM user WHERE id = 'u1'");
    expect(unwrap(await repo.listDue(NOW, 10))).toHaveLength(1);
  });

  it("同じイベントを積み直すと置き換える. 諦めたものは残す", async () => {
    const { sqlite, repo, event } = setup();
    sqlite.run("DELETE FROM user WHERE id = 'u1'");
    unwrap(await repo.enqueue([event(1)]));
    unwrap(await repo.enqueue([event(2)]));
    const due = unwrap(await repo.listDue(NOW, 10));
    expect(due.map((e) => e.jti)).toEqual([event(2).jti]);

    unwrap(await repo.markDead(due[0]?.id ?? 0, 14, NOW, "x"));
    unwrap(await repo.enqueue([event(3)]));
    expect(
      sqlite.query("SELECT COUNT(*) AS n FROM event_outbox").get(),
    ).toEqual({ n: 2 });
  });
});

describe("parseEventsUri", () => {
  it.each([
    ['{"events_uri":"https://soko.example/api/id/events"}'],
    [JSON.stringify('{"events_uri":"https://soko.example/api/id/events"}')],
  ])("JSON（何重でも）から events_uri を取り出す: %s", (raw) => {
    expect(parseEventsUri(raw)).toBe("https://soko.example/api/id/events");
  });

  it.each([[null], ["not json"], ['{"other":1}'], ['{"events_uri":1}']])(
    "取り出せなければ null: %p",
    (raw) => {
      expect(parseEventsUri(raw)).toBeNull();
    },
  );
});

describe("toSubscriber", () => {
  it("正しい行は Subscriber にする", () => {
    expect(
      toSubscriber({
        clientId: "soko",
        metadata: '{"events_uri":"https://soko.example/api/id/events"}',
      }),
    ).toEqual({
      type: "Subscriber",
      clientId: "soko",
      endpoint: "https://soko.example/api/id/events",
    } as never);
  });

  it.each([
    ['{"events_uri":"http://soko.example/api/id/events"}'],
    ['{"events_uri":"javascript:alert(1)"}'],
    [null],
  ])("events_uri が正しくなければ捨てる: %p", (metadata) => {
    expect(toSubscriber({ clientId: "soko", metadata })).toBeNull();
  });
});
