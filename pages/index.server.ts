import { defineHandler, type InferProps } from "void";
import { getUser } from "void/auth";
import { env } from "void/env";
import { container } from "../server/container.ts";
import { valueOrThrow } from "../server/http/error.ts";
import { normalizeOrigin } from "../server/oauth/scope.ts";

export type Props = InferProps<typeof loader>;

// トップ。ログインしていなくても見られる。
// ログインしていれば、ACCOUNT のポップアップに net でログインするサービス（soko）へのリンクを出す
export const loader = defineHandler(async (c) => {
  // パスキーがログインの唯一の手段。登録したがパスキーをまだ作っていない（作成をやめた）人は、/welcome で作ってもらう
  const user = getUser();
  if (user) {
    const { hasPasskey } = await valueOrThrow(
      container().memberUsecase.hasPasskey({ userId: user.id }),
    );
    if (!hasPasskey) return c.redirect("/welcome");
  }
  return { sokoUrl: normalizeOrigin(env.SOKO_ORIGIN) };
});
