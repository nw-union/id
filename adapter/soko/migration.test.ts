import { describe, expect, it } from "bun:test";
import type { MigrationCode } from "../../domain/Member/vo.ts";
import { unwrap, unwrapErr } from "../../lib/rslt-test.ts";
import { newSokoMigrationSource } from "./migration.ts";

const CODE = "abcdefghijklmnop" as MigrationCode;

const respond = (status: number, body?: unknown) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
    });
  }) as unknown as typeof fetch;
  return {
    source: newSokoMigrationSource(
      "https://soko.example/api/migrate",
      "t0k",
      fetcher,
    ),
    calls,
  };
};

describe("newSokoMigrationSource", () => {
  it("200 ならユーザー ID を返し, Bearer トークンとコードを送る", async () => {
    // Arrange:
    const { source, calls } = respond(200, { userId: "user1" });

    // Act:
    const actual = await source.redeem(CODE);

    // Assert:
    expect<string | null>(unwrap(actual)).toBe("user1");
    expect(calls[0]?.url).toBe("https://soko.example/api/migrate");
    expect(new Headers(calls[0]?.init.headers).get("Authorization")).toBe(
      "Bearer t0k",
    );
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ code: CODE });
  });

  it.each([[400], [404], [410]])("%p なら使えないコード (null)", async (s) => {
    expect(unwrap(await respond(s).source.redeem(CODE))).toBeNull();
  });

  it.each([[401], [500]])("%p なら ExternalError", async (s) => {
    expect(unwrapErr(await respond(s).source.redeem(CODE)).type).toBe(
      "ExternalError",
    );
  });

  it("200 でもユーザー ID がなければ ExternalError", async () => {
    expect(unwrapErr(await respond(200, {}).source.redeem(CODE)).type).toBe(
      "ExternalError",
    );
  });
});
