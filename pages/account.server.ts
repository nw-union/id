import { defineHandler, defineHead, type InferProps } from "void";
import { env } from "void/env";
import { normalizeOrigin } from "../server/oauth/scope.ts";

export type Props = InferProps<typeof loader>;

// アカウントのページ（パスキー・退会と、net でログインするサービスへのリンク）。ログイン必須（middleware/01.auth.ts）
export const loader = defineHandler(() => ({
  sokoUrl: normalizeOrigin(env.SOKO_ORIGIN),
}));

export const head = defineHead(() => ({ title: "アカウント | NWU" }));
