import { defineScheduled } from "void";
import { container } from "../server/container.ts";
import { valueOrThrow } from "../server/http/error.ts";
import { log } from "../server/log/log.ts";

// 使われていない外部のアプリ（MCP のクライアント）の登録の掃除。登録（DCR）はログインの前に行われるので、
// 接続を途中でやめたり、許可を取り消したりすると、登録だけが残る。毎日 4:00（日本時間）に消す
export const cron = "0 19 * * *";

export default defineScheduled(async () => {
  const { deleted } = await valueOrThrow(
    container().memberUsecase.cleanupUnusedApps(),
  );
  if (deleted > 0) log().info(`cleanup-unused-apps: deleted=${deleted}`);
});
