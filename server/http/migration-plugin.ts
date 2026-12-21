// soko からの移行（docs/design/split-from-soko.md の 6.1）の better-auth のプラグイン。
// POST /api/auth/migrate/redeem { code } で、soko が出した移行コードを soko に確かめてもらい、
// 移る人（soko と同じユーザー ID で net に写してある人）のセッションを作る。画面（pages/migrate.svelte）は、続けてパスキーを作ってもらう。
// 作ったセッションは新しいので、パスキーの追加（better-auth の freshSessionMiddleware）がそのまま通る。
// auth.ts から読み込まれるので、相対 import には .ts を付けること
import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { invalidMigrationCode } from "../../domain/Member/workflow/migration.ts";
import { container } from "../container.ts";
import { toAPIError, valueOrThrowAPIError } from "./auth-error.ts";

export const sokoMigration = () =>
  ({
    id: "soko-migration",
    endpoints: {
      redeemSokoMigration: createAuthEndpoint(
        "/migrate/redeem",
        { method: "POST" },
        async (ctx) => {
          const body = (ctx.body ?? {}) as { code?: unknown };
          const { userId } = await valueOrThrowAPIError(
            container().memberUsecase.redeemMigrationCode({ code: body.code }),
          );
          // net に写していない人（移行のデータを写した後に soko で登録した人など）は、ここで止まる
          const user = await ctx.context.internalAdapter.findUserById(userId);
          if (!user) throw toAPIError(invalidMigrationCode());
          const session = await ctx.context.internalAdapter.createSession(
            user.id,
          );
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ ok: true });
        },
      ),
    },
    // 移行コードの総当たりを防ぐ（コードは推測できない長さだが、念のため）
    rateLimit: [
      {
        pathMatcher: (path: string) => path === "/migrate/redeem",
        window: 60,
        max: 5,
      },
    ],
  }) satisfies BetterAuthPlugin;
