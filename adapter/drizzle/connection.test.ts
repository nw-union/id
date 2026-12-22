import { Database as Sqlite } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { unwrap } from "@nw-union/nw-utils/lib/rslt/testing";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { newConnectionRepository, parseScopes } from "./connection.ts";
import type { Database } from "./util.ts";

describe("parseScopes", () => {
  test.each([
    // D1 に入っている形（JSON の文字列の JSON の文字列）
    [
      '"[\\"soko:read\\",\\"offline_access\\"]"',
      ["soko:read", "offline_access"],
    ],
    ['["soko:read","offline_access"]', ["soko:read", "offline_access"]],
    ["soko:read offline_access", ["soko:read", "offline_access"]],
    ["", []],
    [null, []],
  ])("%p → %p", (raw, expected) => {
    expect(parseScopes(raw)).toEqual(expected);
  });
});

// 登録を消すと許可とトークンも連動して消えるので、消す条件は本物の SQLite とマイグレーションで確かめる
describe("deleteUnusedApps", () => {
  const MIGRATIONS = new URL("../../db/migrations/", import.meta.url);
  const NOW = Date.parse("2026-12-23T00:00:00Z");
  const HOUR = 60 * 60 * 1000;

  const newDb = () => {
    const sqlite = new Sqlite(":memory:");
    for (const f of readdirSync(MIGRATIONS).sort())
      if (f.endsWith(".sql"))
        sqlite.run(readFileSync(new URL(f, MIGRATIONS), "utf8"));
    sqlite.run("PRAGMA foreign_keys = ON");
    sqlite.run(
      "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'n', 'e', 1, 0, 0)",
    );
    const addClient = (id: string, ageHours: number, skip: number | null) =>
      sqlite.run(
        "INSERT INTO oauthClient (id, clientId, skipConsent, createdAt, redirectUris) VALUES (?, ?, ?, ?, '[]')",
        [id, id, skip, NOW - ageHours * HOUR],
      );
    return { sqlite, addClient };
  };

  test("古くて、許可もトークンもない外部のアプリだけを消す", async () => {
    // Arrange:
    const { sqlite, addClient } = newDb();
    addClient("unused", 25, null);
    addClient("unused-false", 25, 0);
    addClient("recent", 23, null);
    addClient("first-party", 25, 1);
    addClient("consented", 25, null);
    addClient("refresh", 25, null);
    addClient("access", 25, null);
    sqlite.run(
      "INSERT INTO oauthConsent (id, clientId, userId, scopes, createdAt, updatedAt) VALUES ('c', 'consented', 'u1', '[]', 0, 0)",
    );
    sqlite.run(
      "INSERT INTO oauthRefreshToken (id, token, clientId, userId, expiresAt, createdAt, scopes) VALUES ('r', 'r', 'refresh', 'u1', 0, 0, '[]')",
    );
    sqlite.run(
      "INSERT INTO oauthAccessToken (id, token, clientId, userId, expiresAt, createdAt, scopes) VALUES ('a', 'a', 'access', 'u1', 0, 0, '[]')",
    );
    const repo = newConnectionRepository(
      drizzle(sqlite) as unknown as Database,
    );

    // Act:
    const actual = await repo.deleteUnusedApps(new Date(NOW - 24 * HOUR));

    // Assert:
    expect(unwrap(actual)).toBe(2);
    const left = sqlite
      .query<{ clientId: string }, []>(
        "SELECT clientId FROM oauthClient ORDER BY clientId",
      )
      .all();
    expect(left.map((r) => r.clientId)).toEqual([
      "access",
      "consented",
      "first-party",
      "recent",
      "refresh",
    ]);
  });
});
