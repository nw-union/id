// ワークフロー: アカウント (DeletePasskey パスキーを削除する・CheckOAuthConsent 外部のアプリへの許可を受け付けてよいか確かめる・CleanupDeletedUser 退会したユーザーの後始末をする・パスキーを作ったか・今のセッションでパスキーを作れるか)
import { match } from "@nw-union/nw-utils/lib/match";
import {
  err,
  ok,
  type Result,
  sequence,
  stepAsync,
  throughAsync,
} from "@nw-union/nw-utils/lib/rslt";
import {
  type ForbiddenError,
  type NotFoundError,
  newForbiddenError,
  newNotFoundError,
  newValidationErrorWithMessage,
  type ValidationError,
} from "../../shared/error.ts";
import type { ClockPort } from "../../shared/port.ts";
import { newUserId } from "../../shared/vo.ts";
import type { MemberUsecase, PasskeySetupView } from "../api.ts";
import type { AvatarStoragePort, ProfileRepositoryPort } from "../port.ts";
import type { PasskeyDeletion } from "../type.ts";
import { newPasskeyId } from "../vo.ts";
import { removeOldAvatar } from "./avatar.ts";

/**
 * ログイン (登録) から何秒までのセッションを「新しい」とみなすか.
 * パスキーの追加・削除とアカウントの削除は, この時間内にパスキーでログインし直したセッションでだけ受け付ける
 * (セッションが盗まれても, パスキーを差し替えて乗っ取られないように). 登録直後の /welcome でのパスキー作成もこの時間内に行う
 */
export const FRESH_AGE_SECONDS = 10 * 60;

// ----------------------------------------------------------------------------
// 依存
// ----------------------------------------------------------------------------
type AccountRepository = Pick<
  ProfileRepositoryPort,
  "countPasskeys" | "deletePasskeyUnlessLast" | "deleteUserData"
>;

// ----------------------------------------------------------------------------
// Step: セッションの新しさの確認
// ----------------------------------------------------------------------------
/**
 * ログインし直したばかりのセッションか確かめる. 古ければ ForbiddenError (code: SESSION_NOT_FRESH)
 */
export const ensureFreshSession = (
  sessionCreatedAt: Date,
  now: Date,
): Result<void, ForbiddenError> =>
  now.getTime() - sessionCreatedAt.getTime() >= FRESH_AGE_SECONDS * 1000
    ? err(newForbiddenError("Session is not fresh", "SESSION_NOT_FRESH"))
    : ok(undefined);

// ----------------------------------------------------------------------------
// Step: 登録の途中の人がパスキーを作れるか
// ----------------------------------------------------------------------------
/**
 * パスキーの数とセッションの新しさから, パスキーの作成の状態を決める
 */
export const decidePasskeySetup = (
  passkeyCount: number,
  sessionCreatedAt: Date,
  now: Date,
): PasskeySetupView =>
  passkeyCount > 0
    ? { status: "done" }
    : match(ensureFreshSession(sessionCreatedAt, now))
        .ok((): PasskeySetupView => ({ status: "ready" }))
        .err((): PasskeySetupView => ({ status: "expired" }))
        .exhaustive();

// ----------------------------------------------------------------------------
// Step: パスキーの削除の結果
// ----------------------------------------------------------------------------
/**
 * 消せなかったときは, 理由をエラーにする. 最後のパスキーは消せない (ログインできなくなるため)
 */
export const toDeletionResult = (
  deletion: PasskeyDeletion,
): Result<void, ValidationError | NotFoundError> =>
  match(deletion)
    .with(
      "deleted",
      (): Result<void, ValidationError | NotFoundError> => ok(undefined),
    )
    .with("last", () =>
      err(
        newValidationErrorWithMessage(
          "passkey",
          "最後のパスキーは削除できません（ログインできなくなります）",
        ),
      ),
    )
    .with("missing", () => err(newNotFoundError("パスキーが見つかりません")))
    .exhaustive();

// ----------------------------------------------------------------------------
// 実装
// ----------------------------------------------------------------------------
/**
 * アカウント (パスキーと退会). better-auth の手前のチェック (check〜) もここに置く
 */
export const newAccountWorkflow = (
  r: AccountRepository,
  s: Pick<AvatarStoragePort, "deleteAvatar">,
  clock: ClockPort,
): Pick<
  MemberUsecase,
  | "deletePasskey"
  | "checkOAuthConsent"
  | "cleanupDeletedUser"
  | "hasPasskey"
  | "getPasskeySetup"
> => ({
  /**
   * パスキーを削除する
   */
  deletePasskey: ({ userId, passkeyId, sessionCreatedAt }) =>
    stepAsync(
      // Step 1. ログインし直したばかりのセッションか確かめる (パスキーの追加と同じ)
      ensureFreshSession(sessionCreatedAt, clock.now()),
      // Step 2. バリデーション
      () => sequence([newUserId(userId), newPasskeyId(passkeyId)]),
      // Step 3. 最後の 1 つでなければ消す
      ([user, passkey]) => r.deletePasskeyUnlessLast(user, passkey),
      // Step 4. 消せなかった理由をエラーにする
      toDeletionResult,
    ),

  /**
   * 外部のアプリ (MCP のクライアント) への許可を受け付けてよいか確かめる.
   * 長く使えるリフレッシュトークンを渡すので, パスキーの追加と同じく, ログインし直したばかりのセッションだけにする
   */
  checkOAuthConsent: async ({ sessionCreatedAt }) =>
    ensureFreshSession(sessionCreatedAt, clock.now()),

  /**
   * 退会したユーザーの後始末
   */
  cleanupDeletedUser: ({ userId, image }) =>
    stepAsync(
      // Step 1. バリデーション: string -> UserId
      newUserId(userId),
      // Step 2. アイコン画像を消す (失敗しても続ける)
      throughAsync(() => removeOldAvatar(s)(image)),
      // Step 3. DB 削除
      r.deleteUserData,
    ),

  /**
   * パスキーを作ったか
   */
  hasPasskey: ({ userId }) =>
    stepAsync(
      // Step 1. バリデーション: string -> UserId
      newUserId(userId),
      // Step 2. 数える
      r.countPasskeys,
      // Step 3. View に組み立てる
      (count) => ({ hasPasskey: count > 0 }),
    ),

  /**
   * 今のセッションでパスキーを作れるか
   */
  getPasskeySetup: ({ userId, sessionCreatedAt }) =>
    stepAsync(
      // Step 1. バリデーション: string -> UserId
      newUserId(userId),
      // Step 2. 数える
      r.countPasskeys,
      // Step 3. 状態を決める
      (count) => decidePasskeySetup(count, sessionCreatedAt, clock.now()),
    ),
});
