import { match } from "@nw-union/nw-utils/lib/match";
import { defineHandler, defineHead, type InferProps } from "void";
import { getUser } from "void/auth";
import { container } from "../server/container.ts";
import { throwError, valueOrThrow } from "../server/http/error.ts";

export type Props = InferProps<typeof loader>;

// 招待リンク（/welcome?invite=<トークン>。domain/Member/rule.ts の inviteUrl）で開く登録の画面。
// - invite: ログインしていない人が招待リンクで来た. 名前を入れて、登録とパスキーの作成を一度にする
// - passkey: 登録したがパスキーをまだ作っていない人（トップ（pages/index.server.ts）とサービスへのログイン（auth.ts）がここへ送る）. 名前を確かめてパスキーを作る.
//   サービス（soko など）のログイン（OIDC の認可）の途中で来たとき（auth.ts の hooks）は、認可のクエリが付いている。
//   パスキーを作った後に、その認可へ戻す
// - invalid: 招待リンクが使えない（形式違い・存在しない・使用済み・期限切れ. 理由は教えない）
export const loader = defineHandler(async (c) => {
  const query = new URL(c.req.url).searchParams;
  const user = getUser();
  if (user) {
    // パスキーを作り終えた人は、ここには用がない（招待リンクを開き直したときなど）
    const { hasPasskey } = await valueOrThrow(
      container().memberUsecase.hasPasskey({ userId: user.id }),
    );
    if (hasPasskey) return c.redirect("/#account");
    return {
      mode: "passkey" as const,
      invite: null,
      returnTo: query.has("client_id")
        ? `/api/auth/oauth2/authorize?${query.toString()}`
        : null,
    };
  }
  const raw = query.get("invite");
  if (!raw) return c.redirect("/");
  // 招待はここでは使用済みにしない（リンクのプレビューなどで開かれても減らない）。使うのは登録するとき（auth.ts）
  return match(await container().memberUsecase.checkInvite({ token: raw }))
    .ok(({ token }) => ({
      mode: "invite" as const,
      invite: token,
      returnTo: null,
    }))
    .err((e) =>
      e.type === "ValidationError"
        ? { mode: "invalid" as const, invite: null, returnTo: null }
        : throwError(e),
    )
    .exhaustive();
});

export const head = defineHead(() => ({ title: "Welcome | NWU" }));
