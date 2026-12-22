import { describe, expect, it } from "bun:test";
import { isErr } from "@nw-union/nw-utils/lib/rslt";
import { unwrap, unwrapErr } from "@nw-union/nw-utils/lib/rslt/testing";
import { newUserId } from "./vo.ts";

// 他のテストで、検証済みの VO を手早く作るためのもの
export const mustUserId = (s: string) => unwrap(newUserId(s));

// ----------------------------------------------------------------------------

describe("newUserId", () => {
  it("空でない文字列の場合, UserId 型となる", () => {
    // Act:
    const actual = newUserId("abcDEF123");

    // Assert:
    expect<string>(unwrap(actual)).toBe("abcDEF123");
  });

  it("空文字の場合, ValidationError となる", () => {
    // Act:
    const actual = newUserId("");

    // Assert:
    expect(unwrapErr(actual).type).toBe("ValidationError");
  });

  it("文字列でない場合, ValidationError となる", () => {
    // Act:
    const actual = newUserId(undefined);

    // Assert:
    expect(isErr(actual)).toBeTrue();
  });
});
