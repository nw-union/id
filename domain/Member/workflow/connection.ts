// ワークフロー: 外部のアプリ・自社のサービス (RevokeConnectedApp 外部のアプリへの許可を取り消す・RevokeSessionGrants ログアウトしたセッションから自社のサービスへの許可を取り消す・接続中のアプリの一覧・自社のサービスの一覧と origin)
// 外部のアプリは MCP のクライアント (Claude・ChatGPT など). 自社のサービスは soko など, net でログインするサービス.
// どちらの許可も better-auth の oauth-provider が OAuth (OIDC) で発行する
import { sequence, stepAsync } from "@nw-union/nw-utils/lib/rslt";
import { newUserId } from "../../shared/vo.ts";
import type { MemberUsecase } from "../api.ts";
import { convToConnectedAppDto, convToServiceDto } from "../converter.ts";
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
  | "listFirstPartyServices"
>;

// ----------------------------------------------------------------------------
// Step
// ----------------------------------------------------------------------------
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
): Pick<
  MemberUsecase,
  | "revokeConnectedApp"
  | "revokeSessionGrants"
  | "listConnectedApps"
  | "listServices"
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
   * 自社のサービスの一覧
   */
  listServices: () =>
    stepAsync(
      // Step 1. DB 取得
      r.listFirstPartyServices(),
      // Step 2. View に組み立てる
      (services) => ({ services: services.map(convToServiceDto) }),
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
