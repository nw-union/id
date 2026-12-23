// ポリシー: コンテキストをつなぐ流れ（「〜が起きたら、〜する」）。
// Member（退会）→ Event（自社のサービスに知らせる）。auth.ts の deleteUser の beforeDelete・afterDelete から呼ぶ
import { match } from "@nw-union/nw-utils/lib/match";
import { type ResultAsync, stepAsync } from "@nw-union/nw-utils/lib/rslt";
import type { AppError } from "../../domain/shared/error.ts";
import { container } from "../container.ts";
import { log } from "../log/log.ts";
import { logAppError } from "../log/logger.ts";

/**
 * 退会の直前: 自社のサービスに知らせる user.deleted を積む. 積めなければ失敗にして, 退会を止める.
 *
 * ユーザーを消した後に積むと, 積めなかったときにイベントが失われ, 各サービスにデータが残る.
 * 積んだイベントは, ユーザーが消えるまで送られない (退会に失敗しても, 各サービスのデータは消えない)
 */
export const onUserDeleting = (user: {
  id: string;
}): ResultAsync<void, AppError> =>
  stepAsync(
    container().eventUsecase.publishUserDeleted({ userId: user.id }),
    () => undefined,
  );

/**
 * 退会したら: id のデータ（アイコン画像・未使用の招待）を消し, 積んでおいたイベントを送る.
 *
 * ユーザーはもういないので, どちらもベストエフォートにする（失敗はログに残し, 退会は成功させる. イベントは cron が送り直す）
 */
export const onUserDeleted = async (user: {
  id: string;
  image?: unknown;
}): Promise<void> => {
  const { memberUsecase, eventUsecase } = container();
  const logError = (e: AppError) => logAppError(log(), e);
  match(
    await memberUsecase.cleanupDeletedUser({
      userId: user.id,
      image: user.image,
    }),
  )
    .ok(() => undefined)
    .err(logError)
    .exhaustive();
  match(await eventUsecase.deliverEvents({}))
    .ok(() => undefined)
    .err(logError)
    .exhaustive();
};
