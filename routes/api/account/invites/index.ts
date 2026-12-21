import { defineHandler } from "void";
import { container } from "../../../../server/container.ts";
import { inviteUrl } from "../../../../domain/Member/rule.ts";
import { withAccountUser } from "../../../../server/http/account-api.ts";
import { respond } from "../../../../server/http/error.ts";

// 招待は、net のトップの ACCOUNT のポップアップからも（ログイン中のセッションで）使う

// 自分が発行した招待の一覧と、あと何回発行できるか
export const GET = defineHandler((c) =>
  withAccountUser(
    c,
    (userId) =>
      respond(c, container().memberUsecase.listInvites({ userId }), (view) =>
        c.json(view),
      ),
    { allowSession: true },
  ),
);

// 招待を発行する。トークンはこの応答でだけ返す（DB にはハッシュしか残らない）。上限に達していれば 409。
// 招待リンク（net の /welcome?invite=…）も url に入れて返す（呼ぶ側は net の URL の形を知らなくてよい）
export const POST = defineHandler((c) =>
  withAccountUser(
    c,
    (userId) =>
      respond(c, container().memberUsecase.issueInvite({ userId }), (evt) =>
        c.json(
          { ...evt, url: inviteUrl(new URL(c.req.url).origin, evt.token) },
          201,
        ),
      ),
    { allowSession: true },
  ),
);
