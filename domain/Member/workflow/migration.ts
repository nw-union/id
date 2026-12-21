// ワークフロー: soko からの移行 (RedeemMigrationCode soko からの移行コードを使う)
// 移行の流れは docs/design/split-from-soko.md の 6.1. soko でログインしている人が「net に移る」を押すと,
// soko が 1 回だけ使える移行コードを作って net の /migrate へ送る. net はそのコードを soko に確かめてもらい, 移る人を決める
import {
  err,
  ok,
  type Result,
  rslt,
  stepAsync,
} from "@nw-union/nw-utils/lib/rslt";
import {
  newNotFoundError,
  newValidationErrorWithMessage,
  type ValidationError,
} from "../../shared/error.ts";
import type { UserId } from "../../shared/vo.ts";
import type { MemberUsecase } from "../api.ts";
import type { MigrationSourcePort } from "../port.ts";
import { type MigrationCode, newMigrationCode } from "../vo.ts";

// ----------------------------------------------------------------------------
// Step
// ----------------------------------------------------------------------------
/**
 * 使えない移行コードのエラー. 理由 (形式違い・存在しない・使用済み・期限切れ) は教えない
 */
export const invalidMigrationCode = (): ValidationError =>
  newValidationErrorWithMessage(
    "code",
    "移行のリンクが正しくないか、期限切れです。soko からもう一度「net に移る」を押してください",
  );

/**
 * 移行コードを検証する. 失敗の理由は教えない
 */
export const validateMigrationCode = (
  raw: unknown,
): Result<MigrationCode, ValidationError> =>
  rslt.pipe(newMigrationCode(raw, "code"), rslt.mapErr(invalidMigrationCode));

/**
 * soko の答えを確かめる. 使えないコード (null) は ValidationError
 */
export const ensureRedeemed = (
  user: UserId | null,
): Result<UserId, ValidationError> =>
  user === null ? err(invalidMigrationCode()) : ok(user);

// ----------------------------------------------------------------------------
// 実装
// ----------------------------------------------------------------------------
/**
 * soko からの移行. source が null (移行の設定がない) なら NotFoundError
 */
export const newMigrationWorkflow = (
  source: MigrationSourcePort | null,
): Pick<MemberUsecase, "redeemMigrationCode"> => ({
  redeemMigrationCode: ({ code }) =>
    source === null
      ? Promise.resolve(err(newNotFoundError("移行は受け付けていません")))
      : stepAsync(
          // Step 1. バリデーション: unknown -> MigrationCode
          validateMigrationCode(code),
          // Step 2. soko に確かめる (使用済みにする)
          source.redeem,
          // Step 3. 使えないコードなら ValidationError
          ensureRedeemed,
          // Step 4. Evt に組み立てる
          (userId): { userId: string } => ({ userId }),
        ),
});
