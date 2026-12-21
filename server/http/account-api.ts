// アカウントの API（/api/account/*。docs/design/split-from-soko.md の 4.6）の共通の処理。
// 自社のサービス（soko など）のサーバーが Bearer のアクセストークンで呼ぶ。Cookie のセッションは見ない

import type { Context } from "hono";
import type { ProfileDto } from "../../domain/Member/api.ts";
import { absoluteImage } from "../oauth/picture.ts";
import { verifyAccountToken } from "./account-token.ts";
import { voidAuth } from "./void-auth.ts";

/**
 * アクセストークンを確かめて, ユーザー ID を渡して handler を呼ぶ. トークンが正しくなければ 401・403
 */
export const withAccountUser = async (
  c: Context,
  handler: (userId: string) => Promise<Response> | Response,
): Promise<Response> => {
  const origin = new URL(c.req.url).origin;
  const jwks = await voidAuth(c).api.getJwks();
  const r = await verifyAccountToken(
    c.req.header("Authorization"),
    jwks,
    origin,
  );
  if (!r.ok) {
    // RFC 6750 の WWW-Authenticate
    c.header("WWW-Authenticate", `Bearer error="${r.error}"`);
    return c.json({ error: r.error, message: r.message }, r.status);
  }
  return handler(r.userId);
};

/** アカウントの API で返すプロフィールの形（ID トークンのクレームと同じ名前） */
export const toAccountProfile = (origin: string, p: ProfileDto) => ({
  name: p.name,
  color: p.color,
  picture: absoluteImage(origin, p.image),
  joined_at: p.joinedAt,
});
