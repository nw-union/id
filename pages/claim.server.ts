import { defineHandler, defineHead, type InferProps } from "void";
import { getUser } from "void/auth";

export type Props = InferProps<typeof loader>;

// 引き継ぎリンク（/claim?token=<トークン>。domain/Member/rule.ts の claimUrl）で開く画面。
// soko から写したメンバーが、ボタンを押して元のアカウントでログインし、/welcome でパスキーを作る。
// リンクを開いただけでは使用済みにしない（リンクのプレビューなどで開かれても減らない）。使うのはボタンを押したとき（server/http/claim-plugin.ts）
export const loader = defineHandler((c) => {
  // ログインしている人は引き継ぎ済み（パスキーがなければ /welcome が作らせる）
  if (getUser()) return c.redirect("/welcome");
  const token = new URL(c.req.url).searchParams.get("token");
  if (!token) return c.redirect("/");
  return { token };
});

export const head = defineHead(() => ({ title: "Welcome back | NWU" }));
