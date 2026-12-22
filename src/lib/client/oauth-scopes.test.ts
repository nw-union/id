import { describe, expect, test } from "bun:test";
import { connectedAppLabel } from "./oauth-scopes.ts";

describe("connectedAppLabel", () => {
  test.each([
    ["Claude", ["soko:read", "offline_access"], "Claude (Soko)"],
    ["Claude", ["workflowz:read", "workflowz:write"], "Claude (WorkFlowz)"],
    ["Claude", ["soko:read", "workflowz:read"], "Claude (Soko・WorkFlowz)"],
    // サービスのスコープがなければ、名前だけ
    ["Claude", ["offline_access"], "Claude"],
    [null, ["soko:read"], "名前のないアプリ (Soko)"],
  ])("%p, %p → %p", (name, scopes, expected) => {
    expect(connectedAppLabel({ name, scopes })).toBe(expected);
  });
});
