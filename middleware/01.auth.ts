import { match } from "@nw-union/nw-utils/lib/match";
import { defineMiddleware } from "void";
import { getUser } from "void/auth";
import { container } from "../server/container.ts";

declare module "void" {
  interface CloudContextVariables {
    // 全ページで useShared() から参照できるログインユーザー（画面表示に必要な最小限）
    shared: {
      auth: {
        user: { name: string; color: string; image: string | null } | null;
      };
    };
  }
}

export default defineMiddleware(async (c, next) => {
  const user = getUser() as
    | (ReturnType<typeof getUser> & { color?: string | null })
    | null;
  // 色と画像は、画面に出してよい値にしてから渡す（style・src に埋め込むため）
  const displayUser = user
    ? await container()
        .memberUsecase.getDisplayUser({ user })
        .then((r) =>
          match(r)
            .ok((u) => u)
            .err(() => null)
            .exhaustive(),
        )
    : null;
  c.set("shared", { auth: { user: displayUser } });
  // ページごとのログインの確認は、それぞれの loader で行う（トップ・/welcome・/oauth/consent・/admin/clients）
  await next();
});
