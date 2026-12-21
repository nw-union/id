import { describe, expect, it } from "bun:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { parseBearer, verifyAccountToken } from "./account-token.ts";

const ORIGIN = "https://net.example.test";
const ISS = `${ORIGIN}/api/auth`;
const AUD = `${ORIGIN}/api/account`;

const keys = await generateKeyPair("EdDSA", { extractable: true });
const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "EdDSA" };
const jwks = { keys: [jwk] };

const sign = async (
  over: {
    typ?: string;
    iss?: string;
    aud?: string | string[];
    scope?: string;
    sub?: string | null;
    exp?: number;
  } = {},
  key = keys.privateKey,
) => {
  const now = Math.floor(Date.now() / 1000);
  const jwt = new SignJWT({ scope: over.scope ?? "openid profile account" })
    .setProtectedHeader({ alg: "EdDSA", kid: "k1", typ: over.typ ?? "at+jwt" })
    .setIssuer(over.iss ?? ISS)
    .setAudience(over.aud ?? [AUD, `${ISS}/oauth2/userinfo`])
    .setIssuedAt(now)
    .setExpirationTime(over.exp ?? now + 3600);
  if (over.sub !== null) jwt.setSubject(over.sub ?? "user1");
  return `Bearer ${await jwt.sign(key)}`;
};

describe("parseBearer", () => {
  it.each([
    ["Bearer abc.def", "abc.def"],
    ["bearer abc", "abc"],
  ])("%s からトークンを取り出す", (header, expected) => {
    expect(parseBearer(header)).toBe(expected);
  });

  it.each([
    ["無い", undefined],
    ["Basic", "Basic abc"],
    ["空白を含む", "Bearer a b"],
  ])("%s場合, null", (_, header) => {
    expect(parseBearer(header)).toBeNull();
  });
});

describe("verifyAccountToken", () => {
  it("正しいトークンなら, sub をユーザー ID として返す", async () => {
    // Act:
    const actual = await verifyAccountToken(await sign(), jwks, ORIGIN);

    // Assert:
    expect(actual).toEqual({ ok: true, userId: "user1" });
  });

  it("トークンが無ければ 401", async () => {
    expect(await verifyAccountToken(null, jwks, ORIGIN)).toMatchObject({
      ok: false,
      status: 401,
      error: "invalid_token",
    });
  });

  it("account のスコープが無ければ 403", async () => {
    // Act:
    const actual = await verifyAccountToken(
      await sign({ scope: "openid profile" }),
      jwks,
      ORIGIN,
    );

    // Assert:
    expect(actual).toMatchObject({
      ok: false,
      status: 403,
      error: "insufficient_scope",
    });
  });

  it.each([
    ["宛先が MCP", { aud: "https://soko.example.test/api/mcp" }],
    ["発行者が違う", { iss: "https://evil.example.test/api/auth" }],
    ["ID トークン（typ が JWT）", { typ: "JWT" }],
    ["期限切れ", { exp: Math.floor(Date.now() / 1000) - 60 }],
    ["sub が無い", { sub: null }],
  ])("%sなら 401", async (_, over) => {
    expect(
      await verifyAccountToken(await sign(over), jwks, ORIGIN),
    ).toMatchObject({ ok: false, status: 401 });
  });

  it("ほかの鍵で署名されていれば 401", async () => {
    // Arrange:
    const other = await generateKeyPair("EdDSA");

    // Act:
    const actual = await verifyAccountToken(
      await sign({}, other.privateKey),
      jwks,
      ORIGIN,
    );

    // Assert:
    expect(actual).toMatchObject({ ok: false, status: 401 });
  });
});
