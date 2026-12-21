import { defineScheduled } from "void";
import { container } from "../server/container.ts";
import { valueOrThrow } from "../server/http/error.ts";
import { log } from "../server/log/log.ts";

// 自社のサービス（soko など）へのイベントの送り直し。退会のときにすぐ送っているので、ここで送るのは、そのとき送れなかったものだけ。
// 送る間隔は outbox の next_attempt_at（1 分から倍々で最長 6 時間）で決まるので、cron は細かく回してよい
export const cron = "*/5 * * * *";

export default defineScheduled(async () => {
  const result = await valueOrThrow(container().eventUsecase.deliverEvents({}));
  if (result.delivered + result.retrying + result.dead > 0)
    log().info(
      `deliver-events: delivered=${result.delivered} retrying=${result.retrying} dead=${result.dead}`,
    );
});
