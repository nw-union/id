import { defineHandler } from "void";
import { container } from "../../../../server/container.ts";
import { withAccountUser } from "../../../../server/http/account-api.ts";
import { respond } from "../../../../server/http/error.ts";

// 許可している外部のアプリ（MCP のクライアント。Claude・ChatGPT など）。net のトップの ACCOUNT のポップアップからも（ログイン中のセッションで）使う
export const GET = defineHandler((c) =>
  withAccountUser(
    c,
    (userId) =>
      respond(
        c,
        container().memberUsecase.listConnectedApps({ userId }),
        (view) => c.json(view),
      ),
    { allowSession: true },
  ),
);
