<samp>
<h1 align="center">Net</h1>

<!-- About this Project -->
<p align="center">
NWU のメンバー管理・認証（OIDC）基盤
</p>
<br />

## 🌏 URL

| Name       | URL                   |
| :--------- | :-------------------- |
| Local      | http://localhost:5173 |

<br />

## 🧭 役割

net は NWU の IdP（OpenID Provider）と OAuth の認可サーバー。soko など NWU のサービスは、net に OIDC でログインする（RP）。
設計は [docs/design/split-from-soko.md](./docs/design/split-from-soko.md)、soko からの移行の手順は [docs/migration-from-soko.md](./docs/migration-from-soko.md)。

| エンドポイント | 内容 |
| :-- | :-- |
| `/.well-known/openid-configuration` | OIDC の Discovery |
| `/.well-known/oauth-authorization-server` | OAuth の認可サーバーのメタデータ（MCP のクライアント用） |
| `/api/auth/oauth2/*` | authorize・token・userinfo・end-session・DCR（better-auth の oauth-provider） |
| `/api/auth/jwks` | ID トークン・アクセストークンの公開鍵 |
| `/api/auth/migrate/redeem` | soko からの移行。soko が発行した移行コードでログインする |
| `/api/events/jwks` | イベント（Security Event Token）の署名の公開鍵 |
| `/api/account/*` | アカウントの API。自社のサービスのサーバーが、ログインで受け取ったアクセストークン（`aud = <net>/api/account`・scope `account`）で呼ぶ（設計の 4.6） |
| `/admin/clients`・`/api/admin/clients` | 自社のサービスをクライアントとして登録する（管理者のパスキーでのログインし直しと `ADMIN_TOKEN`） |

トップ（`/`）は、にゅーチャンのアニメーションのページ（ログイン前でも見られる。`src/lib/pixel-dog/`）。アカウントのページは `/account`。

net の画面は、net のページでしかできないもの（ログイン・招待コードでの登録・パスキーの追加と削除・退会・外部のアプリの同意・soko からの移行）だけ。プロフィールの編集・招待コードの発行・接続中のアプリは、soko の画面からアカウントの API で扱う。

### アカウントの API

すべて `Authorization: Bearer <アクセストークン>`。失敗は `{ "error": "…", "message": "…" }`（401・403 は `WWW-Authenticate` も付ける）。

| メソッドとパス | 内容 |
| :-- | :-- |
| `GET /api/account` | 自分のプロフィール（`name`・`color`・`picture`・`joined_at`） |
| `PATCH /api/account/profile` | 名前・色を変える（`{ name?, color? }`。`color: null` は色を外す）。変えた後のプロフィールを返す |
| `PUT /api/account/avatar` | アイコン画像を差し替える（`multipart/form-data` の `file`）。`{ picture }` を返す |
| `DELETE /api/account/avatar` | アイコン画像を外す（204） |
| `GET /api/account/invites` | 自分が発行した招待と、あと何回発行できるか |
| `POST /api/account/invites` | 招待を発行する（201。`token`・`days`・招待リンクの `url`）。トークンはこの応答でだけ返す |
| `DELETE /api/account/invites/{id}` | 未使用の招待を取り消す（204） |
| `GET /api/account/connections` | 許可している外部のアプリ |
| `DELETE /api/account/connections/{clientId}` | 外部のアプリへの許可を取り消す（204） |

### 環境変数

| 名前 | 内容 |
| :-- | :-- |
| `BETTER_AUTH_SECRET` | better-auth の秘密鍵 |
| `NET_ORIGIN` | net の origin（イベントの `iss`） |
| `SOKO_ORIGIN` | soko の origin。リダイレクト先として許可し、MCP のリソース（`<soko>/api/mcp`）にする |
| `EVENT_SIGNING_KEY` | イベントの署名鍵（ES256 の秘密鍵の JWK）。`bun scripts/generate-event-key.mjs` で作る |
| `ADMIN_TOKEN` | サービスの登録に使うトークン。無ければ登録できない |
| `ADMIN_USER_IDS` | サービスの登録ができるユーザーの ID（カンマ区切り）。無ければ登録できない |
| `SOKO_MIGRATION_URL`・`SOKO_MIGRATION_TOKEN` | 移行コードを確かめる soko の API と、そのトークン。無ければ移行は 404 |
| `LOG_ADAPTER`・`LOG_LEVEL` | ログの出力先（json / console）と最小レベル |

### サービスの登録

管理者（`ADMIN_USER_IDS`）のアカウントで net にパスキーでログインし直し、10 分以内に `/admin/clients` を開いて、`ADMIN_TOKEN` と、サービスのコールバック・ログアウト後の戻り先・イベントの送り先を入れて登録する（画面の裏は `POST /api/admin/clients`）。
返ってくる `client_id`・`client_secret` をサービスの環境変数に入れる（`client_secret` はこのときにしか見られない）。

- 同意画面を出さない（`skip_consent`）・PKCE 必須・scope は `openid profile offline_access account`
- アカウントの API（`<net>/api/account`）のリソースに結び付ける。ログインの authorize と token で `resource=<net>/api/account` を付けると、アクセストークンがこの API 用の JWT になる（ID トークン・リフレッシュトークンも一緒に出る）
- `redirect_uris` は `SOKO_ORIGIN` など自社のサービスの https の URL だけ
- クライアントは登録した人ではなく NWU（`referenceId = "nwu"`）のものになる。登録した人が退会しても消えない
- better-auth のクライアントの管理（作成・変更・削除）は、`ADMIN_TOKEN` を付け、管理者がパスキーでログインし直したばかりのセッションの要求にしか許さない（`auth.ts` の `clientPrivileges`・`server/http/admin-token.ts`）。トークンだけが漏れても登録できない。外部のアプリの DCR はこれまでどおり

<br />

## 🔄 Usecase

Web 層（`pages/`・`routes/`・`middleware/`・`crons/`・`auth.ts`）は、`domain/<Context>/api.ts` に定義した `…Usecase` だけを呼ぶ。コンテキストは Member・Event の 2 つで、`container()` の `memberUsecase`・`eventUsecase` から呼ぶ。

- **コマンド**（表の WF）: 状態を変える。実装は `domain/<Context>/workflow/` のワークフローのファイル
- **Query**（表の Qry）: 読むだけ（Read Model）。コマンドと同じワークフローのファイルに置く

### Member / Invite（招待）

| 種類 | 名前 | 内容 |
| :-- | :-- | :-- |
| WF | `issueInvite` | 招待を発行する。上限なら ConflictError。トークンはここで 1 回だけ返す |
| WF | `revokeInvite` | 未使用の招待を取り消す（枠が戻る） |
| WF | `checkInvite` | 登録の入口。トークンが今使えるか確かめ、正規化したトークンを返す |
| WF | `claimInvite` | 登録（ユーザー作成）の直前に招待を使用済みにする。同時に使っても成功は 1 回だけ |
| WF | `linkInvitedUser` | 登録の直後に、使用済みにした招待へ作られたユーザーを結び付ける |
| Qry | `listInvites` | 自分が発行した招待の一覧と、あと何回発行できるか |

### Member / Profile（プロフィール・ログイン）

| 種類 | 名前 | 内容 |
| :-- | :-- | :-- |
| WF | `validateProfileUpdate` | プロフィール更新の入力を確かめる |
| WF | `validateSignUp` | 登録の入力を確かめる |
| WF | `changeAvatar` | アイコン画像を差し替える |
| WF | `removeAvatar` | アイコン画像を外す |
| WF | `cleanupDeletedUser` | 退会後の後始末（画像・未使用の招待） |
| WF | `checkPasskeyDeletion` | パスキーを削除してよいか確かめる |
| WF | `checkOAuthConsent` | 外部のアプリへの許可の前に、ログインし直した直後か確かめる |
| Qry | `getDisplayUser` | 画面に出すユーザー |
| Qry | `hasPasskey` | パスキーを作ったか。未作成なら /welcome から出さず、サービスへのログイン（authorize）も止める |
| Qry | `getAvatarFile` | アイコン画像のファイル（配信用） |

### Member / Connection（外部のアプリ・自社のサービス）

| 種類 | 名前 | 内容 |
| :-- | :-- | :-- |
| WF | `revokeConnectedApp` | 外部のアプリ（MCP のクライアント）への許可を取り消す |
| WF | `revokeSessionGrants` | net からログアウトしたとき、そのセッションで自社のサービスに出したリフレッシュトークンを消す |
| Qry | `listConnectedApps` | 許可している外部のアプリの一覧 |

### Member / Migration（soko からの移行）

| 種類 | 名前 | 内容 |
| :-- | :-- | :-- |
| WF | `redeemMigrationCode` | soko が発行した移行コードを soko に確かめてもらい、ユーザーを返す |

### Event（サービスへのお知らせ）

| 種類 | 名前 | 内容 |
| :-- | :-- | :-- |
| WF | `publishUserDeleted` | 退会を、イベントを受け取るサービスごとに outbox へ積む |
| WF | `deliverEvents` | outbox のイベントを Security Event Token（RFC 8417）にして送る（RFC 8935）。失敗したら 1 分から倍々（最大 6 時間）で再送し、14 回で諦める。`crons/deliver-events.ts` が 5 分ごとに呼ぶ |

<br/>
<br/>

--

Happy hacking 💛
</samp>
