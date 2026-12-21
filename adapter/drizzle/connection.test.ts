import { describe, expect, test } from "bun:test";
import { parseMetadata, parseScopes } from "./connection.ts";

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

describe("parseMetadata", () => {
  test.each([
    // D1 に入っている形（JSON の文字列の JSON の文字列）と、JSON の文字列
    ['"{\\"description\\":\\"動画\\"}"', { description: "動画" }],
    [
      '{"events_uri":"https://soko.nw-union.net/api/net/events"}',
      { events_uri: "https://soko.nw-union.net/api/net/events" },
    ],
    // オブジェクトでなければ空
    ['["a"]', {}],
    ["not json", {}],
    [null, {}],
  ])("%p → %p", (raw, expected) => {
    expect(parseMetadata(raw)).toEqual(expected);
  });
});
