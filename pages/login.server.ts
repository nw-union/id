import { defineHandler } from "void";
import { getUser } from "void/auth";

export const loader = defineHandler((c) => {
  // ログイン済みならトップのアカウントのポップアップ（/#account）へ。ただし外部のアプリの認可の途中（署名付きのクエリがある。prompt=login など）は、ログインし直してもらう
  if (getUser() && !c.req.query("sig")) return c.redirect("/#account");
  return {};
});
