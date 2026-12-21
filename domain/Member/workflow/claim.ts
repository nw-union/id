// ワークフロー: 引き継ぎ (RedeemAccountClaim 引き継ぎリンクを使う)
// soko から写したメンバー (scripts/import-from-soko.mjs) が, 元のアカウントに入ってパスキーを作り直すためのリンク.
// リンクはエンジニアが scripts/create-claim.mjs で作る. トークンの形とハッシュは招待と同じ
import {
  err,
  ok,
  type Result,
  rslt,
  stepAsync,
} from "@nw-union/nw-utils/lib/rslt";
import {
  newValidationErrorWithMessage,
  type ValidationError,
} from "../../shared/error.ts";
import type { ClockPort } from "../../shared/port.ts";
import type { UserId } from "../../shared/vo.ts";
import type { MemberUsecase } from "../api.ts";
import type { InviteRepositoryPort } from "../port.ts";
import { createTokenHash } from "../vo.ts";
import { validateToken } from "./invite.ts";

// ----------------------------------------------------------------------------
// 依存
// ----------------------------------------------------------------------------
type ClaimRepository = Pick<InviteRepositoryPort, "consumeAccountClaim">;

// ----------------------------------------------------------------------------
// Step
// ----------------------------------------------------------------------------
/**
 * 使えない引き継ぎリンクのエラー. 理由 (形式違い・存在しない・使用済み・期限切れ・パスキー作成済み) は教えない
 */
export const invalidClaim = (): ValidationError =>
  newValidationErrorWithMessage(
    "token",
    "引き継ぎリンクが正しくないか、期限切れです",
  );

/**
 * 引き継ぎリンクが使えたか (引き継ぐユーザーがいたか) を確かめる
 */
export const ensureClaimed = (
  user: UserId | null,
): Result<UserId, ValidationError> =>
  user === null ? err(invalidClaim()) : ok(user);

// ----------------------------------------------------------------------------
// 実装
// ----------------------------------------------------------------------------
export const newClaimWorkflow = (
  r: ClaimRepository,
  clock: ClockPort,
): Pick<MemberUsecase, "redeemAccountClaim"> => ({
  /**
   * 引き継ぎリンクを使う
   */
  redeemAccountClaim: ({ token }) =>
    stepAsync(
      // Step 1. バリデーション: unknown -> InviteToken (失敗の理由は教えない)
      rslt.pipe(validateToken(token), rslt.mapErr(invalidClaim)),
      // Step 2. ハッシュ化: InviteToken -> TokenHash (WebCrypto は失敗しないので, 例外は想定しない)
      createTokenHash,
      // Step 3. 使用済みにする: TokenHash -> UserId | null
      (h) => r.consumeAccountClaim(h, clock.now()),
      // Step 4. 使えたか確認: UserId | null -> UserId
      ensureClaimed,
      // Step 5. イベント発行
      (userId) => ({ userId }),
    ),
});
