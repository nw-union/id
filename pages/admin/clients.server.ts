import { defineHandler, defineHead, type InferProps } from "void";
import { getUser } from "void/auth";
import { env } from "void/env";
import { normalizeOrigin } from "../../server/oauth/scope.ts";

export type Props = InferProps<typeof loader>;

// 自社のサービス（soko など）を OIDC のクライアントとして登録する管理用の画面。登録は /api/admin/clients（ADMIN_TOKEN が要る）
export const loader = defineHandler((c) => {
  if (!getUser()) return c.redirect("/login");
  return {
    enabled: !!env.ADMIN_TOKEN && !!env.ADMIN_USER_IDS,
    sokoOrigin: normalizeOrigin(env.SOKO_ORIGIN),
  };
});

export const head = defineHead(() => ({ title: "サービスの登録 | NWU" }));
