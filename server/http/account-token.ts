// アカウントの API（/api/account/*）のアクセストークンを確かめる（docs/design/split-from-soko.md の 4.6）。
// 自社のサービス（soko など）のサーバーが、ログインで受け取ったアクセストークン（JWT）を Bearer で付けて呼ぶ。
// net 自身の jwt プラグインの鍵（JWKS）で、署名・発行者（iss）・宛先（aud）・種類（typ）・期限・スコープを確かめる

import { createLocalJWKSet, errors, type JSONWebKeySet, jwtVerify } from "jose";
import { ACCOUNT_SCOPE, accountResource, oauthIssuer } from "../oauth/scope.ts";

export type AccountTokenResult =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 403; error: string; message: string };

// RFC 6750 の b64token
const BEARER = /^Bearer[ ]+([A-Za-z0-9\-._~+/]+=*)$/i;

/** Authorization ヘッダーから Bearer のトークンを取り出す. 無ければ null */
export const parseBearer = (header: string | null | undefined): string | null =>
  BEARER.exec(header ?? "")?.[1] ?? null;

const unauthorized = (message: string): AccountTokenResult => ({
  ok: false,
  status: 401,
  error: "invalid_token",
  message,
});

/**
 * アクセストークンを確かめ, ユーザー ID（sub）を返す
 * @param header Authorization ヘッダー
 * @param jwks net の公開鍵（jwt プラグインの getJwks）
 * @param origin net の origin（発行者とリソースの URL を作る）
 */
export const verifyAccountToken = async (
  header: string | null | undefined,
  jwks: JSONWebKeySet,
  origin: string,
): Promise<AccountTokenResult> => {
  const token = parseBearer(header);
  if (!token) return unauthorized("アクセストークンがありません");
  try {
    const { payload } = await jwtVerify(token, createLocalJWKSet(jwks), {
      issuer: oauthIssuer(origin),
      audience: accountResource(origin),
      typ: "at+jwt",
      requiredClaims: ["exp", "sub"],
    });
    const scopes =
      typeof payload.scope === "string" ? payload.scope.split(" ") : [];
    if (!scopes.includes(ACCOUNT_SCOPE))
      return {
        ok: false,
        status: 403,
        error: "insufficient_scope",
        message: "このトークンではアカウントの API を使えません",
      };
    if (!payload.sub) return unauthorized("アクセストークンが正しくありません");
    return { ok: true, userId: payload.sub };
  } catch (e) {
    if (e instanceof errors.JWTExpired)
      return unauthorized("アクセストークンの期限が切れています");
    if (e instanceof errors.JOSEError)
      return unauthorized("アクセストークンが正しくありません");
    throw e;
  }
};
