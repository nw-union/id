// ワークフロー: プロフィール (ValidateProfileUpdate プロフィールの更新を確かめる・UpdateProfile 名前と色を変える・
// ValidateSignUp 登録を確かめる・GetProfile 本人のプロフィール・画面に出すユーザー)
import {
  collect,
  err,
  ok,
  type Result,
  rslt,
  stepAsync,
  throughAsync,
} from "@nw-union/nw-utils/lib/rslt";
import {
  mergeValidationError,
  type NotFoundError,
  newNotFoundError,
  newValidationErrorWithMessage,
  type ValidationError,
} from "../../shared/error.ts";
import type { ClockPort } from "../../shared/port.ts";
import { newUserId } from "../../shared/vo.ts";
import type { MemberUsecase } from "../api.ts";
import {
  convToProfileDto,
  convToProfileEvt,
  resolveColor,
  resolveImage,
} from "../converter.ts";
import type { ProfileRepositoryPort } from "../port.ts";
import { NAME_MAX } from "../rule.ts";
import type { Profile, ValidatedProfile } from "../type.ts";
import {
  type HexColor,
  newHexColor,
  newUserName,
  type UserName,
} from "../vo.ts";

// 登録時のメールアドレスは, ブラウザ (pages/login.svelte) が作る使い捨ての <UUID>@nwu.invalid だけ
const SIGNUP_EMAIL =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@nwu\.invalid$/;

// ----------------------------------------------------------------------------
// Step: バリデーション (Cmd → ドメインの型)
// ----------------------------------------------------------------------------
/**
 * 登録・更新で本人が送ってくる名前とイメージカラーを確かめる. 名前は前後の空白を除く
 *
 * 画像 (image) はここでは設定できない (アイコンのアップロードだけが設定する)
 */
export const validateProfileInput = (input: {
  name?: unknown;
  color?: unknown;
  image?: unknown;
}): Result<ValidatedProfile, ValidationError> =>
  rslt.pipe(
    collect([
      validateName(input.name),
      validateColor(input.color),
      validateNoImage(input.image),
    ]),
    rslt.map(
      ([name, color]): ValidatedProfile => ({
        type: "ValidatedProfile",
        ...(name !== undefined && { name }),
        ...(color !== undefined && { color }),
      }),
    ),
    rslt.mapErr(mergeValidationError),
  );

const validateName = (
  name: unknown,
): Result<UserName | undefined, ValidationError> =>
  name === undefined
    ? ok(undefined)
    : rslt.pipe(
        newUserName(name, "name"),
        rslt.mapErr(() =>
          newValidationErrorWithMessage(
            "name",
            `名前は 1〜${NAME_MAX} 文字で入力してください`,
          ),
        ),
      );

const validateColor = (
  color: unknown,
): Result<HexColor | null | undefined, ValidationError> =>
  color === undefined || color === null
    ? ok(color)
    : rslt.pipe(
        newHexColor(color, "color"),
        rslt.mapErr(() =>
          newValidationErrorWithMessage(
            "color",
            "カラーコードは #rrggbb の形式で入力してください",
          ),
        ),
      );

const validateNoImage = (image: unknown): Result<undefined, ValidationError> =>
  image === undefined || image === null
    ? ok(undefined)
    : err(newValidationErrorWithMessage("image", "画像は設定できません"));

/**
 * 登録時のメールアドレスを確かめる (ブラウザが作る使い捨てのものだけ)
 */
export const validateSignupEmail = (
  email: unknown,
): Result<void, ValidationError> =>
  typeof email === "string" && SIGNUP_EMAIL.test(email)
    ? ok(undefined)
    : err(newValidationErrorWithMessage("email", "登録できません"));

/**
 * ユーザーがいるか確かめる
 */
export const ensureProfileFound = (
  profile: Profile | null,
): Result<Profile, NotFoundError> =>
  profile ? ok(profile) : err(newNotFoundError("ユーザーが見つかりません"));

// ----------------------------------------------------------------------------
// 実装
// ----------------------------------------------------------------------------
/**
 * プロフィール. better-auth の手前のチェック (validate〜) もここに置く
 */
export const newProfileWorkflow = (
  r: Pick<ProfileRepositoryPort, "readProfile" | "updateProfile">,
  clock: ClockPort,
): Pick<
  MemberUsecase,
  | "validateProfileUpdate"
  | "updateProfile"
  | "validateSignUp"
  | "getProfile"
  | "getDisplayUser"
> => ({
  /**
   * プロフィールの更新で送られてきた値を確かめる
   */
  validateProfileUpdate: (cmd) =>
    stepAsync(
      // Step 1. バリデーション: Cmd -> ValidatedProfile
      validateProfileInput(cmd),
      // Step 2. イベント発行
      convToProfileEvt,
    ),

  /**
   * 名前・イメージカラーを変える (アカウントの API)
   */
  updateProfile: ({ userId, name, color }) =>
    stepAsync(
      // Step 1. バリデーション: string -> UserId
      newUserId(userId),
      (user) =>
        stepAsync(
          // Step 2. バリデーション: Cmd -> ValidatedProfile (画像はここでは変えない)
          validateProfileInput({ name, color }),
          // Step 3. ユーザーがいるか確かめてから保存する
          (input) =>
            stepAsync(
              r.readProfile(user),
              ensureProfileFound,
              throughAsync(() => r.updateProfile(user, input, clock.now())),
            ),
          // Step 4. 保存した後のプロフィールを読み直す
          () => r.readProfile(user),
          ensureProfileFound,
          // Step 5. イベント発行
          (profile) => ({ profile: convToProfileDto(profile) }),
        ),
    ),

  /**
   * 本人のプロフィール (アカウントの API)
   */
  getProfile: ({ userId }) =>
    stepAsync(
      // Step 1. バリデーション: string -> UserId
      newUserId(userId),
      // Step 2. 読む
      (user) => r.readProfile(user),
      ensureProfileFound,
      // Step 3. DTO にする
      convToProfileDto,
    ),

  /**
   * 登録で送られてきた値を確かめる
   */
  validateSignUp: ({ email, ...profile }) =>
    stepAsync(
      // Step 1. メールアドレスの確認 (使い捨てのものだけ)
      validateSignupEmail(email),
      // Step 2. バリデーション: Cmd -> ValidatedProfile
      () => validateProfileInput(profile),
      // Step 3. イベント発行
      convToProfileEvt,
    ),

  /**
   * 画面に出すユーザー
   */
  getDisplayUser: async ({ user }) =>
    ok({
      name: user.name,
      color: resolveColor(user.color, user.id),
      image: resolveImage(user.image),
    }),
});
