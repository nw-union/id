import { defineEnv, oneOf, string } from "void/env";

// net（NWU の ID 基盤）の環境変数。どれも未設定でも起動はする（その機能が止まるだけ）
export default defineEnv({
  // ログの出力先と最小レベル（@nw-union/nw-utils のロガー）。どちらも未設定なら json の info 以上。
  // json は Workers のログで構造化して見られる。console は色付きで、ローカルで読みやすい（.env に LOG_ADAPTER=console）
  LOG_ADAPTER: oneOf(["json", "console"]).optional(),
  LOG_LEVEL: oneOf(["debug", "info", "warn", "error"]).optional(),
  // better-auth の署名の鍵。Void がデプロイ時に作る。ローカルの開発サーバーでは未設定でよい
  BETTER_AUTH_SECRET: string().optional(),
  // net の origin（例: https://net.nw-union.net）。イベント（SET）の発行者（iss）に使う。cron にはリクエストがなく origin が分からないため。
  // 未設定ならイベントを送れない（outbox に溜まり、設定してから送り直される）
  NET_ORIGIN: string().optional(),
  // イベント（SET）の署名の鍵（ES256 の秘密鍵の JWK。scripts/generate-event-key.mjs で作る）。未設定ならイベントを送れない
  EVENT_SIGNING_KEY: string().optional(),
  // soko の origin（例: https://soko.nw-union.net）。MCP のリソース（<origin>/api/mcp）として登録する。未設定なら登録しない
  SOKO_ORIGIN: string().optional(),
});
