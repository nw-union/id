import { oauthProviderOpenIdConfigMetadata } from "@better-auth/oauth-provider";
import { defineHandler } from "void";
import { voidAuth } from "../../../server/http/void-auth.ts";

// OIDC の Discovery。soko などの RP は、ここから authorize / token / jwks / end_session の URL を知る
export const GET = defineHandler((c) =>
  oauthProviderOpenIdConfigMetadata(voidAuth(c))(c.req.raw),
);
