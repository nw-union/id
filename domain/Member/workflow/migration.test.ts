import { describe, expect, it } from "bun:test";
import {
  errAsync,
  okAsync,
  unwrap,
  unwrapErr,
} from "../../../lib/rslt-test.ts";
import { newExternalError } from "../../shared/error.ts";
import { mustVo, newUserId } from "../../shared/vo.ts";
import type { MigrationSourcePort } from "../port.ts";
import { newMigrationWorkflow, validateMigrationCode } from "./migration.ts";

const CODE = "abcdefghijklmnop_-0123456789";

const newFakes = (answer: "user" | "invalid" | "down" = "user") => {
  const asked: string[] = [];
  const source: MigrationSourcePort = {
    redeem: (code) => {
      asked.push(code);
      if (answer === "down") return errAsync(newExternalError("soko"));
      return okAsync(answer === "user" ? mustVo(newUserId("user1")) : null);
    },
  };
  return { wf: newMigrationWorkflow(source), asked };
};

describe("validateMigrationCode", () => {
  it("base64url の文字の 16〜128 文字なら通す", () => {
    expect<string>(unwrap(validateMigrationCode(CODE))).toBe(CODE);
  });

  it.each([["short"], ["x".repeat(129)], ["has space in it!!!"], [123]])(
    "正しくなければ ValidationError (%p)",
    (code) => {
      expect(unwrapErr(validateMigrationCode(code)).type).toBe(
        "ValidationError",
      );
    },
  );
});

describe("redeemMigrationCode", () => {
  it("soko が答えたユーザー ID を返す", async () => {
    // Arrange:
    const { wf, asked } = newFakes();

    // Act:
    const actual = await wf.redeemMigrationCode({ code: CODE });

    // Assert:
    expect(unwrap(actual)).toEqual({ userId: "user1" });
    expect(asked).toEqual([CODE]);
  });

  it("使えないコードなら, 理由を教えずに ValidationError", async () => {
    const actual = await newFakes("invalid").wf.redeemMigrationCode({
      code: CODE,
    });
    expect(unwrapErr(actual).type).toBe("ValidationError");
  });

  it("形式が違えば soko に聞かずに ValidationError", async () => {
    // Arrange:
    const { wf, asked } = newFakes();

    // Act:
    const actual = await wf.redeemMigrationCode({ code: "bad" });

    // Assert:
    expect(unwrapErr(actual).type).toBe("ValidationError");
    expect(asked).toEqual([]);
  });

  it("soko に届かなければ ExternalError", async () => {
    const actual = await newFakes("down").wf.redeemMigrationCode({
      code: CODE,
    });
    expect(unwrapErr(actual).type).toBe("ExternalError");
  });

  it("移行の設定がなければ NotFoundError", async () => {
    const actual = await newMigrationWorkflow(null).redeemMigrationCode({
      code: CODE,
    });
    expect(unwrapErr(actual).type).toBe("NotFoundError");
  });
});
