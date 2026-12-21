// アカウントの API（/api/account/*。docs/design/split-from-soko.md の 4.6）の共通の処理。
// 自社のサービス（soko など）のサーバーが Bearer のアクセストークンで呼ぶ。
// 一部（プロフィール・アイコン・招待）は net 自身の画面（トップの ACCOUNT のポップアップ）からも、ログイン中のセッション（Cookie）で呼ぶ

import type { Context } from "hono";
import { getUser } from "void/auth";
import type { ProfileDto } from "../../domain/Member/api.ts";
import { absoluteImage } from "../oauth/picture.ts";
import { verifyAccountToken } from "./account-token.ts";
import { voidAuth } from "./void-auth.ts";

/**
 * net 自身の画面からの要求か. 別のサイトのページから Cookie 付きで送らせる（CSRF）のを防ぐ.
 * ブラウザが付ける Sec-Fetch-Site（同じ origin なら same-origin）か Origin で確かめる. どちらも無ければ断る
 */
const isSameOrigin = (c: Context): boolean => {
  const site = c.req.header("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  return c.req.header("Origin") === new URL(c.req.url).origin;
};

/**
 * アクセストークンを確かめて, ユーザー ID を渡して handler を呼ぶ. トークンが正しくなければ 401・403.
 * allowSession なら, Authorization ヘッダーが無いときに, net 自身の画面からのログイン中のセッション（Cookie）でも受け付ける
 */
export const withAccountUser = async (
  c: Context,
  handler: (userId: string) => Promise<Response> | Response,
  options: { allowSession?: boolean } = {},
): Promise<Response> => {
  if (options.allowSession && !c.req.header("Authorization")) {
    const user = getUser();
    if (!user)
      return c.json(
        { error: "unauthorized", message: "ログインしてください" },
        401,
      );
    if (!isSameOrigin(c))
      return c.json(
        { error: "forbidden", message: "この画面からは使えません" },
        403,
      );
    return handler(user.id);
  }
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
