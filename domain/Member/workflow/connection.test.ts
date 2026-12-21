import { describe, expect, it } from "bun:test";
import {
  errAsync,
  okAsync,
  unwrap,
  unwrapErr,
} from "../../../lib/rslt-test.ts";
import { newDatabaseError } from "../../shared/error.ts";
import { mustVo } from "../../shared/vo.ts";
import type { ConnectionRepositoryPort } from "../port.ts";
import type { ConnectedApp, FirstPartyService } from "../type.ts";
import { newOAuthClientId } from "../vo.ts";
import {
  collectFirstPartyOrigins,
  newConnectionWorkflow,
} from "./connection.ts";

// ----------------------------------------------------------------------------
// Fake・テストデータ
// ----------------------------------------------------------------------------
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
  name: "soko",
  description: "NWU の動画を見る",
  uri: "https://soko.nw-union.net/",
  redirectUris: ["https://soko.nw-union.net/auth/callback"],
  postLogoutRedirectUris: ["https://soko.nw-union.net/"],
};

const newFakes = (
  init: { fail?: boolean; services?: FirstPartyService[] } = {},
) => {
  const deleted: { user: string; client: string }[] = [];
  const deletedSessions: string[] = [];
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
    listFirstPartyServices: () =>
      init.fail
        ? errAsync(newDatabaseError("select"))
        : okAsync(init.services ?? [SOKO]),
  };
  return { wf: newConnectionWorkflow(repo), deleted, deletedSessions };
};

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

  it("サービスのトップの URL (uri) は含めない", () => {
    const actual = collectFirstPartyOrigins([
      {
        ...SOKO,
        uri: "https://other.example/",
        redirectUris: [],
        postLogoutRedirectUris: [],
      },
    ]);
    expect(actual).toEqual([]);
  });
});

// ----------------------------------------------------------------------------
// listServices・listFirstPartyOrigins
// ----------------------------------------------------------------------------
describe("listServices", () => {
  it("自社のサービスを, 画面に出す形で返す", async () => {
    const actual = await newFakes().wf.listServices();
    expect(unwrap(actual)).toEqual({
      services: [
        {
          clientId: "soko",
          name: "soko",
          description: "NWU の動画を見る",
          url: "https://soko.nw-union.net/",
        },
      ],
    });
  });

  it("登録がなければ空", async () => {
    const actual = await newFakes({ services: [] }).wf.listServices();
    expect(unwrap(actual)).toEqual({ services: [] });
  });

  it("DB のエラーはそのまま返す", async () => {
    const actual = await newFakes({ fail: true }).wf.listServices();
    expect(unwrapErr(actual).type).toBe("DatabaseError");
  });
});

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
