import { defineHandler, defineHead, type InferProps } from "void";

export type Props = InferProps<typeof loader>;

// soko からの移行の画面（docs/design/split-from-soko.md の 6.1）。soko の「net に移る」から、移行コードを付けて来る。
// コードは画面からサーバー（POST /api/auth/migrate/redeem）へ送り、soko に確かめてもらってからセッションを作る
export const loader = defineHandler((c) => ({
  code: c.req.query("code") ?? "",
}));

export const head = defineHead(() => ({ title: "soko からの移行 | NWU" }));
