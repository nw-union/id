import { describe, expect, test } from "bun:test";
import {
  DCR_SCOPES,
  FIRST_PARTY_SCOPES,
  isExternalAppRequest,
  OFFLINE_ACCESS,
} from "./scope.ts";

describe("isExternalAppRequest", () => {
  test("自社のサービスのログイン（openid あり）は false", () => {
    expect(isExternalAppRequest(FIRST_PARTY_SCOPES)).toBe(false);
    expect(isExternalAppRequest(["openid"])).toBe(false);
  });

  test.each([
    [DCR_SCOPES],
    [["soko:read"]],
    [["workflowz:write", OFFLINE_ACCESS]],
    // 自社のサービスと外部のアプリの両方が使えるスコープだけのときも, 確かめる側に倒す
    [[OFFLINE_ACCESS]],
    [[]],
  ])("外部のアプリの要求（%p）は true", (scopes) => {
    expect(isExternalAppRequest(scopes)).toBe(true);
  });

  test("外部のアプリは openid を登録できない（見分けの前提）", () => {
    expect(DCR_SCOPES).not.toContain("openid");
  });
});
