// メンバー集約の入口の I/F（ユースケース）: MemberUsecase と、Cmd / Evt / Query / View / DTO。
// Web 層（pages/ routes/ crons/ auth.ts）は、ここに定義した型と server/container.ts の memberUsecase だけを使う。
// 入力（Cmd / Query）は画面や API から来た値のまま受け取り、検証はドメインで行う。
// 出口の I/F（副作用）は port.ts に置く
import type { ResultAsync } from "@nw-union/nw-utils/lib/rslt";
import type { AppError } from "../shared/error.ts";

// ----------------------------------------------------------------------------
// Commands: 招待 (workflow/invite.ts)
// ----------------------------------------------------------------------------
/**
 * IssueInvite 招待を発行する
 *
 * 上限に達していれば ConflictError.
 * トークンはここで 1 回だけ返す (DB にはハッシュしか残らない)
 */
type IssueInvite = (
  cmd: IssueInviteCmd,
) => ResultAsync<IssueInviteEvt, AppError>;

export type IssueInviteCmd = { userId: string };
export type IssueInviteEvt = {
  // 招待リンク (rule.ts の inviteUrl) に入れるトークン (大文字・ハイフンなし)
  token: string;
  // 有効日数
  days: number;
};

/**
 * RevokeInvite 招待を取り消す
 *
 * 未使用の招待を取り消す (枠が戻る). 使用済み・他人の招待・存在しない ID は何もしない
 */
type RevokeInvite = (cmd: RevokeInviteCmd) => ResultAsync<void, AppError>;

export type RevokeInviteCmd = {
  userId: string;
  // クエリ文字列のまま
  id: unknown;
};

/**
 * CheckInvite 招待を確かめる
 *
 * 登録の入口. 招待トークンが今使えるか確かめ, 正規化したトークンを返す (Web 層が Cookie に入れる).
 * 使えない理由は教えない (形式違い・存在しない・使用済み・期限切れは, すべて同じ ValidationError)
 */
type CheckInvite = (
  cmd: CheckInviteCmd,
) => ResultAsync<CheckInviteEvt, AppError>;

export type CheckInviteCmd = { token: unknown };
export type CheckInviteEvt = {
  // 正規化したトークン (大文字・ハイフンなし)
  token: string;
};

/**
 * ClaimInvite 招待を使う
 *
 * 登録 (ユーザー作成) の直前に, 招待を使用済みにする.
 * 同じトークンで同時に登録されても, 成功するのは 1 回だけ. 失敗の理由は checkInvite と同じく教えない
 */
type ClaimInvite = (cmd: ClaimInviteCmd) => ResultAsync<void, AppError>;

export type ClaimInviteCmd = { token: unknown };

/**
 * LinkInvitedUser 招待にユーザーを結び付ける
 *
 * 登録 (ユーザー作成) の直後に, 使用済みにした招待へ, 作られたユーザーを結び付ける
 */
type LinkInvitedUser = (cmd: LinkInvitedUserCmd) => ResultAsync<void, AppError>;

export type LinkInvitedUserCmd = { token: unknown; userId: string };

// ----------------------------------------------------------------------------
// Commands: 引き継ぎ (workflow/claim.ts)
// ----------------------------------------------------------------------------
/**
 * RedeemAccountClaim 引き継ぎリンクを使う
 *
 * soko から写したメンバーが元のアカウント (同じユーザー ID) に入るためのリンク (scripts/create-claim.mjs) を使用済みにし,
 * 引き継ぐユーザーの ID を返す. Web 層 (server/http/claim-plugin.ts) が, そのユーザーのセッションを作る.
 * パスキーをすでに持っている人のリンクは使えない. 使えない理由は教えない (形式違い・存在しない・使用済み・期限切れは, すべて同じ ValidationError)
 */
type RedeemAccountClaim = (
  cmd: RedeemAccountClaimCmd,
) => ResultAsync<RedeemAccountClaimEvt, AppError>;

export type RedeemAccountClaimCmd = { token: unknown };
export type RedeemAccountClaimEvt = { userId: string };

// ----------------------------------------------------------------------------
// Commands: プロフィール・アイコン画像・アカウント (workflow/profile.ts・avatar.ts・account.ts)
// ----------------------------------------------------------------------------
/**
 * UpdateProfile 名前・イメージカラーを変える
 *
 * プロフィールを変える唯一の入口 (アカウントの API. soko の画面と id の ACCOUNT のポップアップ・/welcome から).
 * better-auth の update-user は閉じている (auth.ts). 送られてこなかった項目は変えない. color の null はイメージカラーを外す.
 * 入力が正しくなければ ValidationError, ユーザーがいなければ NotFoundError
 */
type UpdateProfile = (
  cmd: UpdateProfileCmd,
) => ResultAsync<UpdateProfileEvt, AppError>;

export type UpdateProfileCmd = {
  userId: string;
  name?: unknown;
  color?: unknown;
};
export type UpdateProfileEvt = { profile: ProfileDto };

/**
 * ValidateSignUp 登録を確かめる
 *
 * 登録 (better-auth の sign-up) で送られてきた値を確かめる. メールアドレスは使い捨てのものだけ.
 * 名前は前後の空白を除いて返す. 画像はここでは設定できない
 */
type ValidateSignUp = (
  cmd: ValidateSignUpCmd,
) => ResultAsync<ValidateSignUpEvt, AppError>;

export type ValidateSignUpCmd = {
  email: unknown;
  name?: unknown;
  color?: unknown;
  image?: unknown;
};
export type ValidateSignUpEvt = {
  // 送られてこなかった項目は含めない
  name?: string;
  color?: string | null;
};

/**
 * ChangeAvatar アイコン画像を差し替える
 *
 * 古い画像は消す (消せなくても差し替えは成功させる)
 */
type ChangeAvatar = (
  cmd: ChangeAvatarCmd,
) => ResultAsync<ChangeAvatarEvt, AppError>;

export type ChangeAvatarCmd = {
  userId: string;
  // アップロードされたファイルの中身. ファイルが送られてこなければ null
  file: Uint8Array | null;
};
export type ChangeAvatarEvt = {
  // user.image に入れたパス
  image: string;
};

/**
 * RemoveAvatar アイコン画像を外す
 *
 * アイコン画像を外して, 頭文字の表示に戻す
 */
type RemoveAvatar = (cmd: RemoveAvatarCmd) => ResultAsync<void, AppError>;

export type RemoveAvatarCmd = { userId: string };

/**
 * CleanupDeletedUser 退会したユーザーの後始末をする
 *
 * アイコン画像と未使用の招待を消す. 各サービス (soko など) にあるデータの後始末は,
 * イベント (user.deleted) を受けた各サービスが行う (server/process/policy.ts の onUserDeleted)
 */
type CleanupDeletedUser = (
  cmd: CleanupDeletedUserCmd,
) => ResultAsync<void, AppError>;

export type CleanupDeletedUserCmd = { userId: string; image: unknown };

/**
 * DeletePasskey パスキーを削除する
 *
 * ログインし直したばかりでなければ ForbiddenError (code: SESSION_NOT_FRESH), 最後のパスキーなら ValidationError,
 * 本人のパスキーでなければ NotFoundError. 同時に呼ばれても, 必ず 1 つは残る
 */
type DeletePasskey = (cmd: DeletePasskeyCmd) => ResultAsync<void, AppError>;

export type DeletePasskeyCmd = {
  userId: string;
  // 要求の本体から来る値. 中で検証する
  passkeyId: unknown;
  sessionCreatedAt: Date;
};

/**
 * CheckOAuthConsent 外部のアプリ (MCP のクライアント) への許可を受け付けてよいか確かめる
 *
 * 長く使えるリフレッシュトークンを渡すので, ログインし直したばかりのセッションだけが許可できる.
 * 古ければ ForbiddenError (code: SESSION_NOT_FRESH)
 */
type CheckOAuthConsent = (
  cmd: CheckOAuthConsentCmd,
) => ResultAsync<void, AppError>;

export type CheckOAuthConsentCmd = { sessionCreatedAt: Date };

/**
 * RevokeConnectedApp 外部のアプリへの許可を取り消す
 *
 * 同意と, そのアプリのリフレッシュトークンを消す (次の更新でトークンを受け取れなくなる).
 * 発行済みのアクセストークンは期限 (最長 1 時間) まで使える. 許可していないアプリでも成功
 */
type RevokeConnectedApp = (
  cmd: RevokeConnectedAppCmd,
) => ResultAsync<void, AppError>;

export type RevokeConnectedAppCmd = { userId: string; clientId: unknown };

/**
 * RevokeSessionGrants ログアウトしたセッションから, 自社のサービスに出した許可を取り消す
 *
 * id のセッションが終わったとき (ログアウト), そのセッションでログインした自社のサービス
 * (soko など, 同意画面を出さないクライアント) のリフレッシュトークンを消す.
 * 各サービスは次のセッションの更新で断られ, ログアウトになる. 外部のアプリ (MCP のクライアント) の許可は残す.
 * 当てはまるものがなくても成功
 */
type RevokeSessionGrants = (
  cmd: RevokeSessionGrantsCmd,
) => ResultAsync<void, AppError>;

export type RevokeSessionGrantsCmd = { sessionId: string };

/**
 * MoveSessionGrants 古いセッションで出した許可を, 新しいセッションに付け替える
 *
 * 同じブラウザで同じ人がログインし直した (本人確認し直した) とき, 古いセッションを終わらせる前に呼ぶ.
 * 付け替えないと, 古いセッションの終わりをログアウトとみなし, 自社のサービス (soko など) までログアウトになる.
 * 当てはまるものがなくても成功
 */
type MoveSessionGrants = (
  cmd: MoveSessionGrantsCmd,
) => ResultAsync<void, AppError>;

export type MoveSessionGrantsCmd = {
  fromSessionId: string;
  toSessionId: string;
};

/**
 * CleanupUnusedApps 使われていない外部のアプリの登録を消す
 *
 * 外部のアプリはログインと同意の前に自分を登録する (DCR) ので, 途中でやめたり許可を取り消したりすると, 登録だけが残る.
 * 誰の許可もトークンも残っていないものを消す. 接続の途中のものを消さないよう, 登録から 24 時間は残す.
 * 当てはまるものがなくても成功
 */
type CleanupUnusedApps = () => ResultAsync<CleanupUnusedAppsEvt, AppError>;

export type CleanupUnusedAppsEvt = { deleted: number };

// ----------------------------------------------------------------------------
// Queries
// ----------------------------------------------------------------------------
/**
 * 自分が発行した招待の一覧と, あと何回発行できるか
 */
type ListInvites = (q: ListInvitesQuery) => ResultAsync<InvitesView, AppError>;

export type ListInvitesQuery = { userId: string };
export type InvitesView = {
  limit: number;
  remaining: number;
  invites: InviteDto[];
};

/**
 * 本人のプロフィール (アカウントの API で返す). ユーザーがいなければ NotFoundError
 */
type GetProfile = (q: GetProfileQuery) => ResultAsync<ProfileDto, AppError>;

export type GetProfileQuery = { userId: string };

/**
 * 画面に出すユーザー (全ページで共通に使う, 表示に必要な最小限)
 */
type GetDisplayUser = (
  q: GetDisplayUserQuery,
) => ResultAsync<DisplayUserDto, AppError>;

export type GetDisplayUserQuery = {
  user: { id: string; name: string; color?: unknown; image?: unknown };
};

/**
 * パスキーを作ったか. パスキーがログインの唯一の手段なので, まだ作っていない (登録の途中の) 人は /welcome から出さない
 */
type HasPasskey = (
  q: HasPasskeyQuery,
) => ResultAsync<PasskeyStatusView, AppError>;

export type HasPasskeyQuery = { userId: string };
export type PasskeyStatusView = { hasPasskey: boolean };

/**
 * 登録の途中の人が, 今のセッションでパスキーを作れるか (/welcome・/claim の出し分けに使う)
 *
 * パスキーを作れるのは, ログイン (登録・引き継ぎ) したばかりのセッションだけ
 */
type GetPasskeySetup = (
  q: GetPasskeySetupQuery,
) => ResultAsync<PasskeySetupView, AppError>;

export type GetPasskeySetupQuery = { userId: string; sessionCreatedAt: Date };
export type PasskeySetupView = {
  // done: もう作った / ready: 今のセッションで作れる / expired: 時間が経ち, 新しいリンクで入り直さないと作れない
  status: "done" | "ready" | "expired";
};

/**
 * アイコン画像のファイル (配信に使う). キーの形が違うか, 画像がなければ NotFoundError
 *
 * キーはランダムで, 差し替えると別のキーになるので, 応答はずっとキャッシュしてよい
 */
type GetAvatarFile = (
  q: GetAvatarFileQuery,
) => ResultAsync<AvatarFileView, AppError>;

export type GetAvatarFileQuery = {
  // URL のパス (/files/avatars/:key) のまま
  key: unknown;
};
export type AvatarFileView = {
  body: ReadableStream;
  // わからなければ null
  contentType: string | null;
  etag: string;
};

/**
 * 接続中のアプリ (本人が許可した OAuth のクライアント) の一覧
 */
type ListConnectedApps = (
  q: ListConnectedAppsQuery,
) => ResultAsync<ConnectedAppsView, AppError>;

export type ListConnectedAppsQuery = { userId: string };
export type ConnectedAppsView = { apps: ConnectedAppDto[] };

/**
 * 自社のサービスの origin の一覧. ログインの戻り先・ログアウト後の戻り先として許可する (auth.ts の validateRedirectUri)
 *
 * 自社のサービスに登録した戻り先・ログアウト後の戻り先の origin
 */
type ListFirstPartyOrigins = () => ResultAsync<FirstPartyOriginsView, AppError>;

export type FirstPartyOriginsView = { origins: string[] };

// ----------------------------------------------------------------------------
// メンバー集約 ユースケース
// ----------------------------------------------------------------------------
export interface MemberUsecase {
  // Commands: 招待
  issueInvite: IssueInvite;
  revokeInvite: RevokeInvite;
  checkInvite: CheckInvite;
  claimInvite: ClaimInvite;
  linkInvitedUser: LinkInvitedUser;

  // Commands: 引き継ぎ
  redeemAccountClaim: RedeemAccountClaim;

  // Commands: プロフィール・ログイン
  updateProfile: UpdateProfile;
  validateSignUp: ValidateSignUp;
  changeAvatar: ChangeAvatar;
  removeAvatar: RemoveAvatar;
  cleanupDeletedUser: CleanupDeletedUser;
  deletePasskey: DeletePasskey;
  checkOAuthConsent: CheckOAuthConsent;

  // Commands: 外部のアプリ・自社のサービス
  revokeConnectedApp: RevokeConnectedApp;
  revokeSessionGrants: RevokeSessionGrants;
  moveSessionGrants: MoveSessionGrants;
  cleanupUnusedApps: CleanupUnusedApps;

  // Queries
  listInvites: ListInvites;
  getProfile: GetProfile;
  getDisplayUser: GetDisplayUser;
  hasPasskey: HasPasskey;
  getPasskeySetup: GetPasskeySetup;
  getAvatarFile: GetAvatarFile;
  listConnectedApps: ListConnectedApps;
  listFirstPartyOrigins: ListFirstPartyOrigins;
}

// ----------------------------------------------------------------------------
// DTO
// ----------------------------------------------------------------------------
/**
 * InviteDto
 *
 * 日時は SQLite の "YYYY-MM-DD HH:MM:SS" (UTC) のまま渡す (画面側でパースしている)
 */
export type InviteDto = {
  id: number;
  createdAt: string;
  // 空なら無期限
  expiresAt: string | null;
  // 空なら未使用
  usedAt: string | null;
  // 使ったユーザーの名前. 未使用やユーザー削除済みなら空
  usedByName: string | null;
};

/**
 * ProfileDto 本人のプロフィール
 *
 * color は保存されている #rrggbb (未設定なら null). image はこのアプリで保存したアイコンのパスか http(s) の URL.
 * joinedAt は ISO 8601
 */
export type ProfileDto = {
  name: string;
  color: string | null;
  image: string | null;
  joinedAt: string;
};

export type DisplayUserDto = {
  name: string;
  // #rrggbb. 未設定ならユーザー ID から決まる色
  color: string;
  // このアプリで保存したアイコンのパスか, http(s) の URL. なければ null
  image: string | null;
};

/**
 * ConnectedAppDto 接続中のアプリ
 *
 * 名前・URL はアプリが名乗ったもの (自己申告). 日時は ISO 8601
 */
export type ConnectedAppDto = {
  clientId: string;
  name: string | null;
  uri: string | null;
  scopes: string[];
  consentedAt: string;
  lastUsedAt: string | null;
};
