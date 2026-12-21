import { describe, expect, test } from "bun:test";
import { newEventUsecase } from "./usecase.ts";

describe("newEventUsecase", () => {
  test("イベントのコマンドをまとめて返す", () => {
    const uc = newEventUsecase(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    expect(Object.keys(uc).sort()).toEqual(
      ["publishUserDeleted", "deliverEvents"].sort(),
    );
  });
});
