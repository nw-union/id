import { describe, expect, it } from "bun:test";
import {
  errAsync,
  okAsync,
  unwrap,
  unwrapErr,
} from "@nw-union/nw-utils/lib/rslt/testing";
import { newDatabaseError } from "../../shared/error.ts";
import type { ClockPort } from "../../shared/port.ts";
import { mustUserId } from "../../shared/vo.test.ts";
import type { UserId } from "../../shared/vo.ts";
import { createTokenHash, type InviteToken } from "../vo.ts";
import { ensureClaimed, newClaimWorkflow } from "./claim.ts";

// ----------------------------------------------------------------------------
// Fake・テストデータ
// ----------------------------------------------------------------------------
const NOW = new Date("2026-12-22T00:00:00Z");
const TOKEN = "ABCDEFGHJKMNPQRS";
const TOKEN_HASH = await createTokenHash(TOKEN as InviteToken);
const clock: ClockPort = { now: () => NOW };

const newFakes = (
  init: { claims?: Map<string, UserId>; fail?: boolean } = {},
) => {
  const claims = init.claims ?? new Map([[TOKEN_HASH, mustUserId("user1")]]);
  const consumed: { hash: string; now: Date }[] = [];
  const wf = newClaimWorkflow(
    {
      consumeAccountClaim: (hash, now) => {
        if (init.fail) return errAsync(newDatabaseError("update"));
        consumed.push({ hash, now });
        const user = claims.get(hash) ?? null;
        claims.delete(hash);
        return okAsync(user);
      },
    },
    clock,
  );
  return { wf, consumed };
};

// ----------------------------------------------------------------------------
// Step
// ----------------------------------------------------------------------------
describe("ensureClaimed", () => {
  it("ユーザーがいれば, その ID", () => {
    expect(unwrap(ensureClaimed(mustUserId("user1")))).toBe(
      mustUserId("user1"),
    );
  });

  it("いなければ ValidationError", () => {
    expect(unwrapErr(ensureClaimed(null)).type).toBe("ValidationError");
  });
});

// ----------------------------------------------------------------------------
// redeemAccountClaim
// ----------------------------------------------------------------------------
describe("redeemAccountClaim", () => {
  it("使えるリンクなら, ハッシュで使用済みにして, 引き継ぐユーザーの ID を返す", async () => {
    // Arrange:
    const { wf, consumed } = newFakes();

    // Act: 小文字・ハイフン入りでも同じトークンとして扱う
    const actual = await wf.redeemAccountClaim({
      token: "abcd-efgh-jkmn-pqrs",
    });

    // Assert:
    expect(unwrap(actual)).toEqual({ userId: "user1" });
    expect(consumed).toEqual([{ hash: TOKEN_HASH, now: NOW }]);
  });

  it("2 回目は使えない", async () => {
    const { wf } = newFakes();
    await wf.redeemAccountClaim({ token: TOKEN });
    const actual = await wf.redeemAccountClaim({ token: TOKEN });
    expect(unwrapErr(actual)).toMatchObject({
      type: "ValidationError",
      details: ["token: 引き継ぎリンクが正しくないか、期限切れです"],
    });
  });

  it.each([undefined, 123, "", "short", "ABCDEFGHJKMNPQRSX"])(
    "形の違うトークン (%p) は, DB を見ずに同じエラー",
    async (token) => {
      const { wf, consumed } = newFakes();
      const actual = await wf.redeemAccountClaim({ token });
      expect(unwrapErr(actual)).toMatchObject({
        type: "ValidationError",
        details: ["token: 引き継ぎリンクが正しくないか、期限切れです"],
      });
      expect(consumed).toEqual([]);
    },
  );

  it("DB のエラーはそのまま返す", async () => {
    const actual = await newFakes({ fail: true }).wf.redeemAccountClaim({
      token: TOKEN,
    });
    expect(unwrapErr(actual).type).toBe("DatabaseError");
  });
});
