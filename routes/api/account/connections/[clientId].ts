import { defineHandler } from "void";
import { container } from "../../../../server/container.ts";
import { withAccountUser } from "../../../../server/http/account-api.ts";
import { respond } from "../../../../server/http/error.ts";

// 外部のアプリへの許可を取り消す（同意とリフレッシュトークンを消す。発行済みのアクセストークンは最長 1 時間で切れる）
export const DELETE = defineHandler((c) =>
  withAccountUser(
    c,
    (userId) =>
      respond(
        c,
        container().memberUsecase.revokeConnectedApp({
          userId,
          clientId: c.req.param("clientId"),
        }),
        () => c.body(null, 204),
      ),
    { allowSession: true },
  ),
);
