import { match } from "@nw-union/nw-utils/lib/match";
import { defineHandler, defineHead, type InferProps } from "void";
import { getSession } from "void/auth";
import { container } from "../server/container.ts";
import { throwError, valueOrThrow } from "../server/http/error.ts";

export type Props = InferProps<typeof loader>;

// 招待リンク（/welcome?invite=<トークン>。domain/Member/rule.ts の inviteUrl）で開く登録の画面。
// - invite: ログインしていない人が招待リンクで来た. 名前を入れて、登録とパスキーの作成を一度にする
// - passkey: 登録したがパスキーをまだ作っていない人（トップ（pages/index.server.ts）とサービスへのログイン（auth.ts）がここへ送る）. 名前を確かめてパスキーを作る.
//   サービス（soko など）のログイン（OIDC の認可）の途中で来たとき（auth.ts の hooks）は、認可のクエリが付いている。
//   パスキーを作った後に、その認可へ戻す
// - expired: 登録したがパスキーを作らないまま時間が経ち、今のセッションでは作れない人. 新しいリンクをもらうよう案内する.
//   使える招待リンクで来たときは、そちらを優先する（invite。別のアカウントとして登録し直す）
// - invalid: 招待リンクが使えない（形式違い・存在しない・使用済み・期限切れ. 理由は教えない）
export const loader = defineHandler(async (c) => {
  const query = new URL(c.req.url).searchParams;
  const raw = query.get("invite");
  const state = getSession();
  if (state) {
    const { status } = await valueOrThrow(
      container().memberUsecase.getPasskeySetup({
        userId: state.user.id,
        sessionCreatedAt: new Date(state.session.createdAt),
      }),
    );
    // パスキーを作り終えた人は、ここには用がない（招待リンクを開き直したときなど）
    if (status === "done") return c.redirect("/#account");
    if (status === "ready")
      return {
        mode: "passkey" as const,
        invite: null,
        returnTo: query.has("client_id")
          ? `/api/auth/oauth2/authorize?${query.toString()}`
          : null,
      };
  }
  if (!raw)
    return state
      ? { mode: "expired" as const, invite: null, returnTo: null }
      : c.redirect("/");
  // 招待はここでは使用済みにしない（リンクのプレビューなどで開かれても減らない）。使うのは登録するとき（auth.ts）
  return match(await container().memberUsecase.checkInvite({ token: raw }))
    .ok(({ token }) => ({
      mode: "invite" as const,
      invite: token,
      returnTo: null,
    }))
    .err((e) =>
      e.type === "ValidationError"
        ? {
            // 登録に使ったリンクを開き直した人には、登録の続きの案内を出す
            mode: state ? ("expired" as const) : ("invalid" as const),
            invite: null,
            returnTo: null,
          }
        : throwError(e),
    )
    .exhaustive();
});

export const head = defineHead(() => ({ title: "Welcome | NWU" }));
