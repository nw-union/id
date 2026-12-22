import { describe, expect, test } from "bun:test";
import { newMemberUsecase } from "./usecase.ts";

describe("newMemberUsecase", () => {
  test("招待とプロフィールのコマンドと Query をまとめて返す", () => {
    const uc = newMemberUsecase(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    expect(Object.keys(uc).sort()).toEqual(
      [
        // Commands: 招待
        "issueInvite",
        "revokeInvite",
        "checkInvite",
        "claimInvite",
        "linkInvitedUser",
        // Commands: 引き継ぎ
        "redeemAccountClaim",
        // Commands: プロフィール・ログイン
        "updateProfile",
        "validateSignUp",
        "changeAvatar",
        "removeAvatar",
        "cleanupDeletedUser",
        "checkPasskeyDeletion",
        "checkOAuthConsent",
        // Commands: 外部のアプリ・自社のサービス
        "revokeConnectedApp",
        "revokeSessionGrants",
        "moveSessionGrants",
        "cleanupUnusedApps",
        // Queries
        "listInvites",
        "getProfile",
        "getDisplayUser",
        "hasPasskey",
        "getPasskeySetup",
        "getAvatarFile",
        "listConnectedApps",
        "listFirstPartyOrigins",
      ].sort(),
    );
  });
});
