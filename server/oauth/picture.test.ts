import { describe, expect, test } from "bun:test";
import { absoluteImage } from "./picture.ts";

const ORIGIN = "https://id.example";

describe("absoluteImage", () => {
  test("id に保存したものは、id の origin と印（古いキャッシュを使わせない）を付ける", () => {
    expect(absoluteImage(ORIGIN, "/files/avatars/a.png")).toBe(
      "https://id.example/files/avatars/a.png?v=2",
    );
  });

  test("http(s) の URL はそのまま", () => {
    expect(absoluteImage(ORIGIN, "https://cdn.example/a.png")).toBe(
      "https://cdn.example/a.png",
    );
  });

  test.each([
    [null],
    [undefined],
    [""],
    [1],
    ["javascript:alert(1)"],
    ["data:image/png;base64,AA"],
  ])("ほかは null: %p", (image) => {
    expect(absoluteImage(ORIGIN, image)).toBeNull();
  });
});
