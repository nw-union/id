// ビルドしたアプリ（.cloudflare/output）に HTTP で要求を送る結合テスト。auth.ts の設定・フックと画面の出し分けは、
// better-auth の動きと合わせてはじめて決まるので、単体テストではなくここで確かめる。
// 実行は `bun run build` の後に `bun run test:e2e`（Node で動かす。bun test の対象にならないよう、名前は .e2e.ts）
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createTestApp, type TestApp } from "void/testing";

const FRESH_AGE_MS = 10 * 60 * 1000;
const SOKO_CALLBACK = "https://soko.nw-union.net/auth/callback";

// イベントの署名の鍵と発行者。設定がないと、イベントを送ろうとしない
const EVENT_VARS = {
  ID_ORIGIN: "https://id.invalid",
  EVENT_SIGNING_KEY: JSON.stringify(
    generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({
      format: "jwk",
    }),
  ),
};

let app: TestApp;
before(async () => {
  app = await createTestApp({ vars: EVENT_VARS });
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
const sql = (q: string, ...values: unknown[]) =>
  (app.env as { DB: { prepare(q: string): Stmt } }).DB.prepare(q).bind(
    ...values,
  );
const count = async (from: string, ...values: unknown[]) =>
  (
    await sql(`SELECT COUNT(*) AS n FROM ${from}`, ...values).first<{
      n: number;
    }>()
  )?.n;

const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest();

// セッションの Cookie だけを使う（5 分のキャッシュの Cookie は切れたものとする）
const sessionCookie = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0] ?? "")
    .filter((c) => c.includes("session_token=") && !c.endsWith("="))
    .join("; ");

const post = (path: string, body: unknown, cookie = "") =>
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
const get = (path: string, cookie = "") =>
  app.fetch(path, { redirect: "manual", headers: { cookie } });

let seq = 0;
// 招待・引き継ぎのトークン（16 文字）と、そのハッシュ
const newToken = () => {
  const token = `${"ABCDEFGHJKMNPQRSTUVWXYZ"[seq++ % 23]}BCDEFGHJKMNPQRS`;
  return { token, hash: sha256(token).toString("hex") };
};
const newInvite = async () => {
  const { token, hash } = newToken();
  await sql("INSERT INTO invites (token_hash) VALUES (?)", hash).run();
  return token;
};
const newClaim = async (userId: string) => {
  const { token, hash } = newToken();
  await sql(
    "INSERT INTO account_claims (token_hash, user_id, expires_at) VALUES (?, ?, '2099-01-01 00:00:00')",
    hash,
    userId,
  ).run();
  return token;
};

const signUp = async () => {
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
const makeStale = () =>
  sql(
    "UPDATE session SET createdAt = ?",
    Date.now() - FRESH_AGE_MS - 1000,
  ).run();

/** パスキーを持つ端末の代わり. 本物と同じ形で署名する */
const newAuthenticator = async (userId: string) => {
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

const registerSoko = async () => {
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

const refreshTokenOf = async (userId: string) => {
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

const isSignedIn = async (cookie: string) =>
  (await (await get("/api/auth/get-session", cookie)).json()) !== null;

const authorizeUrl = (params: Record<string, string>) =>
  `/api/auth/oauth2/authorize?${new URLSearchParams({
    response_type: "code",
    state: "s",
    code_challenge: sha256("v".repeat(50)).toString("base64url"),
    code_challenge_method: "S256",
    ...params,
  })}`;

// ----------------------------------------------------------------------------
// 登録の途中で時間が経った人
// ----------------------------------------------------------------------------
describe("パスキーを作らずに 10 分過ぎた人", () => {
  it("/welcome で, 新しいリンクの案内とログアウトを出す", async () => {
    const { cookie } = await signUp();
    assert.match(
      await (await get("/welcome", cookie)).text(),
      /パスキーを作って始める/,
    );
    await makeStale();
    const html = await (await get("/welcome", cookie)).text();
    assert.match(html, /LINK EXPIRED/);
    assert.match(html, /ログアウト/);
  });

  it("新しい招待リンクを開くと, 登録の画面が出る. 使えないリンクなら案内のまま", async () => {
    const { cookie } = await signUp();
    await makeStale();
    const invite = await newInvite();
    assert.match(
      await (await get(`/welcome?invite=${invite}`, cookie)).text(),
      /パスキーを作って始める/,
    );
    await sql("UPDATE invites SET used_at = datetime('now')").run();
    assert.match(
      await (await get(`/welcome?invite=${invite}`, cookie)).text(),
      /LINK EXPIRED/,
    );
  });

  it("引き継ぎリンクで入り直すと, パスキーを作れるようになる", async () => {
    const { userId, cookie } = await signUp();
    await makeStale();
    const token = await newClaim(userId);
    const page = await get(`/claim?token=${token}`, cookie);
    assert.equal(page.status, 200);
    const redeemed = await post("/api/auth/claim/redeem", { token }, cookie);
    assert.equal(redeemed.status, 200);
    const options = await get(
      "/api/auth/passkey/generate-register-options",
      sessionCookie(redeemed),
    );
    assert.equal(options.status, 200);
    assert.equal(await count("session WHERE userId = ?", userId), 1);
  });

  it("時間が経っていなければ, 引き継ぎリンクは /welcome へ送る", async () => {
    const { userId, cookie } = await signUp();
    const res = await get(`/claim?token=${await newClaim(userId)}`, cookie);
    assert.equal(res.headers.get("location"), "/welcome");
  });
});

// ----------------------------------------------------------------------------
// パスキーでのログインし直し
// ----------------------------------------------------------------------------
describe("パスキーでログインし直したとき", () => {
  it("古いセッションは終わり, soko のトークンは新しいセッションに付く. ログアウトすれば何も残らない", async () => {
    const { userId, cookie } = await signUp();
    const device = await newAuthenticator(userId);
    await registerSoko();
    await refreshTokenOf(userId);

    const res = await device.signIn(cookie);
    assert.equal(res.status, 200, JSON.stringify(app.logs));
    const renewed = sessionCookie(res);
    assert.equal(await isSignedIn(cookie), false);
    assert.equal(await isSignedIn(renewed), true);
    assert.equal(
      await count(
        "oauthRefreshToken r JOIN session s ON s.id = r.sessionId WHERE r.userId = ?",
        userId,
      ),
      1,
    );

    await post("/api/auth/sign-out", {}, renewed);
    assert.equal(await count("session"), 0);
    assert.equal(await count("oauthRefreshToken"), 0);
  });

  it("別の端末のセッションと, 別の人のセッションは残す", async () => {
    const a = await signUp();
    const b = await signUp();
    const device = await newAuthenticator(a.userId);
    assert.equal((await device.signIn()).status, 200);
    assert.equal(await isSignedIn(a.cookie), true);
    assert.equal((await device.signIn(b.cookie)).status, 200);
    assert.equal(await isSignedIn(b.cookie), true);
  });

  it("失敗したら, 古いセッションは残す", async () => {
    const { userId, cookie } = await signUp();
    const device = await newAuthenticator(userId);
    await sql("UPDATE passkey SET publicKey = 'AAAA'").run();
    assert.notEqual((await device.signIn(cookie)).status, 200);
    assert.equal(await isSignedIn(cookie), true);
  });
});

// ----------------------------------------------------------------------------
// 外部のアプリの認可
// ----------------------------------------------------------------------------
describe("許可済みの外部のアプリの認可", () => {
  it("古いセッションではログインを求め, ログインし直したら続ける. 許可の変更の API は閉じている", async () => {
    const { userId, cookie } = await signUp();
    const device = await newAuthenticator(userId);
    const callback = "http://127.0.0.1:33418/callback";
    const registered = await post("/api/auth/oauth2/register", {
      client_name: "cli",
      redirect_uris: [callback],
      token_endpoint_auth_method: "none",
      application_type: "native",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    });
    const { client_id } = (await registered.json()) as { client_id: string };
    const scope = "soko:read offline_access";
    const url = authorizeUrl({
      client_id,
      redirect_uri: callback,
      scope,
      resource: "https://soko.nw-union.net/api/mcp",
    });
    const location = async (c: string) =>
      (await get(url, c)).headers.get("location") ?? "";

    const consentPage = await location(cookie);
    assert.match(consentPage, /^\/oauth\/consent\?/);
    const accepted = await post(
      "/api/auth/oauth2/consent",
      { accept: true, scope, oauth_query: consentPage.split("?")[1] },
      cookie,
    );
    assert.equal(accepted.status, 200);
    assert.match(await location(cookie), /[?&]code=/);

    await makeStale();
    const loginPage = await location(cookie);
    assert.match(loginPage, /^\/login\?/);
    const resumed = await device.signIn(cookie, {
      oauth_query: loginPage.split("?")[1],
    });
    assert.match(await resumed.text(), /127\.0\.0\.1:33418[^"]*[?&]code=/);

    for (const path of ["update-consent", "delete-consent"])
      assert.equal(
        (await post(`/api/auth/oauth2/${path}`, {}, cookie)).status,
        404,
      );
  });
});

// ----------------------------------------------------------------------------
// 退会
// ----------------------------------------------------------------------------
describe("退会", () => {
  const events = "event_outbox WHERE event_type = 'user.deleted'";

  it("ユーザーを消し, 送れなかったイベントは送り直すために残す", async () => {
    const { userId, cookie } = await signUp();
    await registerSoko();
    const res = await post("/api/auth/delete-user", {}, cookie);
    assert.equal(res.status, 200, JSON.stringify(app.logs));
    assert.equal(await count("user WHERE id = ?", userId), 0);
    // soko.invalid には届かないので、1 回送ろうとして残る
    assert.equal(await count(`${events} AND attempts = 1`), 1);
  });

  it("イベントを積めなければ退会を止め, やり直せる", async () => {
    const { userId, cookie } = await signUp();
    await registerSoko();
    await sql("ALTER TABLE event_outbox RENAME TO broken").run();
    const failed = await post("/api/auth/delete-user", {}, cookie);
    assert.notEqual(failed.status, 200);
    assert.equal(await count("user WHERE id = ?", userId), 1);

    await sql("ALTER TABLE broken RENAME TO event_outbox").run();
    const retried = await post("/api/auth/delete-user", {}, cookie);
    assert.equal(retried.status, 200);
    assert.equal(await count(events), 1);
  });

  it("消した後の後始末に失敗しても, 退会は成功にしてイベントを送る", async () => {
    const { userId, cookie } = await signUp();
    await registerSoko();
    await sql("ALTER TABLE invites RENAME TO broken").run();
    const res = await post("/api/auth/delete-user", {}, cookie);
    assert.equal(res.status, 200);
    assert.equal(await count("user WHERE id = ?", userId), 0);
    assert.equal(await count(`${events} AND attempts = 1`), 1);
  });
});

describe("イベントを送る設定がないときの退会", () => {
  let configured: TestApp;
  before(async () => {
    configured = app;
    app = await createTestApp();
  });
  after(async () => {
    await app.dispose();
    app = configured;
  });

  it("退会は成功にし, イベントは送った回数を増やさずに残す", async () => {
    const { userId, cookie } = await signUp();
    await registerSoko();
    const res = await post("/api/auth/delete-user", {}, cookie);
    assert.equal(res.status, 200, JSON.stringify(app.logs));
    assert.equal(await count("user WHERE id = ?", userId), 0);
    assert.equal(await count("event_outbox WHERE attempts = 0"), 1);
    assert.match(JSON.stringify(app.logs), /イベントを送る設定がない/);
  });
});

// ----------------------------------------------------------------------------
// パスキーの削除
// ----------------------------------------------------------------------------
describe("パスキーの削除", () => {
  const remove = (id: unknown, cookie: string) =>
    post("/api/auth/passkey/delete-passkey", { id }, cookie);
  const passkeysOf = async (userId: string) => {
    const row = await sql(
      "SELECT json_group_array(id) AS ids FROM passkey WHERE userId = ?",
      userId,
    ).first<{ ids: string }>();
    return JSON.parse(row?.ids ?? "[]") as string[];
  };

  it("同時に全部消そうとしても, 1 つは残る", async () => {
    const { userId, cookie } = await signUp();
    for (let i = 0; i < 5; i++) await newAuthenticator(userId);
    const results = await Promise.all(
      (await passkeysOf(userId)).map((id) => remove(id, cookie)),
    );
    assert.deepEqual(
      results.map((r) => r.status).sort(),
      [200, 200, 200, 200, 400],
    );
    assert.equal((await passkeysOf(userId)).length, 1);
  });

  it("応答は better-auth と同じ形. 最後の 1 つは理由を返して断る", async () => {
    const { userId, cookie } = await signUp();
    await newAuthenticator(userId);
    await newAuthenticator(userId);
    const [first, last] = await passkeysOf(userId);
    const removed = await remove(first, cookie);
    assert.equal(removed.status, 200, JSON.stringify(app.logs));
    assert.deepEqual(await removed.json(), { status: true });
    const refused = await remove(last, cookie);
    assert.equal(refused.status, 400);
    assert.match(await refused.text(), /最後のパスキーは削除できません/);
  });

  it("未ログイン・ほかの人のパスキー・古いセッション・正しくない ID では消さない", async () => {
    const a = await signUp();
    const b = await signUp();
    for (const { userId } of [a, a, b, b]) await newAuthenticator(userId);
    const [target] = await passkeysOf(a.userId);
    assert.equal((await remove(target, "")).status, 401);
    assert.equal((await remove(target, b.cookie)).status, 404);
    assert.equal((await remove({ ne: "x" }, a.cookie)).status, 400);
    await makeStale();
    const stale = await remove(target, a.cookie);
    assert.equal(stale.status, 403);
    assert.match(await stale.text(), /SESSION_NOT_FRESH/);
    assert.equal(await count("passkey"), 4);
  });
});

// ----------------------------------------------------------------------------
// レート制限
// ----------------------------------------------------------------------------
describe("/oauth2/token のレート制限", () => {
  it("続けて 100 回まで受け付け, 超えたら 429", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 101; i++)
      statuses.push((await post("/api/auth/oauth2/token", {})).status);
    assert.equal(statuses.slice(0, 100).includes(429), false);
    assert.equal(statuses[100], 429);
  });
});
