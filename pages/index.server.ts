import { defineHandler, type InferProps } from "void";
import { env } from "void/env";
import { normalizeOrigin } from "../server/oauth/scope.ts";

export type Props = InferProps<typeof loader>;

// トップ。ログインしていなくても見られる（middleware/01.auth.ts）。
// ログインしていれば、ACCOUNT のポップアップに net でログインするサービス（soko）へのリンクを出す
export const loader = defineHandler(() => ({
  sokoUrl: normalizeOrigin(env.SOKO_ORIGIN),
}));
