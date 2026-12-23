import { describe, expect, it } from "bun:test";
import { isErr } from "@nw-union/nw-utils/lib/rslt";
import {
  errAsync,
  okAsync,
  unwrap,
  unwrapErr,
} from "@nw-union/nw-utils/lib/rslt/testing";
import { newDatabaseError, newStorageError } from "../../shared/error.ts";
import type { ClockPort } from "../../shared/port.ts";
import type { AvatarStoragePort, ProfileRepositoryPort } from "../port.ts";
import type { PasskeyDeletion } from "../type.ts";
import {
  decidePasskeySetup,
  ensureFreshSession,
  FRESH_AGE_SECONDS,
  newAccountWorkflow,
  toDeletionResult,
} from "./account.ts";

// ----------------------------------------------------------------------------
// Fake・テストデータ
// ----------------------------------------------------------------------------
const NOW = new Date("2026-11-01T00:00:00Z");

const OLD_KEY = `${"00".repeat(16)}.webp`;

const clock: ClockPort = { now: () => NOW };

const newFakes = (
  init: {
    image?: string | null;
    failDelete?: boolean;
    deletion?: PasskeyDeletion;
  } = {},
) => {
  const images = new Map<string, string | null>([
    ["user1", init.image ?? null],
  ]);
  const updates: { user: string; image: string | null; now: Date }[] = [];
  const deletedUsers: string[] = [];
  const deletedPasskeys: [string, string][] = [];
  const put: string[] = [];
  const removed: string[] = [];

  const repo: ProfileRepositoryPort = {
    countPasskeys: () => okAsync(0),
    deletePasskeyUnlessLast: (user, passkey) => {
      deletedPasskeys.push([user, passkey]);
      return okAsync(init.deletion ?? "deleted");
    },
    readImage: (user) => okAsync(images.get(user) ?? null),
    readProfile: notUsed,
    updateProfile: notUsed,
    updateImage: (user, image, now) => {
      images.set(user, image);
      updates.push({ user, image, now });
      return okAsync(undefined);
    },
    deleteUserData: (user) => {
      deletedUsers.push(user);
      return okAsync(undefined);
    },
  };
  const storage: AvatarStoragePort = {
    putAvatar: (key) => {
      put.push(key);
      return okAsync(undefined);
    },
    deleteAvatar: (key) => {
      if (init.failDelete) return errAsync(newStorageError("boom"));
      removed.push(key);
      return okAsync(undefined);
    },
    getAvatar: () => okAsync(null),
  };
  return {
    wf: newAccountWorkflow(repo, storage, clock),
    repo,
    storage,
    updates,
    deletedUsers,
    deletedPasskeys,
    put,
    removed,
  };
};

// テストで使わないリポジトリのメソッド. 呼ばれたら失敗させる
const notUsed = (): never => {
  throw new Error("このテストでは使わない");
};

// 保存されている画像のキー
const KEY = `${"a".repeat(32)}.png`;

const body = new ReadableStream();

const newQueryFakes = (passkeys = 0, failGet = false) => {
  const repo: ProfileRepositoryPort = {
    countPasskeys: (user) => okAsync(user === "user1" ? passkeys : 0),
    deletePasskeyUnlessLast: notUsed,
    readImage: notUsed,
    readProfile: notUsed,
    updateProfile: notUsed,
    updateImage: notUsed,
    deleteUserData: notUsed,
  };
  const storage: AvatarStoragePort = {
    putAvatar: notUsed,
    deleteAvatar: notUsed,
    getAvatar: (key) =>
      failGet
        ? errAsync(newStorageError("boom"))
        : okAsync(
            key === KEY
              ? {
                  type: "AvatarFile",
                  body,
                  contentType: "image/png",
                  etag: '"e1"',
                }
              : null,
          ),
  };
  return newAccountWorkflow(repo, storage, clock);
};

// ----------------------------------------------------------------------------
// cleanupDeletedUser
// ----------------------------------------------------------------------------
describe("cleanupDeletedUser", () => {
  it("アイコン画像と, ユーザーのデータを消す", async () => {
    // Arrange:
    const { wf, removed, deletedUsers } = newFakes();

    // Act:
    const actual = await wf.cleanupDeletedUser({
      userId: "user1",
      image: `/files/avatars/${OLD_KEY}`,
    });

    // Assert:
    expect(isErr(actual)).toBeFalse();
    expect(removed).toEqual([OLD_KEY]);
    expect(deletedUsers).toEqual(["user1"]);
  });

  it("アイコン画像を消せなくても, ユーザーのデータは消す", async () => {
    // Arrange:
    const { wf, deletedUsers } = newFakes({ failDelete: true });

    // Act:
    await wf.cleanupDeletedUser({
      userId: "user1",
      image: `/files/avatars/${OLD_KEY}`,
    });

    // Assert:
    expect(deletedUsers).toEqual(["user1"]);
  });

  it("DB エラーの場合, DatabaseError を返す", async () => {
    // Arrange:
    const { repo, storage } = newFakes();
    const wf = newAccountWorkflow(
      { ...repo, deleteUserData: () => errAsync(newDatabaseError("boom")) },
      storage,
      clock,
    );

    // Act:
    const actual = await wf.cleanupDeletedUser({
      userId: "user1",
      image: null,
    });

    // Assert:
    expect(unwrapErr(actual).type).toBe("DatabaseError");
  });
});

// ----------------------------------------------------------------------------
// deletePasskey
// ----------------------------------------------------------------------------
describe("deletePasskey", () => {
  const cmd = { userId: "user1", passkeyId: "pk1", sessionCreatedAt: NOW };

  it("本人のパスキーを消す", async () => {
    const { wf, deletedPasskeys } = newFakes();
    expect(isErr(await wf.deletePasskey(cmd))).toBeFalse();
    expect(deletedPasskeys).toEqual([["user1", "pk1"]]);
  });

  it("ログインから時間がたっていれば, 消さずに SESSION_NOT_FRESH を返す", async () => {
    // Arrange:
    const { wf, deletedPasskeys } = newFakes();

    // Act:
    const actual = await wf.deletePasskey({
      ...cmd,
      sessionCreatedAt: new Date(NOW.getTime() - 11 * 60 * 1000),
    });

    // Assert:
    expect(unwrapErr(actual)).toMatchObject({
      type: "ForbiddenError",
      code: "SESSION_NOT_FRESH",
    });
    expect(deletedPasskeys).toEqual([]);
  });

  it.each([[undefined], [""], [1], [{ id: "pk1" }]])(
    "ID が正しくなければ ValidationError: %p",
    async (passkeyId) => {
      const { wf, deletedPasskeys } = newFakes();
      const actual = await wf.deletePasskey({ ...cmd, passkeyId });
      expect(unwrapErr(actual).type).toBe("ValidationError");
      expect(deletedPasskeys).toEqual([]);
    },
  );

  it("最後のパスキーなら ValidationError", async () => {
    const actual = await newFakes({ deletion: "last" }).wf.deletePasskey(cmd);
    expect(unwrapErr(actual).type).toBe("ValidationError");
  });
});

// ----------------------------------------------------------------------------
// checkOAuthConsent
// ----------------------------------------------------------------------------
describe("checkOAuthConsent", () => {
  it("ログインし直したばかりなら受け付ける", async () => {
    // Act:
    const actual = await newFakes().wf.checkOAuthConsent({
      sessionCreatedAt: new Date(NOW.getTime() - 60 * 1000),
    });

    // Assert:
    expect(isErr(actual)).toBeFalse();
  });

  it("ログインから時間がたっていれば, SESSION_NOT_FRESH の ForbiddenError となる", async () => {
    // Act:
    const actual = await newFakes().wf.checkOAuthConsent({
      sessionCreatedAt: new Date(NOW.getTime() - 11 * 60 * 1000),
    });

    // Assert:
    expect(unwrapErr(actual)).toMatchObject({
      type: "ForbiddenError",
      code: "SESSION_NOT_FRESH",
    });
  });
});

// ----------------------------------------------------------------------------
// hasPasskey
// ----------------------------------------------------------------------------
describe("hasPasskey", () => {
  it.each([
    [0, false],
    [1, true],
    [3, true],
  ])("パスキーが %d 個なら %p", async (passkeys, expected) => {
    // Act:
    const actual = await newQueryFakes(passkeys).hasPasskey({
      userId: "user1",
    });

    // Assert:
    expect(unwrap(actual)).toEqual({ hasPasskey: expected });
  });
});

// ----------------------------------------------------------------------------
// Step
// ----------------------------------------------------------------------------
describe("ensureFreshSession", () => {
  const now = new Date("2026-11-01T00:10:00Z");

  it("10 分より前に作られたセッションなら受け付ける", () => {
    const fresh = new Date(now.getTime() - (FRESH_AGE_SECONDS - 1) * 1000);
    expect(isErr(ensureFreshSession(fresh, now))).toBeFalse();
  });

  it("10 分以上たっていれば, SESSION_NOT_FRESH の ForbiddenError となる", () => {
    const stale = new Date(now.getTime() - FRESH_AGE_SECONDS * 1000);
    expect(unwrapErr(ensureFreshSession(stale, now))).toMatchObject({
      type: "ForbiddenError",
      message: "Session is not fresh",
      code: "SESSION_NOT_FRESH",
    });
  });
});

describe("toDeletionResult", () => {
  it("消したら成功", () => {
    expect(isErr(toDeletionResult("deleted"))).toBeFalse();
  });

  it("最後のパスキーは, 理由を画面に出せる ValidationError", () => {
    expect(unwrapErr(toDeletionResult("last"))).toMatchObject({
      type: "ValidationError",
      details: [
        "passkey: 最後のパスキーは削除できません（ログインできなくなります）",
      ],
    });
  });

  it("見つからなければ NotFoundError", () => {
    expect(unwrapErr(toDeletionResult("missing")).type).toBe("NotFoundError");
  });
});

// ----------------------------------------------------------------------------
// decidePasskeySetup・getPasskeySetup
// ----------------------------------------------------------------------------
describe("decidePasskeySetup", () => {
  const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);

  it.each([
    [1, FRESH_AGE_SECONDS * 2, "done"],
    [0, FRESH_AGE_SECONDS - 1, "ready"],
    [0, FRESH_AGE_SECONDS, "expired"],
  ] as const)(
    "パスキー %p 個・ログインから %p 秒なら %p",
    (count, seconds, expected) => {
      expect(decidePasskeySetup(count, ago(seconds), NOW).status).toBe(
        expected,
      );
    },
  );

  it("getPasskeySetup は, パスキーを数えて状態を返す", async () => {
    const actual = await newFakes().wf.getPasskeySetup({
      userId: "user1",
      sessionCreatedAt: NOW,
    });
    expect(unwrap(actual)).toEqual({ status: "ready" });
  });
});
