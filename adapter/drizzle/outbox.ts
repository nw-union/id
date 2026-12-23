import { match } from "@nw-union/nw-utils/lib/match";
import { sequence, stepAsync } from "@nw-union/nw-utils/lib/rslt";
import { sql } from "void/db";
import type { OutboxRepositoryPort } from "../../domain/Event/port.ts";
import type { PendingEvent, Subscriber } from "../../domain/Event/type.ts";
import {
  newEventEndpoint,
  newEventId,
  newEventType,
  newSubscriberId,
} from "../../domain/Event/vo.ts";
import { mustVo, newUserId } from "../../domain/shared/vo.ts";
import { type Database, query, toSqliteDatetime } from "./util.ts";

// event_outbox は db/schema.ts。送り先は better-auth の oauth-provider が管理する oauthClient から読む

/**
 * oauthClient.metadata（JSON）から events_uri を取り出す. better-auth は JSON の文字列をさらに文字列にして入れることがあるので, 何重でも解く
 */
export const parseEventsUri = (raw: string | null): string | null => {
  let v: unknown = raw;
  for (let i = 0; i < 3 && typeof v === "string"; i++) {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  const uri =
    v && typeof v === "object"
      ? (v as Record<string, unknown>).events_uri
      : undefined;
  return typeof uri === "string" ? uri : null;
};

/**
 * 送り先の行を Subscriber にする. client_id か events_uri が正しくない行は捨てる (登録の誤り. 送らない)
 */
export const toSubscriber = (row: {
  clientId: string;
  metadata: string | null;
}): Subscriber | null =>
  match(
    sequence([
      newSubscriberId(row.clientId),
      newEventEndpoint(parseEventsUri(row.metadata)),
    ]),
  )
    .ok(([clientId, endpoint]): Subscriber | null => ({
      type: "Subscriber",
      clientId,
      endpoint,
    }))
    .err(() => null)
    .exhaustive();

type DueRow = {
  id: number;
  jti: string;
  event_type: string;
  subject: string;
  audience: string;
  endpoint: string;
  attempts: number;
  created_at: string;
};

// SQLite の "YYYY-MM-DD HH:MM:SS"（UTC）を Date にする
const fromSqliteDatetime = (s: string) => new Date(`${s.replace(" ", "T")}Z`);

const toPendingEvent = (r: DueRow): PendingEvent => ({
  type: "PendingEvent",
  id: r.id,
  jti: mustVo(newEventId(r.jti)),
  eventType: mustVo(newEventType(r.event_type)),
  subject: mustVo(newUserId(r.subject)),
  audience: mustVo(newSubscriberId(r.audience)),
  endpoint: mustVo(newEventEndpoint(r.endpoint)),
  attempts: r.attempts,
  occurredAt: fromSqliteDatetime(r.created_at),
});

export const newOutboxRepository = (db: Database): OutboxRepositoryPort => ({
  // 自社のサービスは、同意画面を出さない（skipConsent）クライアント。止めた（disabled）ものには送らない
  listSubscribers: () =>
    stepAsync(
      query("listSubscribers", () =>
        db.all<{ clientId: string; metadata: string | null }>(
          sql`SELECT clientId, metadata FROM oauthClient
              WHERE skipConsent = 1 AND (disabled IS NULL OR disabled = 0) AND metadata IS NOT NULL`,
        ),
      ),
      (rows) =>
        rows.map(toSubscriber).filter((s): s is Subscriber => s !== null),
    ),

  // 同じイベントの置き換えを先に消してから、1 文ずつ入れる（drizzle の batch は db.run(sql) を受け付けない）。送り先は数件なので気にしない
  enqueue: (events) =>
    query("enqueue", async () => {
      for (const e of events) {
        const at = toSqliteDatetime(e.occurredAt);
        await db.run(sql`
          DELETE FROM event_outbox
          WHERE event_type = ${e.eventType} AND subject = ${e.subject} AND audience = ${e.audience} AND dead_at IS NULL`);
        await db.run(sql`
          INSERT INTO event_outbox (jti, event_type, subject, audience, endpoint, attempts, next_attempt_at, created_at)
          VALUES (${e.jti}, ${e.eventType}, ${e.subject}, ${e.audience}, ${e.endpoint}, 0, ${at}, ${at})`);
      }
    }),

  listDue: (now, limit) =>
    stepAsync(
      query("listDue", () =>
        db.all<DueRow>(sql`
          SELECT id, jti, event_type, subject, audience, endpoint, attempts, created_at
          FROM event_outbox
          WHERE dead_at IS NULL AND next_attempt_at <= ${toSqliteDatetime(now)}
            AND NOT (event_type = 'user.deleted' AND EXISTS (SELECT 1 FROM user u WHERE u.id = event_outbox.subject))
          ORDER BY next_attempt_at, id
          LIMIT ${limit}`),
      ),
      (rows) => rows.map(toPendingEvent),
    ),

  remove: (id) =>
    stepAsync(
      query("remove", () =>
        db.run(sql`DELETE FROM event_outbox WHERE id = ${id}`),
      ),
      () => undefined,
    ),

  reschedule: (id, attempts, nextAttemptAt, lastError) =>
    stepAsync(
      query("reschedule", () =>
        db.run(sql`
          UPDATE event_outbox
          SET attempts = ${attempts}, next_attempt_at = ${toSqliteDatetime(nextAttemptAt)}, last_error = ${lastError}
          WHERE id = ${id}`),
      ),
      () => undefined,
    ),

  markDead: (id, attempts, now, lastError) =>
    stepAsync(
      query("markDead", () =>
        db.run(sql`
          UPDATE event_outbox
          SET attempts = ${attempts}, dead_at = ${toSqliteDatetime(now)}, last_error = ${lastError}
          WHERE id = ${id}`),
      ),
      () => undefined,
    ),
});
