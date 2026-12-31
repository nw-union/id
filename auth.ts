import { oauthProvider } from "@better-auth/oauth-provider";
import { passkey } from "@better-auth/passkey";
import { match } from "@nw-union/nw-utils/lib/match";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { jwt } from "better-auth/plugins/jwt";
import { defineAuth } from "void/auth";
import { FRESH_AGE_SECONDS } from "./domain/Member/workflow/account.ts";
import { DEFAULT_INVITE_LIMIT } from "./domain/Member/workflow/invite.ts";
import { container } from "./server/container.ts";
import { valueOrThrowAPIError } from "./server/http/auth-error.ts";
import { endReplacedSession } from "./server/http/session-handover.ts";
import { absoluteImage } from "./server/oauth/picture.ts";
import { isAllowedRedirectUri } from "./server/oauth/redirect.ts";
import {
  accountResource,
  CLIENT_AUTH_METHODS,
  DCR_SCOPES,
  FIRST_PARTY_SCOPES,
  isExternalAppRequest,
  MCP_RESOURCES,
  OAUTH_SCOPES,
  OFFLINE_ACCESS,
  oauthIssuer,
  SOKO_MCP_RESOURCE,
  SOKO_MCP_SCOPES,
  WORKFLOWZ_MCP_RESOURCE,
  WORKFLOWZ_MCP_SCOPES,
} from "./server/oauth/scope.ts";
import { onUserDeleted, onUserDeleting } from "./server/process/policy.ts";

// id は NWU の ID 基盤（docs/design/split-from-soko.md）。better-auth で、次の 3 つを持つ:
//   - ログイン（パスキーだけ）と、招待での登録・プロフィール・退会
//   - OIDC のプロバイダー: 自社のサービス（soko など）が id でログインする
//   - OAuth 2.1 の認可サーバー: 外部のアプリ（MCP のクライアント）に、soko の /api/mcp を使うトークンを出す
// プロフィール（名前・イメージカラー・アイコン）と招待のルールは domain/ にある。ここは better-auth とつなぐだけ

// ---- 招待トークン ----
// 新規登録は、メンバーが発行した招待（invites テーブル）のトークンを持っている人だけができる。
// 招待リンクの画面（pages/welcome.svelte）が、sign-up の要求の本体に invite（トークン）を入れて送る。
// better-auth は知らない項目を保存せずに無視するので、ユーザー作成の直前（databaseHooks.user.create.before）で
// 要求の本体から読んで使用済みにする。

/**
 * sign-up の要求の本体から, 招待トークンを読む
 */
const inviteToken = (ctx: { body?: unknown } | null | undefined): unknown =>
  (ctx?.body as { invite?: unknown } | undefined)?.invite;

export default defineAuth(({ defaults }) => {
  // OAuth の発行者。Void の baseURL はリクエストの origin なので、ホストごとに別になる
  // （Void の CLI から読まれるときなど、文字列でなければ localhost とみなす）
  const origin = new URL(
    typeof defaults.baseURL === "string"
      ? defaults.baseURL
      : "http://localhost:5173",
  ).origin;

  // ID トークン・userinfo に入れる、id 独自のクレーム（profile スコープのとき）。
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
    // ログインはパスキーだけ。メール + パスワードは、招待リンクでの登録時にユーザーを作るためだけに使う
    // （パスワードはブラウザが捨てるランダムな値で、誰も知らない）
    emailAndPassword: { enabled: true },
    // 登録（sign-up）以外のメール + パスワードの機能は使わないので、エンドポイントごと閉じる
    disabledPaths: [
      ...(defaults.disabledPaths ?? []),
      "/sign-in/email",
      // プロフィールの変更は、アカウントの API（PATCH /api/account/profile）だけにする
      "/update-user",
      "/change-password",
      "/change-email",
      "/verify-password",
      "/request-password-reset",
      "/reset-password",
      "/send-verification-email",
      "/verify-email",
      // 外部のアプリへの許可を変えるのは、同意画面（/oauth2/consent）と接続の解除（DELETE /api/account/connections/:clientId）だけにする。
      // update-consent は本人確認なしでスコープを広げられ、delete-consent はリフレッシュトークンを残す
      "/oauth2/update-consent",
      "/oauth2/delete-consent",
      // private_key_jwt のクライアントの鍵の差し替え。この方式は使わせない（下の hooks.before）
      "/oauth2/client/rotate-keys",
    ],
    // パスキーの追加・削除とアカウントの削除は、この時間内にパスキーでログインし直したセッションでだけ受け付ける
    // （セッションが盗まれても、パスキーを差し替えて乗っ取られないように）。既定は 24 時間
    // レート制限（IP ごと）。既定の数え方は Worker のインスタンスごとのメモリで、インスタンスをまたぐと数え直しになり
    // 総当たりを止められないので、DB（rateLimit テーブル）で数える。IP は Void の既定の cf-connecting-ip（偽れない）。
    rateLimit: {
      ...defaults.rateLimit,
      enabled: true,
      storage: "database",
      customRules: {
        ...defaults.rateLimit?.customRules,
        // 外部のアプリの登録（DCR）は誰でもできるので、クライアントを大量に作られないようにする
        "/oauth2/register": { window: 60 * 60, max: 10 },
        // トークンの交換・更新。自社のサービス（soko など）のサーバーからの要求は、そのサーバーの IP にまとまるので、
        // oauth-provider の既定（60 秒に 20 回）では、使う人が重なると断られる。回数は、window の間が空くと 0 に戻る
        "/oauth2/token": { window: 10, max: 100 },
        // パスキーでのログイン（チャレンジの発行と検証）
        "/passkey/generate-authenticate-options": { window: 60, max: 20 },
        "/passkey/verify-authentication": { window: 60, max: 10 },
        // 登録（招待のトークンがあるときだけ通るが、念のため）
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
        // 知らせるイベントは消す前に積む（積めなければ退会を止める）。送るのは消えた後
        beforeDelete: async (user) => {
          await valueOrThrowAPIError(onUserDeleting(user));
        },
        afterDelete: onUserDeleted,
      },
      additionalFields: {
        // イメージカラー（#rrggbb）。変えるのはアカウントの API（PATCH /api/account/profile）だけ
        color: { type: "string", required: false, input: false },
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
        create: {
          // 招待がないと新規ユーザーは作れない。入力が正しくないときに招待を無駄にしないよう、先に確かめる
          before: async (user, ctx) => {
            // 登録時のメールアドレスは、ブラウザ（pages/welcome.svelte）が作る使い捨ての <UUID>@nwu.invalid だけ
            const validated = await valueOrThrowAPIError(
              container().memberUsecase.validateSignUp(user),
            );
            const data = { ...user, ...validated };
            // 同じトークンで同時に登録されても、成功するのは 1 回だけ。理由は教えずに同じエラーにする
            await valueOrThrowAPIError(
              container().memberUsecase.claimInvite({
                token: inviteToken(ctx),
              }),
            );
            return { data };
          },
          after: async (user, ctx) => {
            await valueOrThrowAPIError(
              container().memberUsecase.linkInvitedUser({
                token: inviteToken(ctx),
                userId: user.id,
              }),
            );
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
        // 使わせない認証方式（private_key_jwt）での外部のアプリの登録を断る。
        // advertisedMetadata から外すだけでは、better-auth は登録を受け付ける。省略したときは better-auth の既定（client_secret_basic）になる
        if (ctx.path === "/oauth2/register") {
          const method: unknown = ctx.body?.token_endpoint_auth_method;
          if (
            typeof method === "string" &&
            !CLIENT_AUTH_METHODS.some((m) => m === method)
          )
            throw new APIError("BAD_REQUEST", {
              error: "invalid_client_metadata",
              error_description: `unsupported token_endpoint_auth_method ${method}`,
            });
          return;
        }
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
      after: createAuthMiddleware(async (ctx) => {
        // ログインし直したら、そのブラウザの古いセッションを終わらせる。認可の途中なら、この後に oauth-provider が認可を続ける
        if (ctx.path === "/passkey/verify-authentication")
          await endReplacedSession(ctx);
      }),
    },
    plugins: [
      ...(defaults.plugins ?? []),
      // 登録後（ユーザー作成・ログインした後）に、パスキーを追加する。rpID は id のホスト名（soko のパスキーとは別）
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
        // better-auth のクライアントの管理の API（作成・読み出し・変更・削除。ログインしたセッションで呼ぶもの）は、誰にも使わせない。
        // 自社のサービス（soko など）は、エンジニアが scripts/register-client.mjs で DB に登録する。
        // 外部のアプリの自己登録（DCR）は、セッションなしで呼ばれるので、ここを通らない（セッション付きで呼ばれたら断る）
        clientPrivileges: () => false,
        loginPage: "/login",
        consentPage: "/oauth/consent",
        // 外部のアプリには、許可済みでも、ログインし直したばかりのセッションでだけ認可コードを出す（古ければ loginPage へ送り、ログインし直したら続ける）。
        // 盗まれたセッションから、長く使えるリフレッシュトークンを取られないように。自社のサービスのログインは止めない。
        // signup は本来は登録の続きのための設定だが、認可がどの入口（authorize・consent・ログインの後の続き）から進んでも
        // コードを出す前に、セッションと要求されたスコープを渡して必ず呼ばれるので、ここで確かめる
        signup: {
          shouldRedirect: async ({ session, scopes }) =>
            isExternalAppRequest(scopes) &&
            match(
              await container().memberUsecase.checkOAuthConsent({
                sessionCreatedAt: new Date(session.createdAt),
              }),
            )
              .ok(() => false)
              .err(() => true)
              .exhaustive(),
        },
        scopes: OAUTH_SCOPES,
        // 認可コード（PKCE 必須）とリフレッシュだけ。client_credentials は使わない
        grantTypes: ["authorization_code", "refresh_token"],
        // トークンの宛先（aud）。クライアントは、登録のときに結び付けたリソースにしか要求できない（enforcePerClientResources の既定）
        //   - id の /api/account: 自社のサービスが、ログインと一緒に要求する（4.6）。ID トークン・リフレッシュトークンも出せるように、
        //     OIDC のスコープも許す（要求したスコープとの共通部分が、そのトークンのスコープになる）
        //   - soko・WorkFlowz の /api/mcp: 外部のアプリのトークンの宛先。使えるスコープは、そのサービスの MCP のものだけ
        //     （1 つのクライアントが両方を許されていても、soko 宛てのトークンに workflowz:* は入らない）
        resources: [
          {
            identifier: accountResource(origin),
            name: "id Account API",
            allowedScopes: [...FIRST_PARTY_SCOPES],
          },
          {
            identifier: SOKO_MCP_RESOURCE,
            name: "Soko MCP",
            allowedScopes: [...SOKO_MCP_SCOPES, OFFLINE_ACCESS],
          },
          {
            identifier: WORKFLOWZ_MCP_RESOURCE,
            name: "WorkFlowz MCP",
            allowedScopes: [...WORKFLOWZ_MCP_SCOPES, OFFLINE_ACCESS],
          },
        ],
        resourceSeedMode: "overwrite",
        clientRegistrationDefaultResources: MCP_RESOURCES,
        clientRegistrationAllowedResources: MCP_RESOURCES,
        // 外部のアプリ（MCP のクライアント）は自分で登録する（DCR）。登録できるスコープは MCP のものだけ（OIDC のログインには使わせない）。
        // 自社のサービス（soko など）は、scripts/register-client.mjs で DB に登録する
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultScopes: DCR_SCOPES,
        clientRegistrationAllowedScopes: DCR_SCOPES,
        clientRegistrationRequirePKCE: true,
        // application_type を送らないネイティブのクライアント（ループバックのコールバック）も登録できるように
        clientRegistrationDefaultApplicationType: "infer",
        // 登録どおりで、さらに自社のサービス・使うクライアントのホストかループバックへだけ返す（server/oauth/redirect.ts）。
        // 自社のサービスの origin は DB（scripts/register-client.mjs で登録したクライアントの戻り先）から読む。
        // 読めなければ例外にする（better-auth は、例外なら戻り先を拒否する）
        validateRedirectUri: async (uri, _registered, defaultResult) => {
          if (!defaultResult) return false;
          if (isAllowedRedirectUri(uri)) return true;
          const { origins } = await valueOrThrowAPIError(
            container().memberUsecase.listFirstPartyOrigins(),
          );
          return isAllowedRedirectUri(uri, origins);
        },
        // アクセストークン 1 時間、リフレッシュトークン 30 日（使うたびに作り直す）
        accessTokenExpiresIn: 60 * 60,
        refreshTokenExpiresIn: 30 * 24 * 60 * 60,
        // ホームの New を決める登録日時を、トークンに入れておく（soko の /api/mcp で DB を引かないため）
        customAccessTokenClaims: ({ user }) =>
          user ? { joined_at: new Date(user.createdAt).toISOString() } : {},
        // 自社のサービスが表示に使うクレーム（profile スコープのとき）
        customIdTokenClaims: ({ user, scopes }) => profileClaims(user, scopes),
        customUserInfoClaims: ({ user, scopes }) => profileClaims(user, scopes),
        // introspection と revocation の認証方式の広告には効かない（better-auth に設定がなく、private_key_jwt が残る）
        advertisedMetadata: {
          scopes_supported: [...OAUTH_SCOPES],
          token_endpoint_auth_methods_supported: [...CLIENT_AUTH_METHODS],
        },
      }),
    ],
  };
});
