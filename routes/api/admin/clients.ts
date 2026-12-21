import { defineHandler } from "void";
import { getSession } from "void/auth";
import { env } from "void/env";
import {
  ADMIN_TOKEN_HEADER,
  type AdminDenyReason,
  checkAdminRequest,
  parseAdminUserIds,
} from "../../../server/http/admin-token.ts";
import { voidAuth } from "../../../server/http/void-auth.ts";
import { isAllowedRedirectUri } from "../../../server/oauth/redirect.ts";
import {
  accountResource,
  FIRST_PARTY_SCOPE,
  normalizeOrigin,
} from "../../../server/oauth/scope.ts";

// 自社のサービス（soko など）を OIDC のクライアントとして登録する管理用の API（docs/design/split-from-soko.md の 7.0）。
// 画面は pages/admin/clients.svelte。管理者（ADMIN_USER_IDS）がパスキーでログインし直したうえで、ADMIN_TOKEN を Bearer で付けて呼ぶ
// （better-auth の登録にはログインしたセッションが必要なため。クライアントは登録した人ではなく NWU のものになる: auth.ts の clientReference）。
// ADMIN_TOKEN か ADMIN_USER_IDS が無い環境では、この API は無いものとして 404 を返す。返り値の client_secret は、このときにしか見られない

const readToken = (header: string | undefined): string | null => {
  const m = /^Bearer\s+(.+)$/i.exec(header ?? "");
  return m?.[1]?.trim() || null;
};

type Input = {
  client_name: string;
  redirect_uris: string[];
  post_logout_redirect_uris: string[];
  events_uri: string | null;
};

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

const isHttpsUrl = (v: string): boolean => {
  try {
    const u = new URL(v);
    return (
      u.protocol === "https:" ||
      (u.protocol === "http:" &&
        (u.hostname === "localhost" || u.hostname === "127.0.0.1"))
    );
  } catch {
    return false;
  }
};

const parseInput = (
  body: unknown,
  firstPartyOrigins: readonly string[],
): Input | string => {
  if (typeof body !== "object" || body === null)
    return "JSON のオブジェクトを送ってください";
  const b = body as Record<string, unknown>;
  if (typeof b.client_name !== "string" || b.client_name.trim() === "")
    return "client_name は必須です";
  if (!isStringArray(b.redirect_uris) || b.redirect_uris.length === 0)
    return "redirect_uris は 1 つ以上の URL の配列です";
  // 登録できても authorize で弾かれる（auth.ts の validateRedirectUri）。登録の時点で分かるようにする
  if (
    !b.redirect_uris.every((uri) =>
      isAllowedRedirectUri(uri, firstPartyOrigins),
    )
  )
    return "redirect_uris は SOKO_ORIGIN など自社のサービスの URL にしてください";
  const logout = b.post_logout_redirect_uris ?? [];
  if (!isStringArray(logout) || !logout.every(isHttpsUrl))
    return "post_logout_redirect_uris は https の URL の配列です";
  const events = b.events_uri ?? null;
  if (events !== null && (typeof events !== "string" || !isHttpsUrl(events)))
    return "events_uri は https の URL です";
  return {
    client_name: b.client_name.trim(),
    redirect_uris: b.redirect_uris,
    post_logout_redirect_uris: logout,
    events_uri: events,
  };
};

const DENY: Record<
  Exclude<AdminDenyReason, "disabled">,
  { status: 401 | 403; message: string }
> = {
  invalid_token: { status: 401, message: "ADMIN_TOKEN が違います" },
  not_logged_in: {
    status: 401,
    message: "net にログインしてから登録してください",
  },
  not_admin: { status: 403, message: "このアカウントは管理者ではありません" },
  session_not_fresh: {
    status: 403,
    message: "パスキーでログインし直してから登録してください",
  },
};

export const POST = defineHandler(async (c) => {
  const expected = env.ADMIN_TOKEN;
  // auth.ts の clientPrivileges と同じ確認を先にして、断る理由を画面に返す
  const session = getSession();
  const deny = checkAdminRequest({
    token: readToken(c.req.header("Authorization")),
    expectedToken: expected,
    adminUserIds: parseAdminUserIds(env.ADMIN_USER_IDS),
    userId: session?.user.id,
    sessionCreatedAt: session?.session.createdAt,
    now: new Date(),
  });
  if (deny === "disabled" || !expected) return c.notFound();
  if (deny) {
    const { status, message } = DENY[deny];
    return c.json(
      { error: status === 401 ? "unauthorized" : "forbidden", message },
      status,
    );
  }

  const sokoOrigin = normalizeOrigin(env.SOKO_ORIGIN);
  const input = parseInput(
    await c.req.json().catch(() => null),
    sokoOrigin ? [sokoOrigin] : [],
  );
  if (typeof input === "string")
    return c.json({ error: "invalid_request", message: input }, 400);

  const auth = voidAuth(c);
  // ログインのセッション（Cookie）と、管理用のトークン（auth.ts の clientPrivileges が確かめる）を渡す
  const headers = new Headers(c.req.raw.headers);
  headers.set(ADMIN_TOKEN_HEADER, expected);
  try {
    const client = await auth.api.adminCreateOAuthClient({
      headers,
      body: {
        client_name: input.client_name,
        redirect_uris: input.redirect_uris,
        // 空の配列は better-auth が受け付けないので、無ければ付けない
        ...(input.post_logout_redirect_uris.length > 0
          ? { post_logout_redirect_uris: input.post_logout_redirect_uris }
          : {}),
        // 自社のサービスなので同意画面を出さない。この印でイベントの送り先にもなる（adapter/drizzle/outbox.ts）
        skip_consent: true,
        enable_end_session: true,
        require_pkce: true,
        token_endpoint_auth_method: "client_secret_basic",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope: FIRST_PARTY_SCOPE,
        // アカウントの API（4.6）のトークンを要求できるようにする
        resources: [accountResource(new URL(c.req.url).origin)],
        metadata: input.events_uri
          ? { events_uri: input.events_uri }
          : undefined,
      },
    });
    return c.json(client, 201);
  } catch (e) {
    // better-auth が断ったもの（リダイレクト先の形など）は、その理由を返す
    // better-auth の入力の検証のエラー（InternalAPIError）は APIError のインスタンスではないので、形で見分ける
    const status = (e as { statusCode?: unknown } | null)?.statusCode;
    if (typeof status === "number" && status >= 400 && status < 500) {
      const body = (
        e as { body?: { error_description?: string; message?: string } }
      ).body;
      return c.json(
        {
          error: "invalid_request",
          message:
            body?.error_description ?? body?.message ?? "登録できませんでした",
        },
        status as 400,
      );
    }
    throw e;
  }
});
