import { describe, expect, it } from "bun:test";
import { match } from "@nw-union/nw-utils/lib/match";
import { unwrapErr } from "@nw-union/nw-utils/lib/rslt/testing";
import { newVo, v } from "@nw-union/nw-utils/lib/vo";
import {
  type AppError,
  firstDetail,
  isInternalError,
  mergeValidationError,
  newConflictError,
  newDatabaseError,
  newExternalError,
  newForbiddenError,
  newNotFoundError,
  newStorageError,
  newValidationErrorWithMessage,
  ValidationError,
} from "./error.ts";

describe("エラー", () => {
  it("標準の Error で, type・name・message を持つ", () => {
    // Act:
    const actual = newForbiddenError(
      "Session is not fresh",
      "SESSION_NOT_FRESH",
    );

    // Assert:
    expect(actual).toBeInstanceOf(Error);
    expect(actual.type).toBe("ForbiddenError");
    expect(actual.name).toBe("ForbiddenError");
    expect(actual.message).toBe("Session is not fresh");
    expect(actual.code).toBe("SESSION_NOT_FRESH");
    expect(actual.stack).toContain("ForbiddenError: Session is not fresh");
  });

  it("内部のエラーは cause に元の例外を持つ", () => {
    // Arrange:
    const cause = new Error("D1_ERROR");

    // Act:
    const actual = newDatabaseError("failed to insert", cause);

    // Assert:
    expect(actual.type).toBe("DatabaseError");
    expect(actual.cause).toBe(cause);
  });

  it("type で網羅的に分岐できる", () => {
    const status = (e: AppError) =>
      match(e)
        .with({ type: "ValidationError" }, () => 400)
        .with({ type: "NotFoundError" }, () => 404)
        .with({ type: "ForbiddenError" }, () => 403)
        .with({ type: "ConflictError" }, () => 409)
        .with({ type: "DatabaseError" }, () => 500)
        .with({ type: "StorageError" }, () => 500)
        .with({ type: "ExternalError" }, () => 502)
        .exhaustive();

    expect(status(newValidationErrorWithMessage("name", "x"))).toBe(400);
    expect(status(newNotFoundError("x"))).toBe(404);
    expect(status(newForbiddenError("x"))).toBe(403);
    expect(status(newConflictError("x"))).toBe(409);
    expect(status(newDatabaseError("x"))).toBe(500);
    expect(status(newStorageError("x"))).toBe(500);
    expect(status(newExternalError("x"))).toBe(502);
  });
});

describe("isInternalError", () => {
  it("DB・ストレージ・外部サービスのエラーだけ true", () => {
    expect(isInternalError(newDatabaseError("x"))).toBeTrue();
    expect(isInternalError(newStorageError("x"))).toBeTrue();
    expect(isInternalError(newExternalError("x"))).toBeTrue();
    expect(
      isInternalError(newValidationErrorWithMessage("a", "x")),
    ).toBeFalse();
    expect(isInternalError(newNotFoundError("x"))).toBeFalse();
    expect(isInternalError(newForbiddenError("x"))).toBeFalse();
    expect(isInternalError(newConflictError("x"))).toBeFalse();
  });
});

describe("newValidationErrorWithMessage", () => {
  it("details を lib/vo と同じ「フィールド名: 文言」の形にする", () => {
    // Act:
    const actual = newValidationErrorWithMessage("color", "形式が違います");

    // Assert:
    expect(actual).toBeInstanceOf(ValidationError);
    expect(actual.details).toEqual(["color: 形式が違います"]);
  });
});

describe("firstDetail", () => {
  it("最初の details から, フィールド名を除いた文言を返す", () => {
    // Arrange:
    const e = mergeValidationError([
      newValidationErrorWithMessage("name", "名前を入力してください"),
      newValidationErrorWithMessage("color", "形式が違います"),
    ]);

    // Act & Assert:
    expect(firstDetail(e)).toBe("名前を入力してください");
  });

  it("lib/vo の newVo のエラーからも文言を取り出せる", () => {
    // Arrange:
    const e = unwrapErr(newVo("Name", v.chain(v.string, v.minLength(1)))(""));

    // Act & Assert:
    expect(firstDetail(e)).toStartWith("Invalid length");
  });

  it("details がなければ message を返す", () => {
    expect(firstDetail(new ValidationError("bad request"))).toBe("bad request");
  });
});

describe("mergeValidationError", () => {
  it("複数のエラーの details を順に連結する", () => {
    // Act:
    const actual = mergeValidationError([
      newValidationErrorWithMessage("name", "a"),
      newValidationErrorWithMessage("color", "b"),
      newValidationErrorWithMessage("name", "c"),
    ]);

    // Assert:
    expect(actual.type).toBe("ValidationError");
    expect(actual.details).toEqual(["name: a", "color: b", "name: c"]);
  });
});
