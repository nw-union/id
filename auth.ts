import { oauthProvider } from "@better-auth/oauth-provider";
import { passkey } from "@better-auth/passkey";
import { createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { jwt } from "better-auth/plugins/jwt";
import { defineAuth } from "void/auth";
import { env } from "void/env";
import { FRESH_AGE_SECONDS } from "./domain/Member/workflow/account.ts";
import { DEFAULT_INVITE_LIMIT } from "./domain/Member/workflow/invite.ts";
import { container } from "./server/container.ts";
import {
  ADMIN_TOKEN_HEADER,
  isAdminRequest,
  parseAdminUserIds,
} from "./server/http/admin-token.ts";
import { valueOrThrowAPIError } from "./server/http/auth-error.ts";
import {
  INVITE_COOKIE,
  readInviteCookie,
} from "./server/http/invite-cookie.ts";
import { sokoMigration } from "./server/http/migration-plugin.ts";
import { absoluteImage } from "./server/oauth/picture.ts";
import { isAllowedRedirectUri } from "./server/oauth/redirect.ts";
import {
  accountResource,
  DCR_SCOPES,
  FIRST_PARTY_SCOPES,
  MCP_SCOPES,
  mcpResource,
  normalizeOrigin,
  OAUTH_SCOPES,
  OFFLINE_ACCESS,
  oauthIssuer,
} from "./server/oauth/scope.ts";
import { onUserDeleted } from "./server/process/policy.ts";

// net は NWU の ID 基盤（docs/design/split-from-soko.md）。better-auth で、次の 3 つを持つ:
//   - ログイン（パスキーだけ）と、招待での登録・プロフィール・退会
//   - OIDC のプロバイダー: 自社のサービス（soko など）が net でログインする
//   - OAuth 2.1 の認可サーバー: 外部のアプリ（MCP のクライアント）に、soko の /api/mcp を使うトークンを出す
// プロフィール（名前・イメージカラー・アイコン）と招待のルールは domain/ にある。ここは better-auth とつなぐだけ

// ---- 招待トークン ----
// 新規登録は、メンバーが発行した招待（invites テーブル）のトークンを持っている人だけができる。
// トークンは /api/invite/start で検証され、短命の Cookie に入る。その後の sign-up でユーザーを作る。
// ユーザー作成の直前（databaseHooks.user.create.before）で Cookie のトークンを使用済みにする。

/**
 * 環境変数を読む. Void の CLI（void db generate など）から auth.ts が読まれるときは環境変数を使えず例外になるので, undefined にする
 */
const readEnv = (read: () => string | undefined): string | undefined => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

export default defineAuth(({ defaults }) => {
  // OAuth の発行者。Void の baseURL はリクエストの origin なので、ホストごとに別になる
  // （Void の CLI から読まれるときなど、文字列でなければ localhost とみなす）
  const origin = new URL(
    typeof defaults.baseURL === "string"
      ? defaults.baseURL
      : "http://localhost:5173",
  ).origin;
  // soko（自社のサービス）の origin。MCP のリソース（トークンの aud）と、ログインの戻り先の許可に使う
  // （Void の CLI から読まれるときは環境変数を読めないので、未設定とみなす）
  const sokoOrigin = normalizeOrigin(readEnv(() => env.SOKO_ORIGIN));
  const firstPartyOrigins = sokoOrigin ? [sokoOrigin] : [];
  const mcp = sokoOrigin ? mcpResource(sokoOrigin) : null;

  // ID トークン・userinfo に入れる、net 独自のクレーム（profile スコープのとき）。
  // 自社のサービスは、表示（名前・色・アイコン）とホームの New の判定（登録日）に使う
  const profileClaims = (
    user: { image?: unknown; createdAt: Date | string } & Record<
      string,
      unknown
    >,
    scopes: readonly string[],
  ) =>
    scopes.includes("profile")
      ? {
          // better-auth は ID トークンに name を入れないので、ここで入れる（サービスは ID トークンだけで表示できる）
          name: typeof user.name === "string" ? user.name : null,
          picture: absoluteImage(origin, user.image),
          color: typeof user.color === "string" ? user.color : null,
          joined_at: new Date(user.createdAt).toISOString(),
        }
      : {};

  return {
    ...defaults,
    // ログインはパスキーだけ。メール + パスワードは、招待コードでの登録時にユーザーを作るためだけに使う
    // （パスワードはブラウザが捨てるランダムな値で、誰も知らない）
    emailAndPassword: { enabled: true },
    // 登録（sign-up）以外のメール + パスワードの機能は使わないので、エンドポイントごと閉じる
    disabledPaths: [
      ...(defaults.disabledPaths ?? []),
      "/sign-in/email",
      "/change-password",
      "/change-email",
      "/verify-password",
      "/request-password-reset",
      "/reset-password",
      "/send-verification-email",
      "/verify-email",
    ],
    // パスキーの追加・削除とアカウントの削除は、この時間内にパスキーでログインし直したセッションでだけ受け付ける
    // （セッションが盗まれても、パスキーを差し替えて乗っ取られないように）。既定は 24 時間
    // レート制限（IP ごと）。既定の数え方は Worker のインスタンスごとのメモリで、インスタンスをまたぐと数え直しになり
    // 総当たりを止められないので、DB（rateLimit テーブル）で数える。IP は Void の既定の cf-connecting-ip（偽れない）。
    // soko のサーバーからのトークンの交換・更新は soko の IP にまとまるが、既定の上限（10 秒に 100 回）に収まる
    rateLimit: {
      ...defaults.rateLimit,
      enabled: true,
      storage: "database",
      customRules: {
        ...defaults.rateLimit?.customRules,
        // 外部のアプリの登録（DCR）は誰でもできるので、クライアントを大量に作られないようにする
        "/oauth2/register": { window: 60 * 60, max: 10 },
        // パスキーでのログイン（チャレンジの発行と検証）
        "/passkey/generate-authenticate-options": { window: 60, max: 20 },
        "/passkey/verify-authentication": { window: 60, max: 10 },
        // 登録（招待の Cookie があるときだけ通るが、念のため）
        "/sign-up/email": { window: 60 * 60, max: 10 },
      },
    },
    session: {
      ...defaults.session,
      freshAge: FRESH_AGE_SECONDS,
      // セッションとユーザーを署名つきの Cookie に 5 分持ち、その間はページを開くたびの DB の読み出しをしない。
      // 代わりに、別の端末でのログアウトやアカウントの削除は、最大 5 分遅れて効く。
      // better-auth を通さずに user を変えたとき（アイコン画像）は、画面側で disableCookieCache を付けて読み直す
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    user: {
      // アカウントの削除（退会）。削除の直前に、画面側でパスキーを使って本人確認し直す（セッションを新しくする）。
      // パスキー・セッション・OAuth のトークンは user に連動して消える。
      // 自社のサービス（soko など）には user.deleted を知らせ、それぞれのデータを消してもらう（server/process/policy.ts）
      deleteUser: {
        enabled: true,
        afterDelete: async (user) => {
          await valueOrThrowAPIError(onUserDeleted(user));
        },
      },
      additionalFields: {
        // イメージカラー（#rrggbb）。プロフィールで本人が変更できる
        color: { type: "string", required: false },
        // 発行できる招待の数。本人は変えられない（input: false）。増やすときは DB を直接更新する。
        inviteLimit: {
          type: "number",
          required: false,
          defaultValue: DEFAULT_INVITE_LIMIT,
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        update: {
          // 名前は前後の空白を除いて保存する。color は style に埋め込まれるので、形式が正しいものだけ保存する。
          // 画像（image）はここでは設定できない（routes/api/account/avatar.ts だけが設定する）
          before: async (data) => {
            const validated = await valueOrThrowAPIError(
              container().memberUsecase.validateProfileUpdate(data),
            );
            return { data: { ...data, ...validated } };
          },
        },
        create: {
          // 招待がないと新規ユーザーは作れない。入力が正しくないときに招待を無駄にしないよう、先に確かめる
          before: async (user, ctx) => {
            // 登録時のメールアドレスは、ブラウザ（pages/join.svelte）が作る使い捨ての <UUID>@nwu.invalid だけ
            const validated = await valueOrThrowAPIError(
              container().memberUsecase.validateSignUp(user),
            );
            const data = { ...user, ...validated };
            // 同じトークンで同時に登録されても、成功するのは 1 回だけ。理由は教えずに同じエラーにする
            await valueOrThrowAPIError(
              container().memberUsecase.claimInvite({
                token: readInviteCookie(ctx?.request),
              }),
            );
            return { data };
          },
          after: async (user, ctx) => {
            await valueOrThrowAPIError(
              container().memberUsecase.linkInvitedUser({
                token: readInviteCookie(ctx?.request),
                userId: user.id,
              }),
            );
            // 使い終わった招待の Cookie は消す
            ctx?.setCookie(INVITE_COOKIE, "", { path: "/", maxAge: 0 });
          },
        },
      },
      session: {
        delete: {
          // ログアウトしたら、そのセッションでログインした自社のサービス（soko など）のリフレッシュトークンを消す
          // （各サービスは次のセッションの更新で断られ、ログアウトになる）。外部のアプリの許可は残す。
          // better-auth はセッションを消すとトークンの sessionId を空にするので、消す前（before）に行う
          before: async (session) => {
            await valueOrThrowAPIError(
              container().memberUsecase.revokeSessionGrants({
                sessionId: session.id,
              }),
            );
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // パスキーを作っていない人（登録の途中の人）には、サービスへのログイン（認可）を完了させない。
        // パスキーの作成（/welcome）へ送り、作った後にこの認可へ戻す（pages/welcome.server.ts）
        if (ctx.path === "/oauth2/authorize") {
          const session = await getSessionFromCtx(ctx);
          if (!session) return; // 未ログインなら、認可サーバーがログイン画面へ送る
          const { hasPasskey } = await valueOrThrowAPIError(
            container().memberUsecase.hasPasskey({ userId: session.user.id }),
          );
          if (hasPasskey) return;
          const query = new URLSearchParams(
            Object.entries(ctx.query ?? {}).flatMap(([k, v]) =>
              typeof v === "string" ? [[k, v]] : [],
            ),
          );
          throw ctx.redirect(`/welcome?${query.toString()}`);
        }
        // 外部のアプリ（MCP のクライアント）への許可は、ログインし直したばかりのセッションだけが行える。
        // 拒否するときは accept: false でも同じエラーにする（同意画面は、パスキーでログインし直すよう案内する）
        if (ctx.path === "/oauth2/consent") {
          const session = await getSessionFromCtx(ctx);
          if (!session) return; // 未ログイン時はエンドポイント側の認証で弾かれる
          await valueOrThrowAPIError(
            container().memberUsecase.checkOAuthConsent({
              sessionCreatedAt: new Date(session.session.createdAt),
            }),
          );
          return;
        }
        if (ctx.path !== "/passkey/delete-passkey") return;
        // 最後のパスキーを削除するとログインできなくなるため、サーバー側でも拒否する。
        // パスキーの追加（better-auth の freshSessionMiddleware）と同じく、ログインし直したばかりのセッションだけが削除できる
        const session = await getSessionFromCtx(ctx);
        if (!session) return; // 未ログイン時はエンドポイント側の認証で弾かれる
        const passkeyCount = await ctx.context.adapter.count({
          model: "passkey",
          where: [{ field: "userId", value: session.user.id }],
        });
        await valueOrThrowAPIError(
          container().memberUsecase.checkPasskeyDeletion({
            sessionCreatedAt: new Date(session.session.createdAt),
            passkeyCount,
          }),
        );
      }),
    },
    plugins: [
      ...(defaults.plugins ?? []),
      // 登録後（ユーザー作成・ログインした後）に、パスキーを追加する。rpID は net のホスト名（soko のパスキーとは別。移行は 6.1）
      // パスキーがログインの唯一の手段なので、端末の本人確認（生体認証・PIN。UV）を必須にする。
      // required にすると、登録とログインの両方でサーバーが UV のフラグを確かめる（端末を持っているだけでは通らない）。
      // 発見可能なクレデンシャル（residentKey）も必須にし、ユーザー名を入れずにログインできるものだけを作る
      passkey({
        rpName: "NWU",
        authenticatorSelection: {
          residentKey: "required",
          requireResidentKey: true,
          userVerification: "required",
        },
      }),
      // soko からの移行（移行コードでセッションを作る）
      sokoMigration(),
      // ID トークンとアクセストークン（JWT）の署名。鍵は DB（jwks）に暗号化して保存される（暗号化は外さない）
      jwt({
        jwt: { issuer: oauthIssuer(origin) },
        // 署名の鍵を 30 日ごとに作り直す。古い鍵は 7 日だけ検証に使える（アクセストークンは 1 時間なので足りる）
        jwks: {
          rotationInterval: 30 * 24 * 60 * 60,
          gracePeriod: 7 * 24 * 60 * 60,
        },
        // ログイン中のセッションに JWT を付けない（使わないので、作らない）
        disableSettingJwtHeader: true,
      }),
      // OIDC のプロバイダーと、MCP のための OAuth 2.1 の認可サーバー
      oauthProvider({
        // クライアントの登録・変更・削除（DCR を除く）は、管理用のトークン（ADMIN_TOKEN）を付け、
        // 管理者（ADMIN_USER_IDS）がパスキーでログインし直したばかりのセッションの要求だけ（server/http/admin-token.ts）。
        // メンバーがログインしているだけでも、トークンが漏れただけでも、自社のサービスのクライアントは作れない（/api/admin/clients が使う）
        clientPrivileges: ({ headers, user, session }) =>
          isAdminRequest({
            token: headers.get(ADMIN_TOKEN_HEADER),
            expectedToken: readEnv(() => env.ADMIN_TOKEN),
            adminUserIds: parseAdminUserIds(readEnv(() => env.ADMIN_USER_IDS)),
            userId: user?.id,
            sessionCreatedAt: session?.createdAt,
            now: new Date(),
          }),
        // 管理用に作ったクライアントは、登録した人ではなく NWU のものにする。
        // 人（userId）に結び付けると、その人が退会したときにクライアントごと消えてしまう（oauthClient.userId は ON DELETE CASCADE）
        clientReference: () => "nwu",
        loginPage: "/login",
        consentPage: "/oauth/consent",
        scopes: OAUTH_SCOPES,
        // 認可コード（PKCE 必須）とリフレッシュだけ。client_credentials は使わない
        grantTypes: ["authorization_code", "refresh_token"],
        // トークンの宛先（aud）。クライアントは、登録のときに結び付けたリソースにしか要求できない（enforcePerClientResources の既定）
        //   - net の /api/account: 自社のサービスが、ログインと一緒に要求する（4.6）。ID トークン・リフレッシュトークンも出せるように、
        //     OIDC のスコープも許す（要求したスコープとの共通部分が、そのトークンのスコープになる）
        //   - soko の /api/mcp: 外部のアプリのトークンの宛先。使えるスコープは MCP のものだけ
        resources: [
          {
            identifier: accountResource(origin),
            name: "net Account API",
            allowedScopes: [...FIRST_PARTY_SCOPES],
          },
          ...(mcp
            ? [
                {
                  identifier: mcp,
                  name: "Soko MCP",
                  allowedScopes: [...MCP_SCOPES, OFFLINE_ACCESS],
                },
              ]
            : []),
        ],
        resourceSeedMode: "overwrite",
        clientRegistrationDefaultResources: mcp ? [mcp] : [],
        clientRegistrationAllowedResources: mcp ? [mcp] : [],
        // 外部のアプリ（MCP のクライアント）は自分で登録する（DCR）。登録できるスコープは MCP のものだけ（OIDC のログインには使わせない）。
        // 自社のサービス（soko など）は、管理用の API（routes/api/admin/clients.ts）で登録する
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultScopes: DCR_SCOPES,
        clientRegistrationAllowedScopes: DCR_SCOPES,
        clientRegistrationRequirePKCE: true,
        // application_type を送らないネイティブのクライアント（ループバックのコールバック）も登録できるように
        clientRegistrationDefaultApplicationType: "infer",
        // 登録どおりで、さらに自社のサービス・使うクライアントのホストかループバックへだけ返す（server/oauth/redirect.ts）
        validateRedirectUri: (uri, _registered, defaultResult) =>
          defaultResult && isAllowedRedirectUri(uri, firstPartyOrigins),
        // アクセストークン 1 時間、リフレッシュトークン 30 日（使うたびに作り直す）
        accessTokenExpiresIn: 60 * 60,
        refreshTokenExpiresIn: 30 * 24 * 60 * 60,
        // ホームの New を決める登録日時を、トークンに入れておく（soko の /api/mcp で DB を引かないため）
        customAccessTokenClaims: ({ user }) =>
          user ? { joined_at: new Date(user.createdAt).toISOString() } : {},
        // 自社のサービスが表示に使うクレーム（profile スコープのとき）
        customIdTokenClaims: ({ user, scopes }) => profileClaims(user, scopes),
        customUserInfoClaims: ({ user, scopes }) => profileClaims(user, scopes),
        advertisedMetadata: { scopes_supported: [...OAUTH_SCOPES] },
      }),
    ],
  };
});
