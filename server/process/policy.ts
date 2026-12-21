// ポリシー: コンテキストをつなぐ流れ（「〜が起きたら、〜する」）。
// Member（退会）→ Event（自社のサービスに知らせる）。auth.ts の deleteUser.afterDelete から呼ぶ
import { match } from "@nw-union/nw-utils/lib/match";
import { ok, type ResultAsync, stepAsync } from "@nw-union/nw-utils/lib/rslt";
import type { AppError } from "../../domain/shared/error.ts";
import { container } from "../container.ts";
import { log } from "../log/log.ts";
import { logAppError } from "../log/logger.ts";

/**
 * 退会したら: 自社のサービスに user.deleted を積み, net のデータ（アイコン画像・未使用の招待）を消し, イベントを送る.
 *
 * 積むのは net の後始末より先にする（後始末が失敗しても, 各サービスのデータは消えるように）.
 * 送るのはベストエフォート（送れなければ cron が送り直す）なので, 送れなくても失敗にしない
 */
export const onUserDeleted = (user: {
  id: string;
  image?: unknown;
}): ResultAsync<void, AppError> => {
  const { memberUsecase, eventUsecase } = container();
  return stepAsync(
    eventUsecase.publishUserDeleted({ userId: user.id }),
    () =>
      memberUsecase.cleanupDeletedUser({ userId: user.id, image: user.image }),
    async () => {
      match(await eventUsecase.deliverEvents({}))
        .ok(() => undefined)
        .err((e) => logAppError(log(), e))
        .exhaustive();
      return ok(undefined);
    },
  );
};
