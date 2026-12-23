import { Database as Sqlite } from "bun:sqlite";
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { unwrap } from "@nw-union/nw-utils/lib/rslt/testing";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { newPasskeyId } from "../../domain/Member/vo.ts";
import { mustVo, newUserId } from "../../domain/shared/vo.ts";
import { newProfileRepository } from "./profile.ts";
import type { Database } from "./util.ts";

// 数の確認は SQL の中で行うので、本物の SQLite とマイグレーションで確かめる
describe("deletePasskeyUnlessLast", () => {
  const MIGRATIONS = new URL("../../db/migrations/", import.meta.url);

  const setup = (passkeys: Record<string, string>) => {
    const sqlite = new Sqlite(":memory:");
    for (const f of readdirSync(MIGRATIONS).sort())
      if (f.endsWith(".sql"))
        sqlite.run(readFileSync(new URL(f, MIGRATIONS), "utf8"));
    for (const id of new Set(Object.values(passkeys)))
      sqlite.run(
        "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, 'n', ?, 0, 0, 0)",
        [id, id],
      );
    for (const [id, user] of Object.entries(passkeys))
      sqlite.run(
        "INSERT INTO passkey (id, publicKey, userId, credentialID, counter, deviceType, backedUp) VALUES (?, 'k', ?, ?, 0, 'singleDevice', 0)",
        [id, user, id],
      );
    const repo = newProfileRepository(drizzle(sqlite) as unknown as Database);
    return {
      remove: async (user: string, passkey: string) =>
        unwrap(
          await repo.deletePasskeyUnlessLast(
            mustVo(newUserId(user)),
            mustVo(newPasskeyId(passkey)),
          ),
        ),
      rest: () =>
        sqlite
          .query<{ id: string }, []>("SELECT id FROM passkey ORDER BY id")
          .all()
          .map((r) => r.id),
    };
  };

  it("最後の 1 つは残す", async () => {
    const { remove, rest } = setup({ a1: "a", a2: "a" });
    expect(await remove("a", "a1")).toBe("deleted");
    expect(await remove("a", "a2")).toBe("last");
    expect(rest()).toEqual(["a2"]);
  });

  it("同時に全部消そうとしても, 1 つは残る", async () => {
    const { remove, rest } = setup({ a1: "a", a2: "a" });
    const actual = await Promise.all([remove("a", "a1"), remove("a", "a2")]);
    expect(actual.sort()).toEqual(["deleted", "last"]);
    expect(rest()).toHaveLength(1);
  });

  it("ほかの人のパスキーは消さず, 数にも入れない", async () => {
    const { remove, rest } = setup({ a1: "a", b1: "b", b2: "b" });
    expect(await remove("a", "b1")).toBe("missing");
    expect(await remove("a", "a1")).toBe("last");
    expect(rest()).toEqual(["a1", "b1", "b2"]);
  });
});
