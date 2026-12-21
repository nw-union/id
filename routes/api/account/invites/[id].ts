import { defineHandler } from "void";
import { container } from "../../../../server/container.ts";
import { withAccountUser } from "../../../../server/http/account-api.ts";
import { respond } from "../../../../server/http/error.ts";

// 未使用の招待を取り消す（枠が戻る）
// net のトップの ACCOUNT のポップアップからも（ログイン中のセッションで）使う
export const DELETE = defineHandler((c) =>
  withAccountUser(
    c,
    (userId) =>
      respond(
        c,
        container().memberUsecase.revokeInvite({
          userId,
          id: c.req.param("id"),
        }),
        () => c.body(null, 204),
      ),
    { allowSession: true },
  ),
);
