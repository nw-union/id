// OIDC / OAuth の現行の挙動を固定するテスト。
// 自社のサービスと外部のアプリが頼っている、HTTP の応答とトークンの中身を確かめる。
// better-auth の更新・機能の絞り込み・自作の IdP で、意図せず変わったことに気付くためのもの。
// 「こうあるべき」ではなく「いまこうなっている」を書く。意図して変えるときは、このテストも一緒に変える
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, it } from "node:test";
import {
  createLocalJWKSet,
  decodeJwt,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  type JSONWebKeySet,
  jwtVerify,
  SignJWT,
} from "jose";
import {
  app,
  authorizeUrl,
  CODE_VERIFIER,
  count,
  get,
  makeStale,
  newAuthenticator,
  post,
  registerSoko,
  SOKO_CALLBACK,
  sessionCookie,
  sha256,
  signUp,
  sql,
} from "./app.ts";

const HOUR = 60 * 60;
const DAY = 24 * HOUR;
const SECRET = "soko-secret";
const SOKO_HOME = "https://soko.nw-union.net/";
const SOKO_MCP = "https://soko.nw-union.net/api/mcp";
const WORKFLOWZ_MCP = "https://workflowz.nw-union.net/api/mcp";
const APP_CALLBACK = "http://127.0.0.1:33418/callback";
const LOGIN_SCOPE = "openid profile offline_access";

const issuer = () => `${app.url.origin}/api/auth`;
const accountApi = () => `${app.url.origin}/api/account`;

type Tokens = {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in: number;
  token_type: string;
  scope: string;
};

// ----------------------------------------------------------------------------
// 道具
// ----------------------------------------------------------------------------
/** scripts/register-client.mjs と同じ登録にする. 秘密はハッシュ（SHA-256 の base64url）で置く */
const setUpSoko = async () => {
  await registerSoko();
  await sql(
    "UPDATE oauthClient SET clientSecret = ?, enableEndSession = 1, postLogoutRedirectUris = ?, scopes = ? WHERE clientId = 'soko'",
    sha256(SECRET).toString("base64url"),
    JSON.stringify([SOKO_HOME]),
    JSON.stringify(["openid", "profile", "offline_access", "account"]),
  ).run();
  // リソースの行は, 最初の要求で auth.ts の設定から作られる
  await get("/.well-known/openid-configuration");
  await sql(
    "INSERT INTO oauthClientResource (id, clientId, resourceId) VALUES ('soko-account', 'soko', ?)",
    accountApi(),
  ).run();
};

const member = async () => {
  const signedUp = await signUp();
  return { ...signedUp, device: await newAuthenticator(signedUp.userId) };
};

const form = (
  path: string,
  body: Record<string, string>,
  headers: Record<string, string> = {},
) =>
  app.fetch(`/api/auth/oauth2/${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...headers,
    },
    body: new URLSearchParams(body).toString(),
  });
const basic = (secret = SECRET) => ({
  authorization: `Basic ${Buffer.from(`soko:${secret}`).toString("base64")}`,
});

const location = async (params: Record<string, string>, cookie: string) =>
  new URL(
    (await get(authorizeUrl(params), cookie)).headers.get("location") ?? "",
    app.url,
  );
const codeOf = (url: URL) => {
  const code = url.searchParams.get("code");
  assert.ok(code, url.href);
  return code;
};
const jsonOf = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const assertOAuthError = async (
  res: Response,
  status: number,
  error: string,
) => {
  assert.equal(res.status, status);
  assert.equal((await jsonOf<{ error: string }>(res)).error, error);
};

/** soko が受け取った認可コードを, トークンに換える */
const exchangeSoko = (code: string, extra: Record<string, string> = {}) =>
  form(
    "token",
    {
      grant_type: "authorization_code",
      code,
      redirect_uri: SOKO_CALLBACK,
      code_verifier: CODE_VERIFIER,
      ...extra,
    },
    basic(),
  );
const sokoCode = async (cookie: string, extra: Record<string, string> = {}) =>
  codeOf(
    await location(
      {
        client_id: "soko",
        redirect_uri: SOKO_CALLBACK,
        scope: LOGIN_SCOPE,
        nonce: "n",
        ...extra,
      },
      cookie,
    ),
  );
const loginSoko = async (cookie: string) => {
  const res = await exchangeSoko(await sokoCode(cookie));
  assert.equal(res.status, 200);
  return (await jsonOf<Tokens>(res)) as Required<Tokens>;
};
const refreshSoko = (refresh_token: string, extra = {}) =>
  form(
    "token",
    { grant_type: "refresh_token", refresh_token, ...extra },
    basic(),
  );

const register = (body: Record<string, unknown> = {}) =>
  post("/api/auth/oauth2/register", {
    client_name: "cli",
    redirect_uris: [APP_CALLBACK],
    application_type: "native",
    ...body,
  });
/** 外部のアプリを登録し, 同意して, MCP のトークンを受け取る */
const connectApp = async (
  cookie: string,
  scope = "soko:read offline_access",
) => {
  const { client_id } = await jsonOf<{ client_id: string }>(
    await register({
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
    }),
  );
  const consentPage = await location(
    { client_id, redirect_uri: APP_CALLBACK, scope, resource: SOKO_MCP },
    cookie,
  );
  assert.equal(consentPage.pathname, "/oauth/consent");
  const accepted = await jsonOf<{ url: string }>(
    await post(
      "/api/auth/oauth2/consent",
      { accept: true, scope, oauth_query: consentPage.search.slice(1) },
      cookie,
    ),
  );
  const res = await form("token", {
    grant_type: "authorization_code",
    client_id,
    code: codeOf(new URL(accepted.url)),
    redirect_uri: APP_CALLBACK,
    code_verifier: CODE_VERIFIER,
    resource: SOKO_MCP,
  });
  assert.equal(res.status, 200);
  return {
    clientId: client_id,
    tokens: (await jsonOf<Tokens>(res)) as Required<Tokens>,
    refresh: (refresh_token: string, extra: Record<string, string> = {}) =>
      form("token", {
        grant_type: "refresh_token",
        client_id,
        refresh_token,
        ...extra,
      }),
  };
};

/** 公開鍵（JWKS）で署名を確かめて, ヘッダーと中身を返す */
const verify = async (token: string) => {
  const jwks = await jsonOf<JSONWebKeySet>(await get("/api/auth/jwks"));
  return jwtVerify(token, createLocalJWKSet(jwks), { issuer: issuer() });
};

const sessionIdOf = async (userId: string) =>
  (
    await sql("SELECT id FROM session WHERE userId = ?", userId).first<{
      id: string;
    }>()
  )?.id;

beforeEach(setUpSoko);

// ----------------------------------------------------------------------------
// メタデータと公開鍵
// ----------------------------------------------------------------------------
describe("メタデータ", () => {
  it("Discovery が広告する内容", async () => {
    const url = (path: string) => `${issuer()}${path}`;
    const signingAlgs = [
      "RS256",
      "RS384",
      "RS512",
      "PS256",
      "PS384",
      "PS512",
      "ES256",
      "ES384",
      "ES512",
      "EdDSA",
    ];
    const confidential = [
      "client_secret_basic",
      "client_secret_post",
      "private_key_jwt",
    ];
    const discovery = await jsonOf<Record<string, unknown>>(
      await get("/.well-known/openid-configuration"),
    );
    const { claims_supported, ...rest } = discovery;
    assert.ok(Array.isArray(claims_supported));
    assert.deepEqual(rest, {
      issuer: issuer(),
      authorization_endpoint: url("/oauth2/authorize"),
      token_endpoint: url("/oauth2/token"),
      jwks_uri: url("/jwks"),
      registration_endpoint: url("/oauth2/register"),
      introspection_endpoint: url("/oauth2/introspect"),
      revocation_endpoint: url("/oauth2/revoke"),
      userinfo_endpoint: url("/oauth2/userinfo"),
      end_session_endpoint: url("/oauth2/end-session"),
      scopes_supported: [
        "openid",
        "profile",
        "offline_access",
        "account",
        "soko:read",
        "soko:write",
        "soko:admin",
        "workflowz:read",
        "workflowz:write",
      ],
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: [
        "none",
        "client_secret_basic",
        "client_secret_post",
      ],
      token_endpoint_auth_signing_alg_values_supported: signingAlgs,
      introspection_endpoint_auth_methods_supported: confidential,
      introspection_endpoint_auth_signing_alg_values_supported: signingAlgs,
      revocation_endpoint_auth_methods_supported: ["none", ...confidential],
      revocation_endpoint_auth_signing_alg_values_supported: signingAlgs,
      code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
      dpop_signing_alg_values_supported: [
        "EdDSA",
        "ES256",
        "ES512",
        "PS256",
        "RS256",
      ],
      backchannel_logout_supported: true,
      backchannel_logout_session_supported: true,
      claims_parameter_supported: true,
      request_parameter_supported: false,
      request_uri_parameter_supported: false,
      prompt_values_supported: [
        "login",
        "consent",
        "create",
        "select_account",
        "none",
      ],
      acr_values_supported: ["0"],
      subject_types_supported: ["public"],
      // 各サービスは先頭の値を ID トークンの署名の期待値にするので, 順序も変えない
      id_token_signing_alg_values_supported: ["EdDSA"],
    });
  });

  it("OAuth の認可サーバーのメタデータは, 発行者のパスの有無によらず同じ発行者を返す", async () => {
    for (const path of ["", "/api/auth"]) {
      const res = await get(`/.well-known/oauth-authorization-server${path}`);
      assert.equal(res.status, 200);
      assert.equal((await jsonOf<{ issuer: string }>(res)).issuer, issuer());
    }
  });

  it("JWKS は Ed25519 の公開鍵だけを返す", async () => {
    const { cookie } = await member();
    await loginSoko(cookie);
    const { keys } = await jsonOf<JSONWebKeySet>(await get("/api/auth/jwks"));
    assert.equal(keys.length, 1);
    assert.deepEqual(Object.keys(keys[0] ?? {}).sort(), [
      "alg",
      "crv",
      "kid",
      "kty",
      "x",
    ]);
    assert.equal(keys[0]?.alg, "EdDSA");
    assert.equal(keys[0]?.crv, "Ed25519");
  });
});

describe("署名の鍵のローテーション", () => {
  const kids = async () =>
    (await jsonOf<JSONWebKeySet>(await get("/api/auth/jwks"))).keys.map(
      (k) => k.kid,
    );
  const kidOf = (token: string) => decodeProtectedHeader(token).kid;
  const expire = (kid: string | undefined, days: number) =>
    sql(
      "UPDATE jwks SET expiresAt = ? WHERE id = ?",
      Date.now() - days * DAY * 1000,
      kid,
    ).run();

  it("30 日で新しい鍵に替わり, 古い公開鍵は 7 日だけ JWKS に残る", async () => {
    const { cookie } = await member();
    const old = kidOf((await loginSoko(cookie)).id_token);
    const row = await sql(
      "SELECT expiresAt - createdAt AS ttl FROM jwks",
    ).first<{ ttl: number }>();
    assert.ok(Math.abs((row?.ttl ?? 0) - 30 * DAY * 1000) <= 1000);

    await expire(old, 6.9);
    const next = kidOf((await loginSoko(cookie)).id_token);
    assert.notEqual(next, old);
    assert.deepEqual((await kids()).sort(), [old, next].sort());

    await expire(old, 7.1);
    assert.deepEqual(await kids(), [next]);
  });
});

// ----------------------------------------------------------------------------
// 自社のサービスのログイン
// ----------------------------------------------------------------------------
describe("自社のサービスのログイン", () => {
  it("同意画面を出さず, state と iss を付けて戻す", async () => {
    const { cookie } = await member();
    const url = await location(
      { client_id: "soko", redirect_uri: SOKO_CALLBACK, scope: LOGIN_SCOPE },
      cookie,
    );
    assert.equal(url.origin + url.pathname, SOKO_CALLBACK);
    assert.deepEqual([...url.searchParams.keys()], ["code", "state", "iss"]);
    assert.equal(url.searchParams.get("state"), "s");
    assert.equal(url.searchParams.get("iss"), issuer());
  });

  it("10 分を過ぎたセッションでも, 再認証を求めない", async () => {
    const { cookie } = await member();
    await makeStale();
    assert.ok(await sokoCode(cookie));
  });

  it("resource がなければ, アクセストークンは opaque で, ハッシュだけを保存する", async () => {
    const { userId, cookie } = await member();
    const tokens = await loginSoko(cookie);
    assert.equal(tokens.token_type, "Bearer");
    assert.equal(tokens.expires_in, HOUR);
    assert.equal(tokens.scope, LOGIN_SCOPE);
    assert.equal(tokens.access_token.split(".").length, 1);
    for (const [table, token, ttl] of [
      ["oauthAccessToken", tokens.access_token, HOUR],
      ["oauthRefreshToken", tokens.refresh_token, 30 * DAY],
    ] as const) {
      const row = await sql(
        `SELECT userId, scopes, resources, (expiresAt - createdAt) / 1000 AS ttl FROM ${table} WHERE token = ?`,
        sha256(token).toString("base64url"),
      ).first();
      assert.deepEqual(row, {
        userId,
        // 配列は, JSON の文字列をさらに JSON の文字列にした形で入る
        scopes: JSON.stringify(JSON.stringify(LOGIN_SCOPE.split(" "))),
        resources: null,
        ttl,
      });
    }
  });

  it("ID トークンと UserInfo のクレーム", async () => {
    const { userId, cookie } = await member();
    const tokens = await loginSoko(cookie);
    const { payload, protectedHeader } = await verify(tokens.id_token);
    assert.equal(protectedHeader.alg, "EdDSA");
    const { iat, exp, auth_time, at_hash, joined_at, ...claims } = payload;
    assert.equal((exp ?? 0) - (iat ?? 0), 10 * HOUR);
    assert.equal(typeof auth_time, "number");
    assert.equal(typeof at_hash, "string");
    assert.ok(!Number.isNaN(Date.parse(String(joined_at))));
    const profile = { sub: userId, name: "テスト", picture: null, color: null };
    assert.deepEqual(claims, {
      ...profile,
      iss: issuer(),
      aud: "soko",
      nonce: "n",
      acr: "0",
      sid: await sessionIdOf(userId),
    });

    const userInfo = await app.fetch("/api/auth/oauth2/userinfo", {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    assert.deepEqual(await userInfo.json(), { ...profile, joined_at });
  });

  it("resource と openid を要求すると, アクセストークンは JWT で, aud は Resource と UserInfo の配列", async () => {
    const { userId, cookie } = await member();
    const resource = accountApi();
    const scope = `${LOGIN_SCOPE} account`;
    const code = await sokoCode(cookie, { scope, resource });
    const tokens = await jsonOf<Tokens>(await exchangeSoko(code, { resource }));
    const { payload, protectedHeader } = await verify(tokens.access_token);
    assert.equal(protectedHeader.typ, "at+jwt");
    const { iat, exp, jti, joined_at, ...claims } = payload;
    assert.equal((exp ?? 0) - (iat ?? 0), HOUR);
    assert.equal(typeof jti, "string");
    assert.equal(typeof joined_at, "string");
    assert.deepEqual(claims, {
      iss: issuer(),
      sub: userId,
      aud: [resource, `${issuer()}/oauth2/userinfo`],
      client_id: "soko",
      azp: "soko",
      scope,
      sid: await sessionIdOf(userId),
    });
    // JWT は保存しない
    assert.equal(await count("oauthAccessToken"), 0);
    const api = await app.fetch("/api/account/connections", {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    assert.equal(api.status, 200);
  });
});

// ----------------------------------------------------------------------------
// 認可の要求の検証
// ----------------------------------------------------------------------------
describe("正しくない認可の要求", () => {
  const request = {
    client_id: "soko",
    redirect_uri: SOKO_CALLBACK,
    scope: "openid",
  };

  it("戻り先かクライアントが正しくなければ, 戻り先へ返さず id のエラー画面へ送る", async () => {
    const { cookie } = await member();
    for (const [params, error] of [
      [{ redirect_uri: "https://evil.example/" }, "invalid_redirect"],
      [{ redirect_uri: `${SOKO_CALLBACK}/x` }, "invalid_redirect"],
      [{ client_id: "unknown" }, "invalid_client"],
    ] as const) {
      const url = await location({ ...request, ...params }, cookie);
      assert.equal(url.origin + url.pathname, `${issuer()}/error`);
      assert.equal(url.searchParams.get("error"), error);
    }
  });

  it("ほかの誤りは, state と iss を付けて戻り先へ返す", async () => {
    const { cookie } = await member();
    const cases: [Record<string, string>, string, string][] = [
      [{ code_challenge_method: "plain" }, "invalid_request", cookie],
      [{ scope: "openid soko:read" }, "invalid_scope", cookie],
      [{ resource: "https://unknown.example/" }, "invalid_target", cookie],
      // 登録で結び付けていないリソース
      [{ resource: SOKO_MCP }, "invalid_target", cookie],
      [{ prompt: "none" }, "login_required", ""],
    ];
    for (const [params, error, as] of cases) {
      const url = await location({ ...request, ...params }, as);
      assert.equal(url.origin + url.pathname, SOKO_CALLBACK);
      assert.equal(url.searchParams.get("error"), error);
      assert.equal(url.searchParams.get("state"), "s");
      assert.equal(url.searchParams.get("iss"), issuer());
    }
  });

  it("PKCE は省略できない", async () => {
    const { cookie } = await member();
    const url = new URL(authorizeUrl(request), app.url);
    url.searchParams.delete("code_challenge");
    url.searchParams.delete("code_challenge_method");
    const res = await get(url.pathname + url.search, cookie);
    assert.match(
      res.headers.get("location") ?? "",
      /^https:\/\/soko\.nw-union\.net\/auth\/callback\?error=invalid_request&/,
    );
  });

  it("ログインしていなければログイン画面へ, パスキーがなければ /welcome へ送る", async () => {
    assert.equal((await location(request, "")).pathname, "/login");
    const { cookie } = await signUp();
    assert.equal((await location(request, cookie)).pathname, "/welcome");
  });
});

// ----------------------------------------------------------------------------
// トークンのエンドポイント
// ----------------------------------------------------------------------------
describe("認可コードの交換", () => {
  it("client_secret が違えば 401. code_verifier か redirect_uri が違えば断る", async () => {
    const { cookie } = await member();
    const wrongSecret = await form(
      "token",
      { grant_type: "refresh_token", refresh_token: "x" },
      basic("wrong"),
    );
    assert.match(wrongSecret.headers.get("www-authenticate") ?? "", /^Basic /);
    await assertOAuthError(wrongSecret, 401, "invalid_client");

    const wrong: Record<string, string>[] = [
      { code_verifier: "w".repeat(50) },
      { redirect_uri: "https://soko.nw-union.net/other" },
    ];
    const answers: unknown[] = [];
    for (const extra of wrong) {
      const res = await exchangeSoko(await sokoCode(cookie), extra);
      const { error } = await jsonOf<{ error: string }>(res);
      answers.push([res.status, error]);
    }
    assert.deepEqual(answers, [
      [400, "invalid_grant"],
      [400, "invalid_grant"],
    ]);
    assert.equal(await count("oauthRefreshToken"), 0);
  });

  it("コードを 2 回使うと断り, そのコードで出したトークンも消す", async () => {
    const { cookie } = await member();
    const other = await loginSoko(cookie);
    const code = await sokoCode(cookie);
    assert.equal((await exchangeSoko(code)).status, 200);
    assert.equal(await count("oauthRefreshToken"), 2);

    await assertOAuthError(await exchangeSoko(code), 400, "invalid_grant");
    assert.equal(await count("oauthRefreshToken"), 1);
    assert.equal(await count("oauthAccessToken"), 1);
    // 別のコードで出したトークンは残る
    assert.equal((await refreshSoko(other.refresh_token)).status, 200);
  });

  it("コードの期限は 10 分", async () => {
    const { cookie } = await member();
    await sokoCode(cookie);
    const row = await sql(
      "SELECT expiresAt - createdAt AS ttl FROM verification ORDER BY createdAt DESC",
    ).first<{ ttl: number }>();
    assert.ok(Math.abs((row?.ttl ?? 0) - 600_000) <= 1000, String(row?.ttl));
  });
});

describe("リフレッシュトークン", () => {
  it("使うたびに作り直し, ID トークンも出す", async () => {
    const { cookie } = await member();
    const first = await loginSoko(cookie);
    const res = await refreshSoko(first.refresh_token);
    assert.equal(res.status, 200);
    const second = await jsonOf<Required<Tokens>>(res);
    assert.notEqual(second.refresh_token, first.refresh_token);
    assert.equal(second.scope, LOGIN_SCOPE);
    const [before, after] = [first, second].map((t) => decodeJwt(t.id_token));
    assert.equal(after?.sub, before?.sub);
    assert.equal(after?.sid, before?.sid);
    assert.equal(after?.auth_time, before?.auth_time);
    // 使ったものは, 再利用を見つけるために残す
    assert.equal(
      await count(
        "oauthRefreshToken WHERE token = ? AND revoked IS NOT NULL",
        sha256(first.refresh_token).toString("base64url"),
      ),
      1,
    );
  });

  it("使用済みのものを使うと, 同じ人・同じクライアントのものを, 別のログインの分まですべて消す", async () => {
    const a = await member();
    const b = await member();
    const first = await loginSoko(a.cookie);
    const separate = await loginSoko(a.cookie);
    const others = await loginSoko(b.cookie);
    const second = await jsonOf<Required<Tokens>>(
      await refreshSoko(first.refresh_token),
    );

    // 猶予は 0 秒
    await assertOAuthError(
      await refreshSoko(first.refresh_token),
      400,
      "invalid_grant",
    );
    for (const token of [second.refresh_token, separate.refresh_token])
      await assertOAuthError(await refreshSoko(token), 400, "invalid_grant");
    assert.equal((await refreshSoko(others.refresh_token)).status, 200);
  });

  it("スコープは広げられない", async () => {
    const { cookie } = await member();
    const { refresh_token } = await loginSoko(cookie);
    await assertOAuthError(
      await refreshSoko(refresh_token, { scope: `${LOGIN_SCOPE} account` }),
      400,
      "invalid_scope",
    );
  });

  it("失効（/oauth2/revoke）させると使えない", async () => {
    const { cookie } = await member();
    const { refresh_token } = await loginSoko(cookie);
    const revoked = await form("revoke", { token: refresh_token }, basic());
    assert.equal(revoked.status, 200);
    await revoked.text();
    await assertOAuthError(
      await refreshSoko(refresh_token),
      400,
      "invalid_grant",
    );
  });
});

// ----------------------------------------------------------------------------
// 外部のアプリ（MCP のクライアント）
// ----------------------------------------------------------------------------
describe("外部のアプリの登録（DCR）", () => {
  it("省略した項目の既定値", async () => {
    const res = await register();
    assert.equal(res.status, 201);
    const client = await jsonOf<Record<string, unknown>>(res);
    assert.equal(client.token_endpoint_auth_method, "client_secret_basic");
    assert.equal(typeof client.client_secret, "string");
    // refresh_token は, 登録で求めなければ付かない
    assert.deepEqual(client.grant_types, ["authorization_code"]);
    assert.deepEqual(client.response_types, ["code"]);
    assert.deepEqual(client.resources, [SOKO_MCP, WORKFLOWZ_MCP]);
    assert.equal(
      client.scope,
      "soko:read soko:write soko:admin workflowz:read workflowz:write offline_access",
    );
  });

  it("client_secret_post と none も登録できる. none には秘密を出さない", async () => {
    for (const method of ["client_secret_post", "none"]) {
      const client = await jsonOf<Record<string, unknown>>(
        await register({ token_endpoint_auth_method: method }),
      );
      assert.equal(client.token_endpoint_auth_method, method);
      assert.equal("client_secret" in client, method !== "none");
    }
  });

  it("同意の省略・内部のスコープ・許可していない戻り先は使えない", async () => {
    const none = { token_endpoint_auth_method: "none" };
    await assertOAuthError(
      await register({ ...none, skip_consent: true }),
      400,
      "invalid_client_metadata",
    );
    for (const scope of ["openid", "account"])
      await assertOAuthError(
        await register({ ...none, scope }),
        400,
        "invalid_scope",
      );

    // 登録はできても, 許可リストにない戻り先へは返さない
    const redirect_uri = "https://evil.example/cb";
    const { client_id } = await jsonOf<{ client_id: string }>(
      await register({
        ...none,
        application_type: "web",
        redirect_uris: [redirect_uri],
      }),
    );
    const { cookie } = await member();
    const url = await location(
      { client_id, redirect_uri, scope: "soko:read", resource: SOKO_MCP },
      cookie,
    );
    assert.equal(url.origin, app.url.origin);
    assert.equal(url.searchParams.get("error"), "invalid_redirect");
  });

  it("Gemini は sandbox・test の戻り先もまとめて登録するが, 返すのは本番のホストだけ", async () => {
    const redirect_uris = ["", "-sandbox", "-test"].flatMap((env) =>
      ["r", "a"].map(
        (path) =>
          `https://oauth-redirect${env}.googleusercontent.com/${path}/user_bound_custom-mcp-123-workflowz`,
      ),
    );
    const res = await register({
      client_name: "Gemini",
      application_type: "web",
      token_endpoint_auth_method: "client_secret_basic",
      grant_types: ["authorization_code", "refresh_token"],
      redirect_uris,
    });
    assert.equal(res.status, 201);
    const { client_id } = await jsonOf<{ client_id: string }>(res);
    const { cookie } = await member();
    const authorize = (redirect_uri: string) =>
      location(
        {
          client_id,
          redirect_uri,
          scope: "workflowz:read offline_access",
          resource: WORKFLOWZ_MCP,
        },
        cookie,
      );
    for (const uri of redirect_uris) {
      const url = await authorize(uri);
      if (uri.startsWith("https://oauth-redirect.googleusercontent.com/"))
        assert.equal(url.pathname, "/oauth/consent");
      else assert.equal(url.searchParams.get("error"), "invalid_redirect");
    }
  });
});

describe("private_key_jwt", () => {
  it("この方式では登録できない. 鍵を差し替える API も閉じている", async () => {
    const { publicKey } = await generateKeyPair("ES256");
    const jwk = { ...(await exportJWK(publicKey)), alg: "ES256", kid: "k" };
    await assertOAuthError(
      await register({
        token_endpoint_auth_method: "private_key_jwt",
        jwks: { keys: [jwk] },
      }),
      400,
      "invalid_client_metadata",
    );
    assert.equal(await count("oauthClient WHERE clientId <> 'soko'"), 0);
    const rotate = await post("/api/auth/oauth2/client/rotate-keys", {});
    assert.equal(rotate.status, 404);
  });
});

describe("外部のアプリのトークン", () => {
  it("MCP のアクセストークンは JWT で, joined_at を含む. ID トークンは出さない", async () => {
    const { userId, cookie } = await member();
    const { clientId, tokens } = await connectApp(cookie);
    assert.equal(tokens.id_token, undefined);
    const { payload, protectedHeader } = await verify(tokens.access_token);
    assert.equal(protectedHeader.typ, "at+jwt");
    const { iat, exp, jti, joined_at, ...claims } = payload;
    assert.equal((exp ?? 0) - (iat ?? 0), HOUR);
    assert.equal(typeof jti, "string");
    assert.ok(!Number.isNaN(Date.parse(String(joined_at))));
    assert.deepEqual(claims, {
      iss: issuer(),
      sub: userId,
      aud: SOKO_MCP,
      client_id: clientId,
      azp: clientId,
      scope: "soko:read offline_access",
      sid: await sessionIdOf(userId),
    });
  });

  it("ログアウトしても更新できる（自社のサービスの分は消える）", async () => {
    const { cookie } = await member();
    const soko = await loginSoko(cookie);
    const { tokens, refresh } = await connectApp(cookie);
    await (await post("/api/auth/sign-out", {}, cookie)).text();

    await assertOAuthError(
      await refreshSoko(soko.refresh_token),
      400,
      "invalid_grant",
    );
    const res = await refresh(tokens.refresh_token, { resource: SOKO_MCP });
    assert.equal(res.status, 200);
    const renewed = await jsonOf<Tokens>(res);
    // 結び付くセッションがないので sid は入らない. joined_at は入る
    const claims = decodeJwt(renewed.access_token);
    assert.equal(claims.sid, undefined);
    assert.equal(typeof claims.joined_at, "string");
  });

  it("更新のときに, 別のリソースのトークンは出さない", async () => {
    const { cookie } = await member();
    const { tokens, refresh } = await connectApp(cookie);
    await assertOAuthError(
      await refresh(tokens.refresh_token, { resource: WORKFLOWZ_MCP }),
      400,
      "invalid_target",
    );
  });

  it("接続を解除すると更新できない. 自社のサービスの分は残る", async () => {
    const { cookie } = await member();
    const soko = await loginSoko(cookie);
    const { clientId, tokens, refresh } = await connectApp(cookie);
    const res = await app.fetch(`/api/account/connections/${clientId}`, {
      method: "DELETE",
      headers: { cookie, origin: app.url.origin },
    });
    assert.ok(res.ok, String(res.status));
    await res.text();
    await assertOAuthError(
      await refresh(tokens.refresh_token),
      400,
      "invalid_grant",
    );
    assert.equal((await refreshSoko(soko.refresh_token)).status, 200);
  });
});

// ----------------------------------------------------------------------------
// RP からのログアウト
// ----------------------------------------------------------------------------
describe("ログアウト（/oauth2/end-session）", () => {
  const endSession = (params: Record<string, string>, cookie: string) =>
    app.fetch(`/api/auth/oauth2/end-session?${new URLSearchParams(params)}`, {
      redirect: "manual",
      headers: {
        cookie,
        accept: "text/html",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
      },
    });
  const back = { post_logout_redirect_uri: SOKO_HOME, state: "q" };
  const assertConfirmation = async (res: Response) => {
    assert.equal(res.status, 200);
    assert.match(await res.text(), /data-oidc-logout-confirmation/);
  };

  it("自分のセッションの id_token_hint なら, 確認なしにログアウトして戻す", async () => {
    const { cookie } = await member();
    const { id_token } = await loginSoko(cookie);
    const res = await endSession({ id_token_hint: id_token, ...back }, cookie);
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), `${SOKO_HOME}?state=q`);
    assert.equal(await count("session"), 0);
    assert.equal(await count("oauthRefreshToken"), 0);
  });

  it("登録していない戻り先へは送らない（ログアウトはする）", async () => {
    const { cookie } = await member();
    const { id_token } = await loginSoko(cookie);
    const res = await endSession(
      {
        id_token_hint: id_token,
        post_logout_redirect_uri: "https://evil.example/",
      },
      cookie,
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("location"), null);
    assert.equal(await count("session"), 0);
  });

  it("hint がない・検証できない・別のセッションのものなら, 確認画面を出してログアウトしない", async () => {
    const a = await member();
    const b = await member();
    const { id_token } = await loginSoko(a.cookie);
    const [header, payload] = id_token.split(".");
    const forged = `${header}.${payload}.${"A".repeat(86)}`;
    await assertConfirmation(await endSession({}, a.cookie));
    await assertConfirmation(
      await endSession({ id_token_hint: forged, ...back }, a.cookie),
    );
    await assertConfirmation(
      await endSession({ id_token_hint: id_token, ...back }, b.cookie),
    );
    assert.equal(await count("session"), 2);
  });

  it("確認画面で進めると, ログアウトして戻す", async () => {
    const { cookie } = await member();
    const page = await endSession({ client_id: "soko", ...back }, cookie);
    const confirmation = page.headers
      .getSetCookie()
      .map((c) => c.split(";")[0] ?? "")
      .filter((c) => c.includes("oauth_logout_confirmation="))
      .join("; ");
    await assertConfirmation(page);
    const res = await app.fetch("/api/auth/oauth2/end-session/confirm", {
      method: "POST",
      redirect: "manual",
      headers: {
        cookie: `${cookie}; ${confirmation}`,
        origin: app.url.origin,
        accept: "text/html",
        "content-type": "application/x-www-form-urlencoded",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
        "sec-fetch-site": "same-origin",
      },
      body: "action=confirm",
    });
    assert.equal(res.status, 302, await res.text());
    assert.equal(res.headers.get("location"), `${SOKO_HOME}?state=q`);
    assert.equal(await count("session"), 0);
  });

  it("期限の切れた ID トークンでも, 署名が正しければ受け付ける", async () => {
    const { userId, cookie } = await member();
    await loginSoko(cookie); // 署名の鍵を作らせる
    // 秘密鍵は暗号化されていて使えないので, 検証用の鍵を 1 つ足して, 期限切れのトークンを作る
    const { publicKey, privateKey } = await generateKeyPair("EdDSA", {
      extractable: true,
    });
    const kid = randomUUID();
    await sql(
      "INSERT INTO jwks (id, publicKey, privateKey, createdAt, alg, crv) VALUES (?, ?, '', 0, 'EdDSA', 'Ed25519')",
      kid,
      JSON.stringify(await exportJWK(publicKey)),
    ).run();
    const expired = await new SignJWT({ sid: await sessionIdOf(userId) })
      .setProtectedHeader({ alg: "EdDSA", kid })
      .setIssuer(issuer())
      .setAudience("soko")
      .setSubject(userId)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 2 * DAY)
      .setExpirationTime(Math.floor(Date.now() / 1000) - DAY)
      .sign(privateKey);
    const res = await endSession({ id_token_hint: expired, ...back }, cookie);
    assert.equal(res.status, 302);
    assert.equal(await count("session"), 0);
  });
});

// ----------------------------------------------------------------------------
// セッション
// ----------------------------------------------------------------------------
describe("セッション", () => {
  const remaining = async () =>
    ((await sql("SELECT expiresAt FROM session").first<{ expiresAt: number }>())
      ?.expiresAt ?? 0) - Date.now();
  const setRemaining = (ms: number) =>
    sql("UPDATE session SET expiresAt = ?", Date.now() + ms).run();
  const near = (actual: number, expected: number) =>
    assert.ok(Math.abs(actual - expected) < 60_000, `${actual} ≠ ${expected}`);

  it("期限は 7 日. 前の延長から 1 日を過ぎて使うと 7 日に延びる", async () => {
    const { cookie } = await member();
    const day = DAY * 1000;
    near(await remaining(), 7 * day);

    await setRemaining(6.1 * day);
    await (await get("/api/auth/get-session", cookie)).text();
    near(await remaining(), 6.1 * day);

    await setRemaining(5.9 * day);
    await (await get("/api/auth/get-session", cookie)).text();
    near(await remaining(), 7 * day);
  });

  it("Cookie は HttpOnly・SameSite=Lax・Path=/ で, Domain を付けない", async () => {
    const { device } = await member();
    const res = await device.signIn();
    assert.ok(sessionCookie(res));
    const cookie = res.headers
      .getSetCookie()
      .find((c) => c.includes("session_token="));
    assert.match(cookie ?? "", /; Max-Age=604800;/);
    for (const attribute of [/; HttpOnly/, /; SameSite=Lax/, /; Path=\/(;|$)/])
      assert.match(cookie ?? "", attribute);
    assert.doesNotMatch(cookie ?? "", /Domain=/i);
  });
});

// ----------------------------------------------------------------------------
// レート制限（/oauth2/token は auth.e2e.ts）
// ----------------------------------------------------------------------------
describe("レート制限", () => {
  const limits: [string, number, () => Promise<Response>][] = [
    ["/oauth2/register", 10, () => register()],
    ["/sign-up/email", 10, () => post("/api/auth/sign-up/email", {})],
    [
      "/passkey/generate-authenticate-options",
      20,
      () => get("/api/auth/passkey/generate-authenticate-options"),
    ],
    [
      "/passkey/verify-authentication",
      10,
      () => post("/api/auth/passkey/verify-authentication", {}),
    ],
    // ここから下は auth.ts で指定していない, better-auth の既定値
    ["/oauth2/authorize", 30, () => get("/api/auth/oauth2/authorize")],
    ["/oauth2/revoke", 30, () => form("revoke", {})],
    ["/oauth2/userinfo", 60, () => get("/api/auth/oauth2/userinfo")],
    ["/oauth2/introspect", 100, () => form("introspect", {})],
    ["/get-session（ほかのすべて）", 100, () => get("/api/auth/get-session")],
  ];
  for (const [path, max, request] of limits)
    it(`${path} は続けて ${max} 回まで`, async () => {
      for (let i = 0; i <= max; i++) {
        const res = await request();
        await res.text();
        assert.equal(res.status === 429, i === max, `${i + 1} 回目`);
      }
    });
});
