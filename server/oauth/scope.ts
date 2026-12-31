// OAuth / OIDC のスコープと、リソース（RFC 8707）の URL。
// id は 2 種類のクライアントにトークンを出す:
//   - 自社のサービス（soko など）: OIDC でログインする（openid profile offline_access）。同意画面は出さない（skip_consent）。
//     あわせて id のアカウントの API（/api/account。scope account）を呼ぶトークンも受け取る
//   - 外部のアプリ（MCP のクライアント）: soko・WorkFlowz の /api/mcp を使う（MCP のスコープ）。自分でクライアントを登録する（DCR）
// auth.ts（Void の CLI から Node で読まれる）からも使うので、Vite や Void のものを import しない

/**
 * soko の MCP のツールの権限。名前は「サービス名:read / write / admin」にそろえる。
 * 同意画面では soko:read だけを既定でオンにする（src/lib/client/oauth-scopes.ts）
 */
export const SOKO_MCP_SCOPES = [
  // 動画・プレイリスト・概要欄・自分の未視聴の本数を読む
  "soko:read",
  // 自分のこと（視聴記録）を書く
  "soko:write",
  // 全員に影響すること（同期するプレイリストを足す・新着の取り込みを今すぐ実行する）
  "soko:admin",
] as const;

/**
 * WorkFlowz（workflowz.nw-union.net）の MCP のツールの権限。
 * 同意画面では workflowz:read だけを既定でオンにする（src/lib/client/oauth-scopes.ts）
 */
export const WORKFLOWZ_MCP_SCOPES = [
  // 日記・ノード・タグ・被リンクを読む
  "workflowz:read",
  // 日記に書き足す・ノードを作る・書き換える・完了にする・コメントする（消す・動かすはできない）
  "workflowz:write",
] as const;

/** MCP のスコープのすべて（サービスごとのものを足したもの） */
export const MCP_SCOPES = [
  ...SOKO_MCP_SCOPES,
  ...WORKFLOWZ_MCP_SCOPES,
] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

/** リフレッシュトークンを出すためのスコープ（OIDC の offline_access） */
export const OFFLINE_ACCESS = "offline_access";

/** 自社のサービスがログインに使うスコープ（OIDC） */
export const OIDC_SCOPES = ["openid", "profile"] as const;

/** id のアカウントの API（/api/account）を呼ぶスコープ。自社のサービスだけが使える（docs/design/split-from-soko.md の 4.6） */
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

/**
 * トークンのエンドポイントで使えるクライアントの認証方式. 自社のサービスは client_secret_basic, 外部のアプリは登録（DCR）のときに選ぶ.
 * better-auth は private_key_jwt にも対応しているが, 使うクライアントがないので使わせない（auth.ts）
 */
export const CLIENT_AUTH_METHODS = [
  "none",
  "client_secret_basic",
  "client_secret_post",
] as const;

/**
 * 外部のアプリからの認可の要求か. 自社のサービスは OIDC でログインするので必ず openid を要求し, 外部のアプリは openid を登録できない（DCR_SCOPES）.
 * openid がなければ外部のアプリとみなす（見分けられないものは, 本人確認をする側に倒す）
 */
export const isExternalAppRequest = (scopes: readonly string[]): boolean =>
  !scopes.includes("openid");

/** MCP のエンドポイントのパス（soko・WorkFlowz で同じ） */
export const MCP_PATH = "/api/mcp";
/** id のアカウントの API のパス */
export const ACCOUNT_PATH = "/api/account";
/** better-auth のパス（Void の既定）。OAuth の発行者（iss）は origin + これ */
export const AUTH_PATH = "/api/auth";

/** soko の origin から、MCP のリソース（トークンの aud）の URL を作る */
export const mcpResource = (sokoOrigin: string) => `${sokoOrigin}${MCP_PATH}`;
/**
 * soko の MCP のリソース（外部のアプリのトークンの aud）。MCP のスコープ（SOKO_MCP_SCOPES）と同じく、soko の API の決まりとしてコードに書く。
 * ログインの戻り先など、自社のサービスとしての soko は DB（oauthClient。scripts/register-client.mjs）にある
 */
export const SOKO_MCP_RESOURCE = mcpResource("https://soko.nw-union.net");
/** WorkFlowz の MCP のリソース（外部のアプリのトークンの aud）。soko と同じく、WorkFlowz の API の決まりとしてコードに書く */
export const WORKFLOWZ_MCP_RESOURCE = mcpResource(
  "https://workflowz.nw-union.net",
);
/** 外部のアプリ（DCR）が要求できる MCP のリソース */
export const MCP_RESOURCES = [SOKO_MCP_RESOURCE, WORKFLOWZ_MCP_RESOURCE];
/** id の origin から、アカウントの API のリソース（トークンの aud）の URL を作る */
export const accountResource = (enOrigin: string) =>
  `${enOrigin}${ACCOUNT_PATH}`;
/** origin から、OAuth の発行者（iss）を作る */
export const oauthIssuer = (origin: string) => `${origin}${AUTH_PATH}`;
