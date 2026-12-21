import { describe, expect, test } from "bun:test";
import { FRESH_AGE_SECONDS } from "../../domain/Member/workflow/account.ts";
import {
  type AdminDenyReason,
  type AdminRequest,
  checkAdminRequest,
  isAdminRequest,
  isAdminToken,
  parseAdminUserIds,
  safeEqual,
} from "./admin-token.ts";

describe("safeEqual", () => {
  test.each([
    ["abc", "abc", true],
    ["abc", "abd", false],
    ["abc", "abcd", false],
    ["", "", true],
    ["あいう", "あいう", true],
  ])("%p と %p → %p", (a, b, want) => {
    expect(safeEqual(a, b)).toBe(want);
  });
});

describe("isAdminToken", () => {
  test("合っていれば true", () => {
    expect(isAdminToken("secret-token", "secret-token")).toBe(true);
  });

  test.each([
    ["違うトークン", "wrong", "secret-token"],
    ["トークンなし", null, "secret-token"],
    ["空のトークン", "", "secret-token"],
    ["ADMIN_TOKEN が無い環境", "secret-token", undefined],
    ["ADMIN_TOKEN が空", "", ""],
  ])("%s なら false", (_, given, expected) => {
    expect(isAdminToken(given, expected)).toBe(false);
  });
});

describe("parseAdminUserIds", () => {
  test.each([
    [undefined, []],
    ["", []],
    ["u1", ["u1"]],
    [" u1 , u2 ,,", ["u1", "u2"]],
  ])("%p → %p", (raw, want) => {
    expect(parseAdminUserIds(raw)).toEqual(want);
  });
});

describe("checkAdminRequest", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const base: AdminRequest = {
    token: "secret-token",
    expectedToken: "secret-token",
    adminUserIds: ["admin1"],
    userId: "admin1",
    sessionCreatedAt: new Date(now.getTime() - 60 * 1000),
    now,
  };

  test("トークン・管理者・ログインし直したばかりのセッションがそろえば許す", () => {
    expect(checkAdminRequest(base)).toBeNull();
    expect(isAdminRequest(base)).toBe(true);
  });

  test("セッションの作成日時は文字列でもよい", () => {
    expect(
      checkAdminRequest({ ...base, sessionCreatedAt: "2026-12-16T11:59:00Z" }),
    ).toBeNull();
  });

  test.each<[string, Partial<AdminRequest>, AdminDenyReason]>([
    ["ADMIN_TOKEN が無い", { expectedToken: undefined }, "disabled"],
    ["ADMIN_USER_IDS が無い", { adminUserIds: [] }, "disabled"],
    ["トークンが違う", { token: "wrong" }, "invalid_token"],
    ["トークンなし", { token: null }, "invalid_token"],
    [
      "未ログイン",
      { userId: undefined, sessionCreatedAt: undefined },
      "not_logged_in",
    ],
    ["管理者ではない", { userId: "member1" }, "not_admin"],
    [
      "セッションが古い",
      { sessionCreatedAt: new Date(now.getTime() - FRESH_AGE_SECONDS * 1000) },
      "session_not_fresh",
    ],
    [
      "セッションの日時が読めない",
      { sessionCreatedAt: "not a date" },
      "session_not_fresh",
    ],
  ])("%s なら断る", (_, patch, want) => {
    const r = { ...base, ...patch };
    expect(checkAdminRequest(r)).toBe(want);
    expect(isAdminRequest(r)).toBe(false);
  });
});
