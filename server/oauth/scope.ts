// OAuth / OIDC のスコープと、リソース（RFC 8707）の URL。
// net は 2 種類のクライアントにトークンを出す:
//   - 自社のサービス（soko など）: OIDC でログインする（openid profile offline_access）。同意画面は出さない（skip_consent）。
//     あわせて net のアカウントの API（/api/account。scope account）を呼ぶトークンも受け取る
//   - 外部のアプリ（MCP のクライアント）: soko の /api/mcp を使う（MCP のスコープ）。自分でクライアントを登録する（DCR）
// auth.ts（Void の CLI から Node で読まれる）からも使うので、Vite や Void のものを import しない

/** soko の MCP のツールの権限。同意画面では videos:read だけを既定でオンにする（src/lib/client/oauth-scopes.ts） */
export const MCP_SCOPES = [
  // 動画・プレイリスト・概要欄・自分の未視聴の本数を読む
  "videos:read",
  // 自分の視聴記録を付ける・外す
  "watches:write",
  // 同期するプレイリストを足す（全員のホームに影響する）
  "playlists:write",
  // 差分の同期を今すぐ実行する（全員に通知が飛ぶ・YouTube の割り当てを使う）
  "sync:run",
] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

/** リフレッシュトークンを出すためのスコープ（OIDC の offline_access） */
export const OFFLINE_ACCESS = "offline_access";

/** 自社のサービスがログインに使うスコープ（OIDC） */
export const OIDC_SCOPES = ["openid", "profile"] as const;

/** net のアカウントの API（/api/account）を呼ぶスコープ。自社のサービスだけが使える（docs/design/split-from-soko.md の 4.6） */
export const ACCOUNT_SCOPE = "account";

/** 認可サーバーが扱うスコープのすべて */
export const OAUTH_SCOPES = [
  ...OIDC_SCOPES,
  OFFLINE_ACCESS,
  ACCOUNT_SCOPE,
  ...MCP_SCOPES,
];

/**
 * 自社のサービス（soko など）のクライアントに許すスコープ。オフラインのリフレッシュトークンで、ページを開いたときにプロフィールを取り直す。
 * account はアカウントの API のリソース（accountResource）と一緒に要求する
 */
export const FIRST_PARTY_SCOPES = [
  ...OIDC_SCOPES,
  OFFLINE_ACCESS,
  ACCOUNT_SCOPE,
] as const;
export const FIRST_PARTY_SCOPE = FIRST_PARTY_SCOPES.join(" ");

/** 外部のアプリが自分で登録する（DCR）ときに使えるスコープ。OIDC のログインには使わせない */
export const DCR_SCOPES = [...MCP_SCOPES, OFFLINE_ACCESS];

/** 同意画面で、要求されていても既定でチェックを外すスコープ（書き込み） */
export const WRITE_SCOPES: readonly McpScope[] = [
  "watches:write",
  "playlists:write",
  "sync:run",
];

/** soko の MCP のエンドポイントのパス */
export const MCP_PATH = "/api/mcp";
/** net のアカウントの API のパス */
export const ACCOUNT_PATH = "/api/account";
/** better-auth のパス（Void の既定）。OAuth の発行者（iss）は origin + これ */
export const AUTH_PATH = "/api/auth";

/** soko の origin から、MCP のリソース（トークンの aud）の URL を作る */
export const mcpResource = (sokoOrigin: string) => `${sokoOrigin}${MCP_PATH}`;
/** net の origin から、アカウントの API のリソース（トークンの aud）の URL を作る */
export const accountResource = (enOrigin: string) =>
  `${enOrigin}${ACCOUNT_PATH}`;
/** origin から、OAuth の発行者（iss）を作る */
export const oauthIssuer = (origin: string) => `${origin}${AUTH_PATH}`;

/**
 * 環境変数の origin（例: https://soko.nw-union.net）を正規化する. URL でなければ null
 */
export const normalizeOrigin = (raw: string | undefined): string | null => {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.origin
      : null;
  } catch {
    return null;
  }
};
