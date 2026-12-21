import { describe, expect, test } from "bun:test";
import { parseScopes } from "./connection.ts";

describe("parseScopes", () => {
  test.each([
    // D1 に入っている形（JSON の文字列の JSON の文字列）
    [
      '"[\\"soko:read\\",\\"offline_access\\"]"',
      ["soko:read", "offline_access"],
    ],
    ['["soko:read","offline_access"]', ["soko:read", "offline_access"]],
    ["soko:read offline_access", ["soko:read", "offline_access"]],
    ["", []],
    [null, []],
  ])("%p → %p", (raw, expected) => {
    expect(parseScopes(raw)).toEqual(expected);
  });
});
