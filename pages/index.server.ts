import { match } from "@nw-union/nw-utils/lib/match";
import { defineHandler, type InferProps } from "void";
import { getUser } from "void/auth";
import { container } from "../server/container.ts";
import { valueOrThrow } from "../server/http/error.ts";
import { log } from "../server/log/log.ts";
import { logAppError } from "../server/log/logger.ts";

export type Props = InferProps<typeof loader>;

// トップ。ログインしていなくても見られる。
// ログインしていれば、ACCOUNT のポップアップに net でログインするサービス（DB に登録した自社のサービス）へのリンクを出す
export const loader = defineHandler(async (c) => {
  // パスキーがログインの唯一の手段。登録したがパスキーをまだ作っていない（作成をやめた）人は、/welcome で作ってもらう
  const user = getUser();
  if (!user) return { services: [] };
  const { hasPasskey } = await valueOrThrow(
    container().memberUsecase.hasPasskey({ userId: user.id }),
  );
  if (!hasPasskey) return c.redirect("/welcome");
  // サービスへのリンクは、なくてもアカウントの操作に困らない。読めなければログに残して出さない（トップごと失敗させない）
  const services = match(await container().memberUsecase.listServices())
    .ok((v) => v.services)
    .err((e) => {
      logAppError(log(), e);
      return [];
    })
    .exhaustive();
  return { services };
});
