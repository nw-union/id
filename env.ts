import { defineEnv, oneOf, string } from "void/env";

// net（NWU の ID 基盤）の環境変数。どれも未設定でも起動はする（その機能が止まるだけ）
export default defineEnv({
  // ログの出力先と最小レベル（@nw-union/nw-utils のロガー）。どちらも未設定なら json の info 以上。
  // json は Workers のログで構造化して見られる。console は色付きで、ローカルで読みやすい（.env に LOG_ADAPTER=console）
  LOG_ADAPTER: oneOf(["json", "console"]).optional(),
  LOG_LEVEL: oneOf(["debug", "info", "warn", "error"]).optional(),
  // better-auth の署名の鍵。Void がデプロイ時に作る。ここでは、パスキーを作ったことを覚える Cookie（server/http/passkey-cookie.ts）の署名にも使う。
  // ローカルの開発サーバーでは未設定でよい（その Cookie を使わず、毎回 DB で確かめる）
  BETTER_AUTH_SECRET: string().optional(),
  // 管理用の API（routes/api/admin/*。RP のクライアントの登録など）の Bearer トークン。未設定なら管理用の API は 404。
  // 32 バイト以上のランダムな値にする（例: openssl rand -base64 32）
  ADMIN_TOKEN: string().optional(),
  // 管理用の API を使えるユーザーの ID（カンマ区切り）。ADMIN_TOKEN に加えて、このユーザーがパスキーでログインし直したばかりのときだけ使える
  // （server/http/admin-token.ts）。未設定なら管理用の API は 404
  ADMIN_USER_IDS: string().optional(),
  // net の origin（例: https://net.nw-union.net）。イベント（SET）の発行者（iss）に使う。cron にはリクエストがなく origin が分からないため。
  // 未設定ならイベントを送れない（outbox に溜まり、設定してから送り直される）
  NET_ORIGIN: string().optional(),
  // イベント（SET）の署名の鍵（ES256 の秘密鍵の JWK。scripts/generate-event-key.mjs で作る）。未設定ならイベントを送れない
  EVENT_SIGNING_KEY: string().optional(),
  // soko の origin（例: https://soko.nw-union.net）。MCP のリソース（<origin>/api/mcp）として登録する。未設定なら登録しない
  SOKO_ORIGIN: string().optional(),
  // soko からの移行（docs/design/split-from-soko.md の 6.1）: 移行コードを確かめる soko の URL と、そのときに送る Bearer トークン。
  // どちらかが未設定なら、移行の画面（/migrate）は使えない
  SOKO_MIGRATION_URL: string().optional(),
  SOKO_MIGRATION_TOKEN: string().optional(),
});
