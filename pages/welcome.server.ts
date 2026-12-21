import { defineHandler, defineHead, type InferProps } from "void";
import { getUser } from "void/auth";

export type Props = InferProps<typeof loader>;

// 登録した直後（とパスキーを作っていない人）の画面。ログインしている人だけが入れる。
// サービス（soko など）のログイン（OIDC の認可）の途中で来たとき（auth.ts の hooks）は、認可のクエリが付いている。
// パスキーを作った後に、その認可へ戻す
export const loader = defineHandler((c) => {
  if (!getUser()) return c.redirect("/login");
  const query = new URL(c.req.url).searchParams;
  return {
    returnTo: query.has("client_id")
      ? `/api/auth/oauth2/authorize?${query.toString()}`
      : null,
  };
});

export const head = defineHead(() => ({ title: "Welcome | NWU" }));
