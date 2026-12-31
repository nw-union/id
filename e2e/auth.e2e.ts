// ビルドしたアプリ（.cloudflare/output）に HTTP で要求を送る結合テスト。auth.ts の設定・フックと画面の出し分けは、
// better-auth の動きと合わせてはじめて決まるので、単体テストではなくここで確かめる。
// 実行は `bun run build` の後に `bun run test:e2e`（Node で動かす。bun test の対象にならないよう、名前は .e2e.ts）
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  app,
  authorizeUrl,
  count,
  get,
  isSignedIn,
  makeStale,
  newAuthenticator,
  newInvite,
  post,
  refreshTokenOf,
  registerSoko,
  sessionCookie,
  signUp,
  sql,
} from "./app.ts";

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
    assert.match(html, /リンクの期限が切れました/);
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
      /リンクの期限が切れました/,
    );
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
