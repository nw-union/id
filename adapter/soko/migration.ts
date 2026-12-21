// soko の移行コードの確認（docs/design/split-from-soko.md の 6.1）。
// soko 側の API の取り決め:
//   POST <SOKO_MIGRATION_URL>
//   Authorization: Bearer <SOKO_MIGRATION_TOKEN>
//   Content-Type: application/json
//   { "code": "<移行コード>" }
// → 200 { "userId": "<ユーザー ID>" }   コードを使用済みにした
// → 400 / 404 / 410                      使えないコード（形式違い・存在しない・使用済み・期限切れ）
// それ以外（401・5xx・通信の失敗）は ExternalError
import { match } from "@nw-union/nw-utils/lib/match";
import {
  err,
  ok,
  type Result,
  rslt,
  stepAsync,
} from "@nw-union/nw-utils/lib/rslt";
import type { MigrationSourcePort } from "../../domain/Member/port.ts";
import {
  type ExternalError,
  newExternalError,
} from "../../domain/shared/error.ts";
import { newUserId, type UserId } from "../../domain/shared/vo.ts";

const TIMEOUT_MS = 10 * 1000;

const INVALID_STATUSES = new Set([400, 404, 410]);

export const newSokoMigrationSource = (
  url: string,
  token: string,
  fetcher: typeof fetch = fetch,
): MigrationSourcePort => ({
  redeem: (code) =>
    stepAsync(
      rslt.tryAsync(
        async (): Promise<unknown> => {
          const res = await fetcher(url, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({ code }),
            redirect: "manual",
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
          if (INVALID_STATUSES.has(res.status)) return null;
          if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
          return ((await res.json()) as { userId?: unknown }).userId;
        },
        (e) => newExternalError("soko に移行コードを確かめられませんでした", e),
      ),
      (userId): Result<UserId | null, ExternalError> =>
        userId === null
          ? ok(null)
          : match(newUserId(userId))
              .ok((u): Result<UserId | null, ExternalError> => ok(u))
              .err(() =>
                err(newExternalError("soko の応答にユーザー ID がありません")),
              )
              .exhaustive(),
    ),
});
