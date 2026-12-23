// ワークフロー: 外部のアプリ・自社のサービス (RevokeConnectedApp 外部のアプリへの許可を取り消す・RevokeSessionGrants ログアウトしたセッションから自社のサービスへの許可を取り消す・MoveSessionGrants ログインし直したセッションに許可を付け替える・CleanupUnusedApps 使われていない外部のアプリの登録を消す・接続中のアプリの一覧・自社のサービスの origin)
// 外部のアプリは MCP のクライアント (Claude・ChatGPT など). 自社のサービスは soko など, id でログインするサービス.
// どちらの許可も better-auth の oauth-provider が OAuth (OIDC) で発行する
import { sequence, stepAsync } from "@nw-union/nw-utils/lib/rslt";
import type { ClockPort } from "../../shared/port.ts";
import { newUserId } from "../../shared/vo.ts";
import type { MemberUsecase } from "../api.ts";
import { convToConnectedAppDto } from "../converter.ts";
import type { ConnectionRepositoryPort } from "../port.ts";
import type { FirstPartyService } from "../type.ts";
import { newOAuthClientId, newSessionId } from "../vo.ts";

// ----------------------------------------------------------------------------
// 依存
// ----------------------------------------------------------------------------
type ConnectionRepository = Pick<
  ConnectionRepositoryPort,
  | "listConnectedApps"
  | "deleteGrant"
  | "deleteFirstPartyGrantsOfSession"
  | "moveGrantsOfSession"
  | "deleteUnusedApps"
  | "listFirstPartyServices"
>;

// ----------------------------------------------------------------------------
// Step
// ----------------------------------------------------------------------------
/** 使われていないアプリの登録を残しておく時間. 接続の途中 (登録してから同意するまで) のものを消さないため */
const UNUSED_APP_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * この日時より前に登録されたアプリを, 使われていなければ消してよい
 */
export const unusedAppCutoff = (now: Date): Date =>
  new Date(now.getTime() - UNUSED_APP_GRACE_MS);

/**
 * 自社のサービスに登録した戻り先・ログアウト後の戻り先の origin (重複なし). URL でないものは無視する
 */
export const collectFirstPartyOrigins = (
  services: readonly FirstPartyService[],
): string[] => {
  const origins = services
    .flatMap((s) => [...s.redirectUris, ...s.postLogoutRedirectUris])
    .flatMap((uri) => {
      try {
        return [new URL(uri).origin];
      } catch {
        return [];
      }
    })
    .filter((origin) => origin !== "null");
  return [...new Set(origins)];
};

// ----------------------------------------------------------------------------
// 実装
// ----------------------------------------------------------------------------
export const newConnectionWorkflow = (
  r: ConnectionRepository,
  clock: ClockPort,
): Pick<
  MemberUsecase,
  | "revokeConnectedApp"
  | "revokeSessionGrants"
  | "moveSessionGrants"
  | "cleanupUnusedApps"
  | "listConnectedApps"
  | "listFirstPartyOrigins"
> => ({
  /**
   * 外部のアプリへの許可を取り消す
   */
  revokeConnectedApp: ({ userId, clientId }) =>
    stepAsync(
      // Step 1. バリデーション: [string, unknown] -> [UserId, OAuthClientId]
      sequence([newUserId(userId), newOAuthClientId(clientId)]),
      // Step 2. DB 削除 (同意・トークン)
      ([user, client]) => r.deleteGrant(user, client),
    ),

  /**
   * ログアウトしたセッションから, 自社のサービスに出した許可を取り消す
   */
  revokeSessionGrants: ({ sessionId }) =>
    stepAsync(
      // Step 1. バリデーション: string -> SessionId
      newSessionId(sessionId),
      // Step 2. DB 削除 (リフレッシュトークン)
      r.deleteFirstPartyGrantsOfSession,
    ),

  /**
   * 古いセッションで出した許可を, 新しいセッションに付け替える
   */
  moveSessionGrants: ({ fromSessionId, toSessionId }) =>
    stepAsync(
      // Step 1. バリデーション: [string, string] -> [SessionId, SessionId]
      sequence([newSessionId(fromSessionId), newSessionId(toSessionId)]),
      // Step 2. DB 更新
      ([from, to]) => r.moveGrantsOfSession(from, to),
    ),

  /**
   * 使われていない外部のアプリの登録を消す
   */
  cleanupUnusedApps: () =>
    stepAsync(
      // Step 1. DB 削除 (許可もトークンもない登録)
      r.deleteUnusedApps(unusedAppCutoff(clock.now())),
      // Step 2. Evt に組み立てる
      (deleted) => ({ deleted }),
    ),

  /**
   * 接続中のアプリの一覧
   */
  listConnectedApps: ({ userId }) =>
    stepAsync(
      // Step 1. バリデーション: string -> UserId
      newUserId(userId),
      // Step 2. DB 取得
      r.listConnectedApps,
      // Step 3. View に組み立てる
      (apps) => ({ apps: apps.map(convToConnectedAppDto) }),
    ),

  /**
   * 自社のサービスの origin の一覧
   */
  listFirstPartyOrigins: () =>
    stepAsync(
      // Step 1. DB 取得
      r.listFirstPartyServices(),
      // Step 2. origin を集める
      (services) => ({ origins: collectFirstPartyOrigins(services) }),
    ),
});
