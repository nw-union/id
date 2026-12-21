import type { UserId } from "../shared/vo.ts";
import type {
  HexColor,
  InviteToken,
  OAuthClientId,
  TokenHash,
  UserName,
} from "./vo.ts";

// ----------------------------------------------------------------------------
// 招待
// ----------------------------------------------------------------------------
/**
 * 発行する招待 (まだ保存していない)
 *
 * token は発行した本人に見せるためだけに持つ. 保存するのは tokenHash だけ
 */
export interface NewInvite {
  readonly type: "NewInvite";
  readonly token: InviteToken;
  readonly tokenHash: TokenHash;
  readonly inviterUserId: UserId;
  readonly expiresAt: Date;
}

/**
 * 発行済みの招待 (一覧に出すもの)
 *
 * 日時は SQLite の "YYYY-MM-DD HH:MM:SS" (UTC) のまま持つ
 */
export interface IssuedInvite {
  readonly type: "IssuedInvite";
  readonly id: number;
  readonly createdAt: string;
  // 空なら無期限
  readonly expiresAt: string | null;
  // 空なら未使用
  readonly usedAt: string | null;
  // 使ったユーザーの名前. 未使用やユーザー削除済みなら空
  readonly usedByName: string | null;
}

/**
 * 招待の利用状況 (発行上限の判断に使う)
 */
export interface InviteUsage {
  readonly type: "InviteUsage";
  // user.inviteLimit. 値がなければ null (初期値を使う)
  readonly limit: number | null;
  // 数える招待の数 (InviteRepositoryPort の「数える招待」を参照)
  readonly used: number;
}

// ----------------------------------------------------------------------------
// プロフィール・アイコン画像
// ----------------------------------------------------------------------------
/**
 * 検証済みの画像ファイル
 */
export interface ImageFile {
  readonly type: "ImageFile";
  readonly ext: "jpg" | "png" | "webp";
  readonly contentType: "image/jpeg" | "image/png" | "image/webp";
  readonly bytes: Uint8Array;
}

/**
 * 保存されているアイコン画像 (配信するもの)
 */
export interface AvatarFile {
  readonly type: "AvatarFile";
  readonly body: ReadableStream;
  // 保存したときの Content-Type. わからなければ null
  readonly contentType: string | null;
  readonly etag: string;
}

/**
 * 本人のプロフィール (アカウントの API で返すもの)
 *
 * color・image は保存されている値のまま (未設定なら null)
 */
export interface Profile {
  readonly type: "Profile";
  readonly id: UserId;
  readonly name: string;
  readonly color: string | null;
  readonly image: string | null;
  readonly joinedAt: Date;
}

/**
 * 検証済みのプロフィールの入力 (登録・更新で本人が送ってくるもの)
 *
 * 送られてこなかった項目は undefined のまま (変更しない). color の null はイメージカラーを外す
 */
export interface ValidatedProfile {
  readonly type: "ValidatedProfile";
  readonly name?: UserName;
  readonly color?: HexColor | null;
}

// ----------------------------------------------------------------------------
// 外部のアプリ (OAuth のクライアント)
// ----------------------------------------------------------------------------
/**
 * 接続中のアプリ (本人が許可した OAuth のクライアント)
 *
 * 名前・URL はクライアントが登録のときに名乗ったもの (自己申告)
 */
export interface ConnectedApp {
  readonly type: "ConnectedApp";
  readonly clientId: OAuthClientId;
  readonly name: string | null;
  readonly uri: string | null;
  // 許可したスコープ
  readonly scopes: string[];
  // 許可した日時 (同意を更新したら, その日時)
  readonly consentedAt: Date;
  // 最後にトークンを発行・更新した日時. なければ null
  readonly lastUsedAt: Date | null;
}

/**
 * 自社のサービス (soko など. net でログインするサービス)
 *
 * 同意画面を出さない OAuth のクライアント (oauthClient.skipConsent). エンジニアが scripts/register-client.mjs で登録する
 */
export interface FirstPartyService {
  readonly type: "FirstPartyService";
  readonly clientId: OAuthClientId;
  readonly name: string | null;
  // 一言の説明 (登録のときの metadata.description). なければ null
  readonly description: string | null;
  // サービスのトップの URL. なければ null
  readonly uri: string | null;
  // ログインの戻り先・ログアウト後の戻り先
  readonly redirectUris: string[];
  readonly postLogoutRedirectUris: string[];
}
