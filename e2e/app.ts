// 結合テストの道具。ビルドしたアプリを起動し、テストごとに DB を空に戻す。
// 各 *.e2e.ts は node --test で別のプロセスになるので、アプリはファイルごとに 1 つ起動する
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { after, before, beforeEach } from "node:test";
import { createTestApp, type TestApp } from "void/testing";

export const FRESH_AGE_MS = 10 * 60 * 1000;
export const SOKO_CALLBACK = "https://soko.nw-union.net/auth/callback";

export let app: TestApp;
before(async () => {
  app = await createTestApp();
});
beforeEach(() => app.reset());
after(() => app.dispose());

// ----------------------------------------------------------------------------
// 道具
// ----------------------------------------------------------------------------
type Stmt = {
  bind(...v: unknown[]): Stmt;
  run(): Promise<unknown>;
  first<T>(): Promise<T | null>;
};
export const sql = (q: string, ...values: unknown[]) =>
  (app.env as { DB: { prepare(q: string): Stmt } }).DB.prepare(q).bind(
    ...values,
  );
export const count = async (from: string, ...values: unknown[]) =>
  (
    await sql(`SELECT COUNT(*) AS n FROM ${from}`, ...values).first<{
      n: number;
    }>()
  )?.n;

export const sha256 = (v: string | Buffer) =>
  createHash("sha256").update(v).digest();

// セッションの Cookie だけを使う（5 分のキャッシュの Cookie は切れたものとする）
export const sessionCookie = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0] ?? "")
    .filter((c) => c.includes("session_token=") && !c.endsWith("="))
    .join("; ");

export const post = (path: string, body: unknown, cookie = "") =>
  app.fetch(path, {
    method: "POST",
    redirect: "manual",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      origin: app.url.origin,
      cookie,
    },
    body: JSON.stringify(body),
  });
export const get = (path: string, cookie = "") =>
  app.fetch(path, { redirect: "manual", headers: { cookie } });

let seq = 0;
// 招待のトークン（16 文字）と、そのハッシュ
const newToken = () => {
  const token = `${"ABCDEFGHJKMNPQRSTUVWXYZ"[seq++ % 23]}BCDEFGHJKMNPQRS`;
  return { token, hash: sha256(token).toString("hex") };
};
export const newInvite = async () => {
  const { token, hash } = newToken();
  await sql("INSERT INTO invites (token_hash) VALUES (?)", hash).run();
  return token;
};

export const signUp = async () => {
  const res = await post("/api/auth/sign-up/email", {
    email: `${randomUUID()}@nwu.invalid`,
    password: "x".repeat(40),
    name: "テスト",
    invite: await newInvite(),
  });
  assert.equal(res.status, 200, JSON.stringify(app.logs));
  const { user } = (await res.json()) as { user: { id: string } };
  return { userId: user.id, cookie: sessionCookie(res) };
};

// ログインから 10 分を過ぎたことにする
export const makeStale = () =>
  sql(
    "UPDATE session SET createdAt = ?",
    Date.now() - FRESH_AGE_MS - 1000,
  ).run();

/** パスキーを持つ端末の代わり. 本物と同じ形で署名する */
export const newAuthenticator = async (userId: string) => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const jwk = publicKey.export({ format: "jwk" });
  // WebAuthn の公開鍵の形（RFC 9052。EC2・ES256・P-256）
  const credentialKey = Buffer.concat([
    Buffer.from("a5010203262001215820", "hex"),
    Buffer.from(jwk.x ?? "", "base64url"),
    Buffer.from("225820", "hex"),
    Buffer.from(jwk.y ?? "", "base64url"),
  ]);
  const id = randomUUID().replaceAll("-", "");
  await sql(
    "INSERT INTO passkey (id, publicKey, userId, credentialID, counter, deviceType, backedUp) VALUES (?, ?, ?, ?, 0, 'singleDevice', 0)",
    id,
    credentialKey.toString("base64"),
    userId,
    id,
  ).run();
  return {
    /** パスキーでログインする. cookie は, そのときブラウザにある Cookie */
    signIn: async (cookie = "", body: Record<string, unknown> = {}) => {
      const options = await get(
        "/api/auth/passkey/generate-authenticate-options",
        cookie,
      );
      const { challenge } = (await options.json()) as { challenge: string };
      const challengeCookie = options.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
      const clientData = Buffer.from(
        JSON.stringify({
          type: "webauthn.get",
          challenge,
          origin: app.url.origin,
          crossOrigin: false,
        }),
      );
      // rpId のハッシュ・フラグ（UP と UV）・カウンター
      const authData = Buffer.concat([
        sha256(app.url.hostname),
        Buffer.from([0x05, 0, 0, 0, 0]),
      ]);
      const signature = sign(
        "sha256",
        Buffer.concat([authData, sha256(clientData)]),
        privateKey,
      );
      return post(
        "/api/auth/passkey/verify-authentication",
        {
          response: {
            id,
            rawId: id,
            type: "public-key",
            clientExtensionResults: {},
            response: {
              clientDataJSON: clientData.toString("base64url"),
              authenticatorData: authData.toString("base64url"),
              signature: signature.toString("base64url"),
            },
          },
          ...body,
        },
        [cookie, challengeCookie].filter((c) => c !== "").join("; "),
      );
    },
  };
};

export const registerSoko = async () => {
  const json = JSON.stringify;
  await sql(
    `INSERT INTO oauthClient (id, clientId, skipConsent, requirePKCE, scopes, redirectUris, tokenEndpointAuthMethod, applicationType, grantTypes, responseTypes, metadata, createdAt)
     VALUES ('soko', 'soko', 1, 1, ?, ?, 'client_secret_basic', 'web', ?, ?, ?, 0)`,
    json(["openid", "profile", "offline_access"]),
    json([SOKO_CALLBACK]),
    json(["authorization_code", "refresh_token"]),
    json(["code"]),
    json({ events_uri: "https://soko.invalid/api/id/events" }),
  ).run();
};

export const refreshTokenOf = async (userId: string) => {
  const session = await sql(
    "SELECT id FROM session WHERE userId = ?",
    userId,
  ).first<{ id: string }>();
  await sql(
    "INSERT INTO oauthRefreshToken (id, token, clientId, sessionId, userId, expiresAt, createdAt, scopes) VALUES (?, ?, 'soko', ?, ?, ?, 0, ?)",
    randomUUID(),
    randomUUID(),
    session?.id,
    userId,
    Date.now() + 1e9,
    JSON.stringify(["openid", "offline_access"]),
  ).run();
};

export const isSignedIn = async (cookie: string) =>
  (await (await get("/api/auth/get-session", cookie)).json()) !== null;

// PKCE の code_verifier。authorizeUrl の code_challenge はこれから作る
export const CODE_VERIFIER = "v".repeat(50);

export const authorizeUrl = (params: Record<string, string>) =>
  `/api/auth/oauth2/authorize?${new URLSearchParams({
    response_type: "code",
    state: "s",
    code_challenge: sha256(CODE_VERIFIER).toString("base64url"),
    code_challenge_method: "S256",
    ...params,
  })}`;
