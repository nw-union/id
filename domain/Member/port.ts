import type { ResultAsync } from "@nw-union/nw-utils/lib/rslt";
import type { AppError } from "../shared/error.ts";
import type { UserId } from "../shared/vo.ts";
import type {
  AvatarFile,
  ConnectedApp,
  FirstPartyService,
  ImageFile,
  InviteUsage,
  IssuedInvite,
  NewInvite,
  PasskeyDeletion,
  Profile,
  ValidatedProfile,
} from "./type.ts";
import type {
  AvatarKey,
  InviteId,
  OAuthClientId,
  PasskeyId,
  SessionId,
  TokenHash,
} from "./vo.ts";

// ----------------------------------------------------------------------------
// 招待
// ----------------------------------------------------------------------------
/**
 * 招待のリポジトリ
 *
 * 「使える招待」は, 未使用で, 期限がないか now より後のもの.
 * 「数える招待」(発行上限に数えるもの) は, 使用済みか, まだ使えるもの. 期限切れで未使用の招待は数えない (枠が戻る).
 *
 * insertInviteIfUnderLimit と claimInvite は, 確認と書き込みを 1 つの操作で行うこと
 * (読んでから書くと, 同時に押されたときに上限を超えたり, 1 つの招待で 2 人が登録できたりする)
 */
export interface InviteRepositoryPort {
  // inviter が発行した招待の一覧 (新しい順)
  listInvites(inviter: UserId): ResultAsync<IssuedInvite[], AppError>;

  // inviter の上限と, 数える招待の数
  readUsage(inviter: UserId, now: Date): ResultAsync<InviteUsage, AppError>;

  // 数える招待が上限 (user.inviteLimit, なければ defaultLimit) 未満のときだけ保存する. 保存したら true.
  // inviter のユーザーがいなければ (退会した後など) 保存しない
  insertInviteIfUnderLimit(
    invite: NewInvite,
    defaultLimit: number,
    now: Date,
  ): ResultAsync<boolean, AppError>;

  // inviter が発行した未使用の招待を消す. 当てはまるものがなくても成功
  deleteUnusedInvite(
    id: InviteId,
    inviter: UserId,
  ): ResultAsync<void, AppError>;

  // 使える招待か
  isUsableInvite(hash: TokenHash, now: Date): ResultAsync<boolean, AppError>;

  // 使える招待なら, 使用済み (used_at = now) にする. 使用済みにしたら true
  claimInvite(hash: TokenHash, now: Date): ResultAsync<boolean, AppError>;

  // 招待を使ったユーザーを記録する
  setInvitedUser(hash: TokenHash, user: UserId): ResultAsync<void, AppError>;

  // 引き継ぎリンク (account_claims) が使えるなら使用済み (used_at = now) にし, 引き継ぐユーザーの ID を返す. 使えなければ null.
  // 使えるのは, 未使用で期限内で, 引き継ぐユーザーがいて, そのユーザーがまだパスキーを持っていないとき.
  // 確認と使用済みにするのを 1 文で行う (同時に使われても, 成功するのは 1 回だけ)
  consumeAccountClaim(
    hash: TokenHash,
    now: Date,
  ): ResultAsync<UserId | null, AppError>;
}

// ----------------------------------------------------------------------------
// プロフィール・アイコン画像
// ----------------------------------------------------------------------------
/**
 * ユーザーのリポジトリ (user・passkey テーブルは better-auth が管理している. ここで触るのは user のプロフィールと, パスキーの数・削除だけ)
 */
export interface ProfileRepositoryPort {
  // ユーザーのパスキーの数 (passkey テーブルは better-auth が管理している)
  countPasskeys(user: UserId): ResultAsync<number, AppError>;

  // user のパスキーを, ほかにもパスキーがあるときだけ消す. 消したら deleted, 最後の 1 つなら last, user のものでなければ missing.
  // 数の確認と削除は 1 文で行うこと (数えてから消すと, 同時に 2 つ消されたときに 1 つも残らない)
  deletePasskeyUnlessLast(
    user: UserId,
    passkey: PasskeyId,
  ): ResultAsync<PasskeyDeletion, AppError>;

  // user.image. ユーザーがいなければ null
  readImage(user: UserId): ResultAsync<string | null, AppError>;

  // プロフィール (名前・イメージカラー・画像・登録日時). ユーザーがいなければ null
  readProfile(user: UserId): ResultAsync<Profile | null, AppError>;

  // 名前・イメージカラーを変え, updatedAt を now にする. undefined の項目は変えない (color の null は外す)
  updateProfile(
    user: UserId,
    profile: ValidatedProfile,
    now: Date,
  ): ResultAsync<void, AppError>;

  // user.image を差し替え, updatedAt を now にする
  updateImage(
    user: UserId,
    image: string | null,
    now: Date,
  ): ResultAsync<void, AppError>;

  // 退会したユーザーのデータを消す: 発行した未使用の招待.
  // 使用済みの招待の記録は残す. パスキー・セッション・OAuth のトークンは better-auth が user に連動して消す
  deleteUserData(user: UserId): ResultAsync<void, AppError>;
}

/**
 * アイコン画像のストレージ
 */
export interface AvatarStoragePort {
  putAvatar(key: AvatarKey, file: ImageFile): ResultAsync<void, AppError>;
  deleteAvatar(key: AvatarKey): ResultAsync<void, AppError>;
  // 保存されている画像. なければ null
  getAvatar(key: AvatarKey): ResultAsync<AvatarFile | null, AppError>;
}

// ----------------------------------------------------------------------------
// 外部のアプリ (OAuth のクライアント)
// ----------------------------------------------------------------------------
/**
 * 接続中のアプリのリポジトリ (oauthConsent・oauthRefreshToken・oauthAccessToken・oauthClient は better-auth の oauth-provider が管理している)
 */
export interface ConnectionRepositoryPort {
  // user が許可したアプリの一覧 (許可した日時の新しい順)
  listConnectedApps(user: UserId): ResultAsync<ConnectedApp[], AppError>;

  // user が client に与えた許可を取り消す. 同意と, リフレッシュトークン・アクセストークンの記録を消す.
  // 当てはまるものがなくても成功. 発行済みの JWT のアクセストークンは期限 (1 時間) まで使える
  deleteGrant(user: UserId, client: OAuthClientId): ResultAsync<void, AppError>;

  // session (id のセッション) で発行した, 自社のサービス (同意画面を出さないクライアント) のリフレッシュトークンを消す.
  // セッションの行が消える前に呼ぶこと (better-auth は, セッションを消すとトークンの sessionId を空にする).
  // 当てはまるものがなくても成功
  deleteFirstPartyGrantsOfSession(
    session: SessionId,
  ): ResultAsync<void, AppError>;

  // from のセッションで発行したリフレッシュトークン・アクセストークンの記録を, to のセッションのものにする (外部のアプリのものも).
  // from のセッションの行が消える前に呼ぶこと. 当てはまるものがなくても成功
  moveGrantsOfSession(
    from: SessionId,
    to: SessionId,
  ): ResultAsync<void, AppError>;

  // before より前に登録された外部のアプリのうち, 誰の許可もトークンも残っていないものの登録を消し, 消した数を返す.
  // 登録を消すと許可とトークンも連動して消えるので, 残っていないことの確認と削除は 1 文で行うこと.
  // 自社のサービス (同意画面を出さないクライアント) は消さない. 当てはまるものがなくても成功
  deleteUnusedApps(before: Date): ResultAsync<number, AppError>;

  // 自社のサービス (同意画面を出さない, 止めていないクライアント) の一覧
  listFirstPartyServices(): ResultAsync<FirstPartyService[], AppError>;
}
