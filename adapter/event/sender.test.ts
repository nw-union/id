import { describe, expect, it } from "bun:test";
import { isErr } from "@nw-union/nw-utils/lib/rslt";
import { unwrap, unwrapErr } from "@nw-union/nw-utils/lib/rslt/testing";
import { decodeJwt, decodeProtectedHeader } from "jose";
import type { PendingEvent } from "../../domain/Event/type.ts";
import { newEventSender, parseEventSigningKey } from "./sender.ts";

const KEY = JSON.stringify({
  kty: "EC",
  crv: "P-256",
  x: "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU",
  y: "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0",
  d: "jpsQnnGQmL-YBIffH1136cspYG6-0iY7X1fCE9-E9LI",
});

const EVENT = {
  type: "PendingEvent",
  id: 1,
  jti: "jti-0123456789abcdef",
  eventType: "user.deleted",
  subject: "user1",
  audience: "soko",
  endpoint: "https://soko.example/api/id/events",
  attempts: 0,
  occurredAt: new Date("2026-12-01T00:00:00Z"),
} as unknown as PendingEvent;

describe("parseEventSigningKey", () => {
  it("ES256 の秘密鍵の JWK を読み, 公開鍵には d を含めない", async () => {
    const key = await parseEventSigningKey(KEY);
    expect(key?.kid).toBeString();
    expect(key?.publicJwk.d).toBeUndefined();
    expect(key?.publicJwk.alg).toBe("ES256");
  });

  it.each([
    [undefined],
    ["not json"],
    ['{"kty":"RSA"}'],
    // 形は合っているが, 使えない鍵
    [JSON.stringify({ ...JSON.parse(KEY), d: "AAAA" })],
  ])("読めなければ null: %p", async (raw) => {
    expect(await parseEventSigningKey(raw)).toBeNull();
  });
});

describe("newEventSender", () => {
  it.each([
    ["https://id.example", KEY, true],
    ["https://id.example", undefined, false],
    [undefined, KEY, false],
    ["", KEY, false],
  ])("checkReady: 発行者 %p・鍵 %p なら %p", async (issuer, key, ready) => {
    const sender = newEventSender(issuer, () => parseEventSigningKey(key));
    expect(isErr(await sender.checkReady())).toBe(!ready);
  });

  it("署名した SET を POST する", async () => {
    // Arrange:
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(null, { status: 202 });
    }) as unknown as typeof fetch;
    const sender = newEventSender(
      "https://id.example",
      () => parseEventSigningKey(KEY),
      fetcher,
    );

    // Act:
    unwrap(await sender.send(EVENT));

    // Assert:
    expect(calls[0]?.url).toBe("https://soko.example/api/id/events");
    const token = String(calls[0]?.init.body);
    expect(decodeProtectedHeader(token).typ).toBe("secevent+jwt");
    expect(decodeJwt(token)).toMatchObject({
      iss: "https://id.example",
      aud: "soko",
      sub: "user1",
      jti: "jti-0123456789abcdef",
      events: { "https://id.example/events/user.deleted": {} },
    });
  });

  it("2xx 以外は ExternalError", async () => {
    const fetcher = (async () =>
      new Response(null, { status: 500 })) as unknown as typeof fetch;
    const sender = newEventSender(
      "https://id.example",
      () => parseEventSigningKey(KEY),
      fetcher,
    );
    expect(unwrapErr(await sender.send(EVENT)).type).toBe("ExternalError");
  });

  it("鍵がなければ ExternalError（後で送り直す）", async () => {
    const sender = newEventSender("https://id.example", async () => null);
    expect(unwrapErr(await sender.send(EVENT)).type).toBe("ExternalError");
  });
});
