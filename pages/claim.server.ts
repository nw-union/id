import { defineHandler, defineHead, type InferProps } from "void";
import { getSession } from "void/auth";
import { container } from "../server/container.ts";
import { valueOrThrow } from "../server/http/error.ts";

export type Props = InferProps<typeof loader>;

// 引き継ぎリンク（/claim?token=<トークン>。domain/Member/rule.ts の claimUrl）で開く画面。
// soko から写したメンバーが、ボタンを押して元のアカウントでログインし、/welcome でパスキーを作る。
// リンクを開いただけでは使用済みにしない（リンクのプレビューなどで開かれても減らない）。使うのはボタンを押したとき（server/http/claim-plugin.ts）
export const loader = defineHandler(async (c) => {
  // ログインしている人は引き継ぎ済み（パスキーがなければ /welcome が作らせる）。
  // ただし、時間が経って今のセッションではパスキーを作れない人には、新しいリンクで入り直してもらう
  const state = getSession();
  if (state) {
    const { status } = await valueOrThrow(
      container().memberUsecase.getPasskeySetup({
        userId: state.user.id,
        sessionCreatedAt: new Date(state.session.createdAt),
      }),
    );
    if (status !== "expired") return c.redirect("/welcome");
  }
  const token = new URL(c.req.url).searchParams.get("token");
  if (!token) return c.redirect("/");
  return { token };
});

export const head = defineHead(() => ({ title: "Welcome back | NWU" }));
