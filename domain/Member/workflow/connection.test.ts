import { describe, expect, it } from "bun:test";
import {
  errAsync,
  okAsync,
  unwrap,
  unwrapErr,
} from "@nw-union/nw-utils/lib/rslt/testing";
import { newDatabaseError } from "../../shared/error.ts";
import { mustVo } from "../../shared/vo.ts";
import type { ConnectionRepositoryPort } from "../port.ts";
import type { ConnectedApp, FirstPartyService } from "../type.ts";
import { newOAuthClientId } from "../vo.ts";
import {
  collectFirstPartyOrigins,
  newConnectionWorkflow,
  unusedAppCutoff,
} from "./connection.ts";

// ----------------------------------------------------------------------------
// Fake・テストデータ
// ----------------------------------------------------------------------------
const NOW = new Date("2026-12-23T00:00:00Z");

const APP: ConnectedApp = {
  type: "ConnectedApp",
  clientId: mustVo(newOAuthClientId("client1")),
  name: "Claude",
  uri: "https://claude.ai",
  scopes: ["soko:read", "offline_access"],
  consentedAt: new Date("2026-11-01T00:00:00Z"),
  lastUsedAt: null,
};

const SOKO: FirstPartyService = {
  type: "FirstPartyService",
  clientId: mustVo(newOAuthClientId("soko")),
  redirectUris: ["https://soko.nw-union.net/auth/callback"],
  postLogoutRedirectUris: ["https://soko.nw-union.net/"],
};

const newFakes = (
  init: { fail?: boolean; services?: FirstPartyService[] } = {},
) => {
  const deleted: { user: string; client: string }[] = [];
  const deletedSessions: string[] = [];
  const moved: { from: string; to: string }[] = [];
  const cutoffs: Date[] = [];
  const repo: ConnectionRepositoryPort = {
    listConnectedApps: () =>
      init.fail ? errAsync(newDatabaseError("select")) : okAsync([APP]),
    deleteGrant: (user, client) => {
      deleted.push({ user, client });
      return init.fail
        ? errAsync(newDatabaseError("delete"))
        : okAsync(undefined);
    },
    deleteFirstPartyGrantsOfSession: (session) => {
      deletedSessions.push(session);
      return init.fail
        ? errAsync(newDatabaseError("delete"))
        : okAsync(undefined);
    },
    moveGrantsOfSession: (from, to) => {
      moved.push({ from, to });
      return init.fail
        ? errAsync(newDatabaseError("update"))
        : okAsync(undefined);
    },
    deleteUnusedApps: (before) => {
      cutoffs.push(before);
      return init.fail ? errAsync(newDatabaseError("delete")) : okAsync(2);
    },
    listFirstPartyServices: () =>
      init.fail
        ? errAsync(newDatabaseError("select"))
        : okAsync(init.services ?? [SOKO]),
  };
  return {
    wf: newConnectionWorkflow(repo, { now: () => NOW }),
    deleted,
    deletedSessions,
    moved,
    cutoffs,
  };
};

// ----------------------------------------------------------------------------
// moveSessionGrants
// ----------------------------------------------------------------------------
describe("moveSessionGrants", () => {
  it("古いセッションの許可を新しいセッションに付け替える", async () => {
    const { wf, moved } = newFakes();
    unwrap(
      await wf.moveSessionGrants({ fromSessionId: "a", toSessionId: "b" }),
    );
    expect(moved).toEqual([{ from: "a", to: "b" }]);
  });

  it("セッション ID が空なら ValidationError で, 何もしない", async () => {
    const { wf, moved } = newFakes();
    const actual = await wf.moveSessionGrants({
      fromSessionId: "a",
      toSessionId: "",
    });
    expect(unwrapErr(actual).type).toBe("ValidationError");
    expect(moved).toEqual([]);
  });
});

// ----------------------------------------------------------------------------
// revokeSessionGrants
// ----------------------------------------------------------------------------
describe("revokeSessionGrants", () => {
  it("そのセッションで自社のサービスに出した許可を消す", async () => {
    // Arrange:
    const { wf, deletedSessions } = newFakes();

    // Act:
    const actual = await wf.revokeSessionGrants({ sessionId: "session1" });

    // Assert:
    unwrap(actual);
    expect(deletedSessions).toEqual(["session1"]);
  });

  it("セッション ID が空なら ValidationError で, 何も消さない", async () => {
    // Arrange:
    const { wf, deletedSessions } = newFakes();

    // Act:
    const actual = await wf.revokeSessionGrants({ sessionId: "" });

    // Assert:
    expect(unwrapErr(actual).type).toBe("ValidationError");
    expect(deletedSessions).toEqual([]);
  });

  it("DB のエラーはそのまま返す", async () => {
    const actual = await newFakes({ fail: true }).wf.revokeSessionGrants({
      sessionId: "session1",
    });
    expect(unwrapErr(actual).type).toBe("DatabaseError");
  });
});

// ----------------------------------------------------------------------------
// revokeConnectedApp
// ----------------------------------------------------------------------------
describe("revokeConnectedApp", () => {
  it("本人の許可を消す", async () => {
    // Arrange:
    const { wf, deleted } = newFakes();

    // Act:
    const actual = await wf.revokeConnectedApp({
      userId: "user1",
      clientId: "client1",
    });

    // Assert:
    unwrap(actual);
    expect(deleted).toEqual([{ user: "user1", client: "client1" }]);
  });

  it.each([[""], [123], [undefined], ["x".repeat(256)]])(
    "クライアント ID が正しくなければ ValidationError で, 何も消さない (%p)",
    async (clientId) => {
      // Arrange:
      const { wf, deleted } = newFakes();

      // Act:
      const actual = await wf.revokeConnectedApp({ userId: "user1", clientId });

      // Assert:
      expect(unwrapErr(actual).type).toBe("ValidationError");
      expect(deleted).toEqual([]);
    },
  );

  it("DB のエラーはそのまま返す", async () => {
    const actual = await newFakes({ fail: true }).wf.revokeConnectedApp({
      userId: "user1",
      clientId: "client1",
    });
    expect(unwrapErr(actual).type).toBe("DatabaseError");
  });
});

// ----------------------------------------------------------------------------
// cleanupUnusedApps
// ----------------------------------------------------------------------------
describe("unusedAppCutoff", () => {
  it("24 時間前を返す", () => {
    expect(unusedAppCutoff(NOW)).toEqual(new Date("2026-12-22T00:00:00Z"));
  });
});

describe("cleanupUnusedApps", () => {
  it("登録から 24 時間たったものを対象に消し, 消した数を返す", async () => {
    // Arrange:
    const { wf, cutoffs } = newFakes();

    // Act:
    const actual = await wf.cleanupUnusedApps();

    // Assert:
    expect(unwrap(actual)).toEqual({ deleted: 2 });
    expect(cutoffs).toEqual([new Date("2026-12-22T00:00:00Z")]);
  });

  it("DB で失敗したら DatabaseError", async () => {
    const actual = await newFakes({ fail: true }).wf.cleanupUnusedApps();
    expect(unwrapErr(actual).type).toBe("DatabaseError");
  });
});

// ----------------------------------------------------------------------------
// listConnectedApps
// ----------------------------------------------------------------------------
describe("listConnectedApps", () => {
  it("接続中のアプリを, 画面に出す形で返す", async () => {
    // Act:
    const actual = await newFakes().wf.listConnectedApps({ userId: "user1" });

    // Assert:
    expect(unwrap(actual)).toEqual({
      apps: [
        {
          clientId: "client1",
          name: "Claude",
          uri: "https://claude.ai",
          scopes: ["soko:read", "offline_access"],
          consentedAt: "2026-11-01T00:00:00.000Z",
          lastUsedAt: null,
        },
      ],
    });
  });

  it("ユーザー ID が空なら ValidationError", async () => {
    const actual = await newFakes().wf.listConnectedApps({ userId: "" });
    expect(unwrapErr(actual).type).toBe("ValidationError");
  });
});

// ----------------------------------------------------------------------------
// collectFirstPartyOrigins (Step)
// ----------------------------------------------------------------------------
describe("collectFirstPartyOrigins", () => {
  it("戻り先・ログアウト後の戻り先の origin を, 重複なしで集める", () => {
    const actual = collectFirstPartyOrigins([
      SOKO,
      {
        ...SOKO,
        clientId: mustVo(newOAuthClientId("foo")),
        redirectUris: ["https://foo.nw-union.net/cb", "not a url"],
        postLogoutRedirectUris: [],
      },
    ]);
    expect(actual).toEqual([
      "https://soko.nw-union.net",
      "https://foo.nw-union.net",
    ]);
  });
});

// ----------------------------------------------------------------------------
// listFirstPartyOrigins
// ----------------------------------------------------------------------------
describe("listFirstPartyOrigins", () => {
  it("自社のサービスの origin を返す", async () => {
    const actual = await newFakes().wf.listFirstPartyOrigins();
    expect(unwrap(actual)).toEqual({ origins: ["https://soko.nw-union.net"] });
  });

  it("DB のエラーはそのまま返す", async () => {
    const actual = await newFakes({ fail: true }).wf.listFirstPartyOrigins();
    expect(unwrapErr(actual).type).toBe("DatabaseError");
  });
});
