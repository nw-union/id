import { defineHandler } from "void";
import { container } from "../../../../server/container.ts";
import { withAccountUser } from "../../../../server/http/account-api.ts";
import { respond } from "../../../../server/http/error.ts";

// 自分が発行した招待の一覧と、あと何回発行できるか
export const GET = defineHandler((c) =>
  withAccountUser(c, (userId) =>
    respond(c, container().memberUsecase.listInvites({ userId }), (view) =>
      c.json(view),
    ),
  ),
);

// 招待を発行する。トークンはこの応答でだけ返す（DB にはハッシュしか残らない）。上限に達していれば 409。
// 招待リンク（net の /login?invite=…）も url に入れて返す（呼ぶ側は net の URL の形を知らなくてよい）
export const POST = defineHandler((c) =>
  withAccountUser(c, (userId) =>
    respond(c, container().memberUsecase.issueInvite({ userId }), (evt) => {
      const url = new URL("/login", c.req.url);
      url.searchParams.set("invite", evt.token);
      return c.json({ ...evt, url: url.toString() }, 201);
    }),
  ),
);
