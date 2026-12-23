// ログインし直したとき（パスキーでの本人確認・引き継ぎリンク）に、そのブラウザの古いセッションを終わらせる（auth.ts の hooks.after で使う）。
// better-auth は新しいセッションを作って Cookie を置き換えるだけで、古いセッションを残す。残すと、ログアウトしても
// 古い Cookie と、古いセッションで自社のサービス（soko など）に出したトークンが使えてしまう。
// auth.ts から読み込まれるので、相対 import には .ts を付けること
import { match } from "@nw-union/nw-utils/lib/match";
import { rslt, stepAsync } from "@nw-union/nw-utils/lib/rslt";
import type { createAuthMiddleware } from "better-auth/api";
import { newDatabaseError } from "../../domain/shared/error.ts";
import { container } from "../container.ts";
import { log } from "../log/log.ts";
import { logAppError } from "../log/logger.ts";

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

/**
 * 同じ人の古いセッションがあれば, 出した許可を新しいセッションに付け替えてから消す.
 *
 * 別の人のセッションには触らない (アカウントの取り違え. 画面側で中止する).
 * ログインはもう済んでいるので, 失敗はログに残すだけにする. 付け替えに失敗したら, 古いセッションは消さない (消すと soko などもログアウトになる)
 */
export const endReplacedSession = async (ctx: HookContext): Promise<void> => {
  const next = ctx.context.newSession;
  if (!next) return; // ログインに失敗した
  const { authCookies, secret, internalAdapter } = ctx.context;
  const ended = await stepAsync(
    // Cookie は要求のもの（置き換わる前）。getSessionFromCtx は Cookie を書き直すことがあるので使わない
    rslt.tryAsync(
      async () => {
        const token = await ctx.getSignedCookie(
          authCookies.sessionToken.name,
          secret,
        );
        if (!token || token === next.session.token) return null;
        const previous = await internalAdapter.findSession(token);
        return previous?.user.id === next.user.id ? previous.session : null;
      },
      (e) => newDatabaseError("古いセッションを読めませんでした", e),
    ),
    async (previous) =>
      previous === null
        ? rslt.ok(undefined)
        : stepAsync(
            container().memberUsecase.moveSessionGrants({
              fromSessionId: previous.id,
              toSessionId: next.session.id,
            }),
            () =>
              rslt.tryAsync(
                () => internalAdapter.deleteSession(previous.token),
                (e) => newDatabaseError("古いセッションを消せませんでした", e),
              ),
          ),
  );
  match(ended)
    .ok(() => undefined)
    .err((e) => logAppError(log(), e))
    .exhaustive();
};
