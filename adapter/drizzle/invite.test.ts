import { Database as Sqlite } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { unwrap } from "@nw-union/nw-utils/lib/rslt/testing";
import { drizzle } from "drizzle-orm/bun-sqlite";
import type { NewInvite } from "../../domain/Member/type.ts";
import { createInviteToken, createTokenHash } from "../../domain/Member/vo.ts";
import { mustVo, newUserId } from "../../domain/shared/vo.ts";
import { newInviteRepository } from "./invite.ts";
import type { Database } from "./util.ts";

// 上限とユーザーの確認は SQL の中で行うので、本物の SQLite とマイグレーションで確かめる
describe("insertInviteIfUnderLimit", () => {
  const MIGRATIONS = new URL("../../db/migrations/", import.meta.url);
  const NOW = new Date("2026-12-23T00:00:00Z");
  const DEFAULT_LIMIT = 3;

  const setup = () => {
    const sqlite = new Sqlite(":memory:");
    for (const f of readdirSync(MIGRATIONS).sort())
      if (f.endsWith(".sql"))
        sqlite.run(readFileSync(new URL(f, MIGRATIONS), "utf8"));
    const addUser = (id: string, inviteLimit: number | null) =>
      sqlite.run(
        "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, inviteLimit) VALUES (?, 'n', ?, 0, 0, 0, ?)",
        [id, id, inviteLimit],
      );
    // drizzle の bun-sqlite の run は変更した行数を返さない（D1 は meta.changes で返す）ので、D1 の形にする
    const orm = drizzle(sqlite);
    const db = {
      run: async (q: Parameters<typeof orm.run>[0]) => {
        orm.run(q);
        const row = sqlite
          .query<{ n: number }, []>("SELECT changes() AS n")
          .get();
        return { meta: { changes: row?.n ?? 0 } };
      },
    };
    const repo = newInviteRepository(db as unknown as Database);
    const issue = async (user: string, seed: number) => {
      const token = createInviteToken(new Uint8Array(16).fill(seed));
      const invite: NewInvite = {
        type: "NewInvite",
        token,
        tokenHash: await createTokenHash(token),
        inviterUserId: mustVo(newUserId(user)),
        expiresAt: new Date("2026-12-30T00:00:00Z"),
      };
      return unwrap(
        await repo.insertInviteIfUnderLimit(invite, DEFAULT_LIMIT, NOW),
      );
    };
    const count = () =>
      sqlite.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM invites").get()
        ?.n;
    return { sqlite, addUser, issue, count };
  };

  test("上限まで発行でき、超えたら保存しない", async () => {
    const { addUser, issue, count } = setup();
    addUser("u1", 1);
    expect(await issue("u1", 1)).toBe(true);
    expect(await issue("u1", 2)).toBe(false);
    expect(count()).toBe(1);
  });

  test("inviteLimit が空なら、既定の上限を使う", async () => {
    const { addUser, issue } = setup();
    addUser("u1", null);
    const actual = [];
    for (const seed of [1, 2, 3, 4]) actual.push(await issue("u1", seed));
    expect(actual).toEqual([true, true, true, false]);
  });

  test("退会したユーザー（user の行がない）は発行できない", async () => {
    const { sqlite, addUser, issue, count } = setup();
    addUser("u1", 3);
    sqlite.run("DELETE FROM user WHERE id = 'u1'");
    expect(await issue("u1", 1)).toBe(false);
    expect(count()).toBe(0);
  });
});
