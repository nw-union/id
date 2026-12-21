// 引き継ぎリンク（pages/claim.svelte）の better-auth のプラグイン。
// POST /api/auth/claim/redeem { token } で引き継ぎリンクを使用済みにし、引き継ぐ人（soko から写した、まだパスキーのない人）のセッションを作る。
// 画面は続けて /welcome でパスキーを作ってもらう。作ったセッションは新しいので、パスキーの追加（better-auth の freshSessionMiddleware）がそのまま通る。
// auth.ts から読み込まれるので、相対 import には .ts を付けること
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { container } from "../container.ts";
import { valueOrThrowAPIError } from "./auth-error.ts";

export const CLAIM_REDEEM_PATH = "/claim/redeem";

export const accountClaim = () =>
  ({
    id: "account-claim",
    endpoints: {
      redeemAccountClaim: createAuthEndpoint(
        CLAIM_REDEEM_PATH,
        { method: "POST" },
        async (ctx) => {
          const body = (ctx.body ?? {}) as { token?: unknown };
          const { userId } = await valueOrThrowAPIError(
            container().memberUsecase.redeemAccountClaim({ token: body.token }),
          );
          // リンクを使えた時点でユーザーがいることは確かめている（adapter の consumeAccountClaim）。念のため
          const user = await ctx.context.internalAdapter.findUserById(userId);
          if (!user)
            throw new APIError("BAD_REQUEST", {
              message: "引き継ぎリンクが正しくないか、期限切れです",
            });
          const session = await ctx.context.internalAdapter.createSession(
            user.id,
          );
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ ok: true });
        },
      ),
    },
    // 総当たりを防ぐ（トークンは推測できない長さだが、念のため）
    rateLimit: [
      {
        pathMatcher: (path: string) => path === CLAIM_REDEEM_PATH,
        window: 60,
        max: 5,
      },
    ],
  }) satisfies BetterAuthPlugin;
