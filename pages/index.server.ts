import { defineHandler } from "void";
import { getUser } from "void/auth";
import { container } from "../server/container.ts";
import { valueOrThrow } from "../server/http/error.ts";

// トップ。ログイン中ならアカウントの画面、そうでなければログインを出す
export const loader = defineHandler(async (c) => {
  // パスキーがログインの唯一の手段。登録したがパスキーをまだ作っていない（作成をやめた）人は、/welcome で作ってもらう
  const user = getUser();
  if (user) {
    const { hasPasskey } = await valueOrThrow(
      container().memberUsecase.hasPasskey({ userId: user.id }),
    );
    if (!hasPasskey) return c.redirect("/welcome");
  }
  return {};
});
