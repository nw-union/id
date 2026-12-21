// 管理用の操作（自社のサービスのクライアントの登録など）を許すかどうか。auth.ts（Void の CLI から Node で読まれる）からも使う。
// 次の 3 つがすべてそろったときだけ許す（isAdminRequest）。ADMIN_TOKEN か ADMIN_USER_IDS が無い環境では誰も呼べない
//   - ヘッダー ADMIN_TOKEN_HEADER（か Bearer）に ADMIN_TOKEN を付けている
//   - ログインしているのが、ADMIN_USER_IDS に書いたユーザー
//   - そのセッションが、パスキーでログインし直したばかり（FRESH_AGE_SECONDS 以内）
// トークンだけが漏れても、管理者のパスキーがなければ使えない。自社のクライアントは skip_consent（同意なしでログインさせられる）なので、ここを厳しくする

import { FRESH_AGE_SECONDS } from "../../domain/Member/workflow/account.ts";

/** 管理用のトークンを載せるヘッダー */
export const ADMIN_TOKEN_HEADER = "x-net-admin-token";

const encoder = new TextEncoder();

/** 長さ以外は一定の時間で比べる（比べ方でトークンが推測されないように） */
export const safeEqual = (a: string, b: string): boolean => {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
};

/** 管理用のトークンが合っているか。expected（ADMIN_TOKEN）が無ければ常に false */
export const isAdminToken = (
  given: string | null | undefined,
  expected: string | null | undefined,
): boolean => !!expected && !!given && safeEqual(given, expected);

/** 環境変数 ADMIN_USER_IDS（カンマ区切り）を読む. 空の要素は捨てる */
export const parseAdminUserIds = (raw: string | null | undefined): string[] =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");

export type AdminRequest = {
  /** 要求に付いていた管理用のトークン */
  token: string | null | undefined;
  /** ADMIN_TOKEN */
  expectedToken: string | null | undefined;
  /** ADMIN_USER_IDS（parseAdminUserIds の結果） */
  adminUserIds: readonly string[];
  /** ログインしているユーザー. 未ログインなら undefined */
  userId: string | null | undefined;
  /** そのセッションを作った日時. 未ログインなら undefined */
  sessionCreatedAt: Date | string | null | undefined;
  now: Date;
};

export type AdminDenyReason =
  | "disabled"
  | "invalid_token"
  | "not_logged_in"
  | "not_admin"
  | "session_not_fresh";

/**
 * 管理用の操作を許すか. 許すなら null, 断るならその理由
 */
export const checkAdminRequest = (r: AdminRequest): AdminDenyReason | null => {
  if (!r.expectedToken || r.adminUserIds.length === 0) return "disabled";
  if (!isAdminToken(r.token, r.expectedToken)) return "invalid_token";
  if (!r.userId || !r.sessionCreatedAt) return "not_logged_in";
  if (!r.adminUserIds.includes(r.userId)) return "not_admin";
  const created = new Date(r.sessionCreatedAt).getTime();
  if (
    Number.isNaN(created) ||
    r.now.getTime() - created >= FRESH_AGE_SECONDS * 1000
  )
    return "session_not_fresh";
  return null;
};

/** 管理用の操作を許すか（checkAdminRequest が null か） */
export const isAdminRequest = (r: AdminRequest): boolean =>
  checkAdminRequest(r) === null;
