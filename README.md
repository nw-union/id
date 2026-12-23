<samp>
<h1 align="center">ID</h1>

<!-- About this Project -->
<p align="center">
NWU のメンバー管理・認証（OIDC）基盤
</p>
<br />

## 🌏 URL

| Name       | URL                               |
| :--------- | :-------------------------------- |
| Production | https://id.nw-union.net |
| Local      | http://localhost:5173             |

<br />

## 🧭 役割

id は NWU の **ID 基盤**。OpenID Connect のプロバイダー（IdP）と OAuth 2.1 の認可サーバーを兼ね、「その人が誰か」を決めるのは id だけにする。

- **自社のサービス**（soko など）は、id に OIDC でログインさせてもらう側（RP）になる。ユーザー・パスキー・セッションは持たない
- **外部のアプリ**（Claude・ChatGPT などの MCP クライアント）には、id が soko・WorkFlowz の `/api/mcp` を使うためのトークンを出す。サービスはそれを検証するだけ
- つなぎ方は標準のプロトコルだけ。どの経路も「**id が署名した JWT を、相手が id の公開鍵（JWKS）で検証する**」形にそろえている

```
             ┌─────────────────────── ブラウザ ───────────────────────┐
             │  soko の画面                     id の画面               │
             │  (動画・プロフィール・招待・     (ログイン・登録・パスキー・│
             │   接続中のアプリ)                 プロフィール・招待・退会・│
             │                                   同意)                  │
             └──────┬───────────────────────────────┬─────────────────┘
                    │ Cookie(soko)                  │ Cookie(id)
                    ▼                               ▼
 ┌──── soko（RP ＋ MCP のリソースサーバー）┐  ┌──── id（IdP ＋ 認可サーバー）─────────┐
 │                                          │  │                                        │
 │ /auth/login・/auth/callback ─── ① OIDC ────▶│ better-auth                            │
 │ セッションの更新 ──────── ② リフレッシュ ──▶│   passkey・jwt・oauth-provider         │
 │ アカウントの画面 ──────── ③ アカウント API ▶│ /api/account/*                         │
 │ /api/mcp ◀──────────────── ④ JWKS ──────────│ /api/auth/jwks                         │
 │ /api/id/events ◀────────── ⑤ user.deleted ──│ outbox ＋ cron で送る・送り直す        │
 └──────────────────────────────────────────┘  └────────────────────────────────────────┘
```

Cookie はそれぞれのホストだけのもの（`Domain` 属性なし）で、親ドメイン（`.nw-union.net`）では共有しない。
設計の全体は [docs/design/split-from-soko.md](./docs/design/split-from-soko.md)。

<br />

## ✨ 機能

### メンバーが使う画面

id のアカウントのことは、すべて id のトップ（`/`）の **ACCOUNT のポップアップ**でできる。パスキーは id のホスト名に結び付くので、パスキーの操作は id の画面でしかできない。プロフィールと招待は、soko の画面からも（アカウントの API で）扱える。

| 画面 | 内容 | ログイン |
| :-- | :-- | :-- |
| `/` | トップ（下に詳しく） | 不要（ACCOUNT はログインしているときだけ） |
| `/login` | パスキーでログインする。soko や外部のアプリからのログインもここに来る | 不要 |
| `/welcome?invite=…` | 招待リンク。名前を入れて「パスキーを作って始める」を押すだけで、登録とパスキーの作成をする。使えないリンクなら、その旨を出す。パスキーの作成をやめた人も、パスキーを作るまでここから出られない | 不要（招待リンク） |
| `/claim?token=…` | soko からの引き継ぎリンク。「引き継ぐ」を押すと元のアカウントでログインし、`/welcome` でパスキーを作る（下の「soko からの引き継ぎ」） | 不要（引き継ぎリンク） |
| `/oauth/consent` | 外部のアプリ（MCP クライアント）への許可。スコープごとに選べ、書き込みのスコープは最初はオフ | 要る（ログインし直したばかり） |

トップ（`/`）:

- にゅーチャン（赤い猫のおばけ）が夜のベンチでしゃべって眠り、歩いて次のベンチへ行くアニメーション（`src/lib/pixel-dog/`）。タップで跳ね、NWU の色が変わる
- **ABOUT**: NWU の説明をポップアップで出す
- **LOGIN**（ログイン前）: その場でパスキーでログインし、ACCOUNT のポップアップを開く
- **ACCOUNT**（ログイン後）: NWU ACCOUNT のポップアップ（`src/lib/components/Account.svelte`）。`/#account` で開くと、最初から開く。サービスからは、このリンクで id のアカウントの画面に来る
  - プロフィール: アイコン画像・名前・イメージカラーの表示と編集
  - INVITES: 招待リンクの発行（リンクは発行した直後だけ見せる）・一覧・未使用の取り消し
  - PASSKEYS: パスキーの一覧・追加・削除
  - APPS: 許可している外部のアプリ（MCP のクライアント）の一覧（「Claude (Soko)」のように、使えるサービスを添える）と、許可の取り消し
  - ログアウト・退会

### サービスとアプリに提供するもの

| 機能 | 内容 |
| :-- | :-- |
| OIDC のプロバイダー | 自社のサービスのログイン。認可コード＋PKCE。ID トークン・userinfo・RP-Initiated Logout（`end_session_endpoint`） |
| OAuth 2.1 の認可サーバー | MCP クライアントの動的登録（DCR）・同意・トークンの発行。soko の `/api/mcp` 用のトークンを出す |
| アカウントの API | 自社のサービスのサーバーから、プロフィール・アイコン・招待・接続中のアプリを読み書きする（下の「アカウントの API」）。プロフィール・アイコン・招待は、id のトップのポップアップも使う |
| 退会のイベント | 退会を、署名付きの Security Event Token で自社のサービスに知らせる。届くまで送り直す |
| アイコン画像の配信 | `/files/avatars/<キー>`。ほかのサービスの画面からも読む |

<br />

## 🏗 設計

### トークンを受け取る 2 種類のクライアント

同じ認可サーバーからトークンを出すが、**スコープとリソース（RFC 8707 の `aud`）を分けて**、お互いの権限を越えられないようにしている（`server/oauth/scope.ts`）。

| | 自社のサービス（soko など） | 外部のアプリ（MCP クライアント） |
| :-- | :-- | :-- |
| 登録 | エンジニアが `scripts/register-client.mjs` で DB に登録する（下の「サービスの登録」）。持ち主は NWU（`referenceId = "nwu"`。人に結び付けない） | 動的登録（DCR）。認証なしで誰でも登録できる。PKCE 必須 |
| 種類 | confidential（`client_secret_basic`） | public・ネイティブ（ループバックのコールバックも可） |
| スコープ | `openid` `profile` `offline_access` `account` | `soko:read` `soko:write` `soko:admin` `workflowz:read` `workflowz:write` `offline_access` |
| 宛先（`aud`） | `<id>/api/account` | `<soko>/api/mcp`・`<workflowz>/api/mcp`（トークンのスコープはリソースごとに、そのサービスのものだけ） |
| 同意画面 | 出さない（`skip_consent`） | id の `/oauth/consent`。書き込みのスコープは最初はオフ |

- グラントは `authorization_code` と `refresh_token` だけ（`client_credentials` は使わない）
- 外部のアプリは `account` スコープを要求できない。DCR で許すスコープに入れず、リソースも登録のときに結び付けたクライアントにしか出さない（`enforcePerClientResources`）ので、二重に締め出される
- リダイレクト先は、登録どおりであることに加えて許可リストで絞る（`server/oauth/redirect.ts`）: 自社のサービスの origin（DB に登録した自社のクライアントの戻り先から作る）、`claude.ai`・`claude.com`・`chatgpt.com`・`chat.openai.com`、Muse の固定の URL、HTTP のループバック。認証情報やフラグメントの付いた URL は拒否する

### ログイン（自社のサービス）

soko などは事前登録の confidential クライアントとして、OIDC の認可コードフローで id にログインする。トークンの交換はサーバー間で行い、ブラウザにはトークンを渡さない。

```mermaid
sequenceDiagram
    autonumber
    participant B as ブラウザ
    participant S as soko
    participant N as id

    B->>S: GET /（未ログイン）
    S-->>B: 302 id の authorize（state・nonce・PKCE）
    B->>N: /api/auth/oauth2/authorize?scope=openid profile offline_access account&resource=<id>/api/account
    opt id に未ログイン
        N-->>B: /login（パスキー）
    end
    opt パスキーをまだ作っていない
        N-->>B: /welcome（作ったら authorize に戻す）
    end
    N-->>B: 302 soko の /auth/callback?code&state（skip_consent）
    B->>S: /auth/callback
    S->>N: token（client_secret ＋ PKCE）
    N-->>S: id_token・access_token・refresh_token
    S-->>B: 302 /（soko のセッションの Cookie）
```

- **ID トークンと userinfo** には、`profile` スコープのとき独自のクレームを入れる: `name`・`picture`（id の絶対 URL。画像は `Cross-Origin-Resource-Policy: same-site` で返すので、`*.nw-union.net` のサービスの画面に出せる）・`color`・`joined_at`。サービスは ID トークンだけで画面を表示できる。`email` は登録のための使い捨ての値なので要求しない
- **アクセストークン**は `aud = <id>/api/account` の JWT（`typ: at+jwt`）で、アカウントの API を呼ぶのに使う
- パスキーを作っていない人は、authorize を完了させずに `/welcome` に回す（`auth.ts` の `hooks.before`）。サービス側はパスキーの有無を気にしなくてよい

### トークンと鍵

| もの | 寿命・決まり |
| :-- | :-- |
| アクセストークン | 1 時間。JWT（`typ: at+jwt`）。`joined_at` クレーム付き（soko が DB を引かずにホームの New を決めるため） |
| リフレッシュトークン | 30 日。使うたびに作り直す（ローテーション） |
| 署名の鍵（ID トークン・アクセストークン） | better-auth の jwt プラグイン。DB（`jwks`）に暗号化して保存。30 日ごとに作り直し、古い鍵も 7 日は検証に使える。公開鍵は `/api/auth/jwks` |
| イベントの署名の鍵 | ES256。env `EVENT_SIGNING_KEY`（`bun scripts/generate-event-key.mjs` で作る）。公開鍵は `/api/events/jwks`。再送の cron から使えることと、ID トークンの鍵と用途を分けるため、別にしている |
| id のセッションの Cookie キャッシュ | 5 分。この間はページを開くたびに DB を読まない。代わりに、別の端末でのログアウトや退会が効くまで最大 5 分遅れる |

### 登録とパスキー

登録は**招待制**、ログインは**パスキーだけ**。

```mermaid
sequenceDiagram
    autonumber
    participant B as ブラウザ
    participant N as id

    Note over B: メンバーが ACCOUNT のポップアップ（か soko の画面）で招待リンクを作って渡す
    B->>N: 招待リンク /welcome?invite=… を開く
    Note over N: checkInvite で確かめる（ここでは使用済みにしない。リンクのプレビューで開かれても減らない）
    Note over B: 名前を入れて「パスキーを作って始める」を押す（ここからボタン 1 回）
    B->>N: sign-up（名前・招待のトークン invite・使い捨ての <UUID>@nwu.invalid ＋ ランダムなパスワード）
    Note over N: user.create.before: validateSignUp → claimInvite（同時に使っても成功は 1 回）<br/>after: linkInvitedUser
    B->>N: パスキーを作る
    N-->>B: トップのアカウントのポップアップ（/#account）
```

- **招待リンク**: `/welcome?invite=<トークン>`（`domain/Member/rule.ts` の `inviteUrl`）。トークンは 31 文字（紛らわしい文字を除いた英大文字と数字）から 16 文字（約 80 ビット）。リンクは発行した直後に 1 回だけ見せ、DB にはハッシュだけを置く。有効期限は 7 日。1 人が発行できるのは 3 回（`user.inviteLimit`。増やすときは DB を直接変える）。未使用なら取り消せて、枠が戻る
- **招待のトークン**は sign-up の要求の本体（`invite`）で送る。better-auth は知らない項目を保存せずに無視し、`auth.ts` の hook が本体から読んで使用済みにする
- **パスキーの作成をやめた人**（登録は済んだがパスキーが無い）は、トップ（`pages/index.server.ts`）とサービスへのログイン（`auth.ts` の `hooks.before`）で `/welcome` に戻し、パスキーを作ってもらう。ログインから 10 分を過ぎると作れなくなるので、新しい招待リンク（引き継ぎの人は引き継ぎリンク）で入り直すよう案内する
- **メール＋パスワード**はユーザーを作るためだけに使う。パスワードはブラウザが捨てるランダムな値で、誰も知らない。`/sign-in/email`・パスワードの変更とリセット・メールの確認などのエンドポイントは閉じている（`disabledPaths`）
- **パスキー**は、端末の本人確認（生体認証・PIN。`userVerification: required`）と、発見可能なクレデンシャル（`residentKey: required`）を必須にする。ユーザー名を入れずにログインでき、端末を持っているだけでは通らない。rpID は id のホスト名
- **ログインし直したばかりのセッション**（10 分以内。`FRESH_AGE_SECONDS`）でだけ、パスキーの追加・削除、退会、外部のアプリへの許可ができる。セッションが盗まれても、パスキーを差し替えて乗っ取られないように。許可済みの外部のアプリがつなぎ直すとき（authorize）も、セッションが古ければログインし直してもらう
- **ログインし直したとき**は、そのブラウザの古いセッションを終わらせ、サービスに出したトークンを新しいセッションに付け替える（`server/http/session-handover.ts`）。古いセッションが残って、ログアウトの後も使えることがないように
- **最後のパスキー**は、画面だけでなくサーバー側でも削除させない（ログインの手段がなくなるため）。数の確認と削除は 1 文の SQL で行うので、同時に削除しても 1 つは残る
- **プロフィール**: 変えるのはアカウントの API（`PATCH /api/account/profile`・`/api/account/avatar`）だけ。better-auth の `/update-user` は閉じ、`color` は登録でも設定させない（`input: false`）。名前は前後の空白を除いて 1〜30 文字。イメージカラーは `#rrggbb` だけ（style に埋め込むので、検証を通った値だけを保存する）。アイコンは JPEG・PNG・WebP の 2 MB まで（中身のバイト列で形式を確かめる）。R2 にランダムなキー（`<32 桁の 16 進>.jpg|png|webp`）で置き、キーを知らない人は辿り着けない

### soko からの引き継ぎ

soko を id でのログインに切り替えたとき、soko のメンバーを**同じユーザー ID のまま** id に写した（soko の視聴記録などはユーザー ID で結び付いているため）。soko のパスキーは id では使えない（rpID が違う）ので、メンバーごとの**引き継ぎリンク**で元のアカウントに入り、パスキーを作り直してもらう。

```sh
bun scripts/create-claim.mjs --remote                     # パスキーのない人全員の引き継ぎリンクを作る（--user <ID> で 1 人だけ。値を忘れたら、何も作らずに止まる）
```

- **引き継ぎリンク**: `/claim?token=<トークン>`（`domain/Member/rule.ts` の `claimUrl`）。トークンの形とハッシュは招待と同じ。有効期限は既定 14 日（`--days`）。作り直すと前の未使用のリンクは消える
- 開いただけでは使わない（リンクのプレビューで開かれても減らない）。「引き継ぐ」を押すと `POST /api/auth/claim/redeem`（`server/http/claim-plugin.ts`）がリンクを使用済みにして、その人のセッションを作り、`/welcome` でパスキーを作る
- 使えるのは 1 回だけで、その人がパスキーを持っていないときだけ（`redeemAccountClaim`。確かめて使用済みにするのは 1 文の SQL）。パスキーを作った後にリンクが漏れても、乗っ取りには使えない。レート制限は 1 分に 5 回
- 写したのは `user`・登録用の `account`・`invites` とアイコン画像。パスキー・セッション・OAuth のトークンと同意は写していない。soko の元のテーブルは消したので、写すスクリプト（`import-from-soko.mjs`）も消した（2026-12-22）

### 外部のアプリ（MCP）

soko の `/api/mcp` はトークンを検証するだけのリソースサーバー。認可サーバーの場所は、soko の protected resource metadata（RFC 9728）が教える。

```mermaid
sequenceDiagram
    autonumber
    participant A as MCP クライアント
    participant S as soko
    participant N as id

    A->>S: /.well-known/oauth-protected-resource/api/mcp
    S-->>A: authorization_servers: <id>/api/auth
    A->>N: メタデータ（/.well-known/oauth-authorization-server）→ DCR で登録
    A->>N: authorize（PKCE）→ /oauth/consent
    Note over N: ログインし直したばかりのセッションだけが許可できる<br/>書き込みのスコープは最初はオフ
    N-->>A: アクセストークン（iss = <id>/api/auth・aud = <soko>/api/mcp）
    A->>S: /api/mcp（Bearer）
    S->>N: JWKS（キャッシュする）
    Note over S: 署名・iss・aud・typ・期限・スコープと、メンバーかどうかを確かめる
```

- 許可の取り消しは、ACCOUNT のポップアップの「APPS」（接続中のアプリ）から、アカウントの API（`DELETE /api/account/connections/{clientId}`）で行う
- DCR は誰でもできるので、登録は 1 時間に 10 回まで（IP ごと）に制限する

### アカウントの API

呼び方は 2 つ（`server/http/account-api.ts` の `withAccountUser`）。

- **自社のサービスのサーバー**: ログインで受け取ったアクセストークン（`aud = <id>/api/account`・scope `account`）を `Authorization: Bearer` で付ける。サービスのサーバーが取り次ぐ（BFF）ので、CORS は要らない
- **id 自身の画面**（ACCOUNT のポップアップ）: ログイン中のセッション（Cookie）で呼ぶ。表の「画面」に ○ のあるものだけ。`Authorization` が無いときに限り、id 自身の画面からの要求（`Sec-Fetch-Site: same-origin`、無ければ同じ `Origin`）だけを受け付ける（別のサイトから Cookie 付きで送らせる CSRF を防ぐ）

| メソッドとパス | 内容 | 画面 |
| :-- | :-- | :-: |
| `GET /api/account` | 自分のプロフィール（`name`・`color`・`picture`・`joined_at`） | |
| `PATCH /api/account/profile` | 名前・色を変える（`{ name?, color? }`。`color: null` は色を外す）。変えた後のプロフィールを返す | ○ |
| `PUT /api/account/avatar` | アイコン画像を差し替える（`multipart/form-data` の `file`。切り抜き・縮小は呼ぶ側がする）。`{ picture }` を返す | ○ |
| `DELETE /api/account/avatar` | アイコン画像を外す（204） | ○ |
| `GET /api/account/invites` | 自分が発行した招待と、あと何回発行できるか | ○ |
| `POST /api/account/invites` | 招待を発行する（201。`token`・`days`・招待リンクの `url`）。トークンはこの応答でだけ返す | ○ |
| `DELETE /api/account/invites/{id}` | 未使用の招待を取り消す（204） | ○ |
| `GET /api/account/connections` | 許可している外部のアプリ | ○ |
| `DELETE /api/account/connections/{clientId}` | 外部のアプリへの許可を取り消す（204） | ○ |

- 失敗は `{ "error": "…", "message": "…" }`。トークンが無い・正しくなければ 401、スコープが足りなければ 403（Bearer のときは `WWW-Authenticate` も付ける）
- トークンの検証（`server/http/account-token.ts`）: id 自身の JWKS で署名を確かめ、`iss`（`<id>/api/auth`）・`aud` に `<id>/api/account` を含むこと・`typ: at+jwt`・`exp`・`sub`・scope に `account` があることを見る
- 招待の発行の応答には、招待リンク（`/welcome?invite=…`）も `url` に入れて返す。呼ぶ側は id の URL の形を知らなくてよい
- パスキーの追加・削除と退会は API にしない。本人確認（パスキーの操作）が要るので、サービスからは ACCOUNT のポップアップ（`/#account`）へのリンクにする
- id でログアウトしても、出したアクセストークンは期限（最長 1 時間）まで使える。変えられるのはプロフィールなどだけなので許容している

### ログアウトと退会の伝わり方

| 起きたこと | id がすること | サービスへの伝わり方 |
| :-- | :-- | :-- |
| id でログアウト | そのセッションで自社のサービスに出したリフレッシュトークンを消す（`session.delete.before` → `revokeSessionGrants`）。外部のアプリへの許可は残す | サービスの次のリフレッシュが断られ、ログアウトになる |
| プロフィールの変更 | ユーザーを更新する | サービスの画面で変えたときは、アカウントの API の応答ですぐに反映できる。id の画面で変えたときは、本人が次にサービスのページを開いたときのリフレッシュ（新しい ID トークン）で伝わる（soko なら、セッションの Cookie を id に聞かずに使う 5 分が過ぎてから）。本人がサービスを開かなければ、ほかのメンバーから見える名前も古いまま |
| 退会 | パスキー・セッション・OAuth のトークンはユーザーと一緒に消える。ユーザーを消す前に outbox に `user.deleted` を積み（積めなければ退会を止める）、消した後にアイコン画像と未使用の招待を消して、イベントを送る（`server/process/policy.ts`） | `user.deleted` のイベント。サービスはその人のデータとセッションを消す |

イベントは**退会（`user.deleted`）の 1 種類だけ**。ほかの変化はリフレッシュで伝わるので、イベントにしない（プロフィールの変更が、本人がサービスを開くまで伝わらないことは許している）。

```mermaid
sequenceDiagram
    autonumber
    participant B as ブラウザ
    participant N as id
    participant S as soko

    B->>N: 退会（ログインし直したばかりのセッションで）
    Note over N: beforeDelete → onUserDeleting<br/>outbox に積む（積めなければ退会を止める）
    Note over N: afterDelete → onUserDeleted<br/>アイコン・未使用の招待を消す
    N->>S: POST <events_uri>（application/secevent+jwt）
    Note over S: typ・iss・aud・署名を /api/events/jwks で確かめ、jti で重複を捨てる<br/>その人のデータとセッションを消す
    opt 2xx 以外・届かない
        Note over N: cron（5 分ごと）が送り直す。1 分から倍々（最長 6 時間）、14 回で諦める
    end
```

- 形式は Security Event Token（RFC 8417）の Push（RFC 8935）。ヘッダーは `typ: secevent+jwt`・`alg: ES256`・`kid`。クレームは `iss`（`ID_ORIGIN`）・`aud`（client_id）・`sub`・`jti`・`iat` と、`events: {"<id>/events/user.deleted": {"subject": {"format": "opaque", "id": "<ユーザー ID>"}}}`
- 送り先は、登録したクライアントの `metadata.events_uri`（soko なら `/api/id/events`）。受け取るのは `skip_consent` の自社のクライアントだけ
- `EVENT_SIGNING_KEY` か `ID_ORIGIN` が未設定か正しくない間は、送らずに残す（回数に数えないので諦めない）。送るものがあれば cron がエラーになるので、ログで気付ける。設定すれば送られる
- ユーザーを消す前に outbox に積むので、積むとき・送るときに失敗してもイベントは失われない。ユーザーがいる間は送らないので、退会に失敗しても届かない。受け取る側は、何度届いても同じ結果になる（冪等な）ように作る

### 守り

| 脅威 | 対策 | 場所 |
| :-- | :-- | :-- |
| セッションを盗まれてパスキーを差し替えられる | パスキーの追加・削除と退会は、ログインし直したばかり（10 分以内）のセッションだけ | `auth.ts` の `freshAge`・`hooks.before` |
| セッションを盗まれて、外部のアプリとしてトークンを取られる | 外部のアプリに認可コードを出すのは、許可済みでも、ログインし直したばかり（10 分以内）のセッションだけ。許可のスコープを書き換える better-auth の API は閉じる | `auth.ts` の `signup.shouldRedirect`・`disabledPaths` |
| ログインの手段がなくなる | 最後のパスキーはサーバー側でも削除させない（同時に削除しても 1 つは残る） | `deletePasskey` |
| パスキーのないまま、ほかのサービスに入る | authorize を止めて `/welcome` へ回す | `auth.ts` の `hooks.before` |
| ログインせずに同意の画面を見る | loader で `/login` へ送る | `pages/oauth/consent.server.ts` |
| 自社のクライアントを勝手に登録される（同意なしでログインさせられる） | 登録の画面と API を持たない。better-auth のクライアントの管理の API は誰にも許さず（`clientPrivileges: () => false`）、登録は本番の DB に書ける人（deploy できる人）がスクリプトで行う | `auth.ts`・`scripts/register-client.mjs` |
| 別のサイトから、ログイン中の Cookie でアカウントの API を呼ばせる（CSRF） | Cookie で呼べるのは一部だけで、id 自身の画面からの要求（`Sec-Fetch-Site`・`Origin`）に限る | `server/http/account-api.ts` |
| 認可コードを知らないサイトに渡す | リダイレクト先の許可リスト | `server/oauth/redirect.ts` |
| 表示する値への注入 | 色・画像は検証してから保存し、画面に出す前にもう一度確かめて style・src に埋め込む | `updateProfile`・`getDisplayUser` |
| 総当たり | レート制限を DB で数える（Worker のインスタンスをまたいでも効く）。パスキーのログインは 1 分に 10〜20 回、登録は 1 時間に 10 回、DCR は 1 時間に 10 回 | `auth.ts` の `rateLimit` |
| クリックジャッキング・XSS など | CSP（本番だけ）・`X-Frame-Options: DENY`・HSTS など | `middleware/00.security-headers.ts` |

### データ

D1 と R2 を使う。

| 置き場所 | もの | 作るところ |
| :-- | :-- | :-- |
| D1 `user`・`passkey`・`session`・`account`・`verification` | ユーザー（名前・イメージカラー・アイコンのパス・発行できる招待の数）・パスキー・セッション・登録用の email/password の行 | better-auth（`auth.ts`） |
| D1 `jwks` | ID トークン・アクセストークンの署名の鍵（暗号化して保存） | better-auth の jwt プラグイン |
| D1 `oauthClient`・`oauthAccessToken`・`oauthRefreshToken`・`oauthConsent` など | OAuth のクライアント・トークン・同意 | better-auth の oauth-provider |
| D1 `rateLimit` | レート制限の数 | better-auth |
| D1 `invites` | 招待（トークンのハッシュ・発行した人・期限・使った人） | `db/schema.ts` |
| D1 `outbox` | 送る前・送り直し待ちのイベント | `db/schema.ts` |
| D1 `account_claims` | 引き継ぎリンク（トークンのハッシュ・引き継ぐ人・期限・使った日時） | `db/schema.ts` |
| R2 | アイコン画像（`/files/avatars/<キー>` で配信） | `adapter/r2/avatar.ts` |

## 🔧 開発

```sh
bun install
bun run dev        # http://localhost:5173
bun run check      # フォーマット・lint・型チェック・テスト
bun run build
bun run test:e2e   # ビルドしたアプリの結合テスト（build の後に。e2e/）
bun run deploy     # Cloudflare Workers（nw-union のアカウント）に出す
```

- ローカルで登録を試すときは、`bun scripts/create-invite.mjs` で招待リンクを作って開く（`--remote` で本番の DB。最初のメンバーもこれで招待する）
- DB のスキーマ（`db/schema.ts`）を変えたら `bunx void db generate` でマイグレーションを作る
- R2 は `void.config.ts` の `inference.bindings.storage` で明示している。Void は使うバインディングを `routes/`・`pages/`・`src/` などの import から決めるが、`void/storage` を import しているのは `server/`・`adapter/` なので、書かないと用意されない（`void.config.ts` を変えたら開発サーバーを起動し直す）
- 登録は 1 時間に 10 回まで（IP ごと）なので、ローカルで何度も試すと止まる。そのときは `bunx void db execute "DELETE FROM rateLimit"` で数え直す
- コードの書き方（Functional DDD の層と、守ること）は [AGENTS.md](./AGENTS.md)

### 環境変数

| 名前 | 内容 |
| :-- | :-- |
| `BETTER_AUTH_SECRET` | better-auth の秘密鍵 |
| `ID_ORIGIN` | id の origin（イベントの `iss`） |
| `EVENT_SIGNING_KEY` | イベントの署名鍵（ES256 の秘密鍵の JWK）。`bun scripts/generate-event-key.mjs` で作る |
| `LOG_ADAPTER`・`LOG_LEVEL` | ログの出力先（json / console）と最小レベル |

### デプロイ

公開先は `https://id.nw-union.net` だけ（`void.config.ts` の `cloudflare.routes`）。workers.dev の URL は閉じている。
Cloudflare の Worker の名前は `id`（D1 は `id-db`、R2 は `id-storage`）。
id は OIDC の発行者（`iss`）とパスキーの rpID をリクエストのホスト名から決めるので、URL が 2 つあると、発行者もパスキーも 2 つに分かれてしまう。
rpID は `id.nw-union.net` なので、ほかのサブドメイン（`soko.nw-union.net` など）からは id のパスキーを使えない。最初のメンバーがパスキーを作った後は、ドメインを変えると全員がパスキーを作り直すことになる。

```sh
bunx void cloudflare login
bun run deploy                                   # D1・R2 を作り、マイグレーションを流し、ドメインを付ける
bun scripts/generate-event-key.mjs               # イベントの署名鍵を作る
bunx void secret put EVENT_SIGNING_KEY           # ↑ の秘密鍵
bunx void secret put ID_ORIGIN                  # https://id.nw-union.net
bun scripts/create-invite.mjs --remote           # 最初のメンバーの招待リンク（id を一度開いてから）
```

### サービスの登録

自社のサービス（soko など）は、エンジニアがスクリプトで DB に直接登録する。登録の画面と API は持たない。
自社のサービスの一覧は DB（`oauthClient` の同意画面を出さないクライアント）が正で、id はそこから、ログインの戻り先の許可（`auth.ts` の `validateRedirectUri`）を作る。サービスを足すのに id のデプロイも環境変数も要らない。

```sh
bun scripts/register-client.mjs soko --remote   # 本番の DB に登録する（id を一度開いてから）
bun scripts/register-client.mjs party --remote
bun scripts/register-client.mjs sgby --remote
```

1. クライアントの決まり（`client_id`・名前・リダイレクト先・ログアウト後の戻り先・イベントの送り先。party のようにメンバーのデータを持たないサービスは、イベントの送り先を `null` にする）は、`scripts/register-client.mjs` の `CLIENTS` にコードで書く。変えるときは PR でレビューする
2. スクリプトを実行すると、`client_secret` を作って 1 回だけ表示する。DB には better-auth と同じ形のハッシュ（SHA-256 の base64url）だけを置く
3. 表示された `client_id`・`client_secret` をサービスの環境変数（secret）に入れる。`client_secret` はコードに書かない

- もう一度実行すると、設定を書き直し、`client_secret` を作り直す（前の `client_secret` は使えなくなる）。削除は `bunx void db execute "DELETE FROM oauthClient WHERE clientId = '<client_id>'"`
- 登録するクライアント: 同意画面を出さない（`skip_consent`）・PKCE 必須・`client_secret_basic`・scope は `openid profile offline_access account`・持ち主は NWU（`referenceId = "nwu"`）
- アカウントの API（`<id>/api/account`）のリソースに結び付ける。ログインの authorize と token で `resource=<id>/api/account` を付けると、アクセストークンがこの API 用の JWT になる（ID トークン・リフレッシュトークンも一緒に出る）。このリソースの行は id が起動したときに作るので、id を一度開いてから実行する
- soko の MCP のリソース（`https://soko.nw-union.net/api/mcp`）は、MCP のスコープと同じく soko の API の決まりなので、コード（`server/oauth/scope.ts` の `SOKO_MCP_RESOURCE`）に書く
- better-auth の oauth-provider のテーブル（`oauthClient`・`oauthClientResource`）に直接書くので、better-auth を更新して列が変わったら、スクリプトも合わせる
- better-auth のクライアントの管理の API（作成・変更・削除など）は、誰にも使わせない（`auth.ts` の `clientPrivileges`）。外部のアプリの DCR はこれまでどおり
- リダイレクト先は https だけ。better-auth は web のクライアントに http の戻り先を許さないので、ローカルで soko とつなぐときは `auth.ts` に `allowInsecureRedirectUri` を足す必要がある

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

### Member / Claim（soko からの引き継ぎ）

| 種類 | 名前 | 内容 |
| :-- | :-- | :-- |
| WF | `redeemAccountClaim` | 引き継ぎリンクを使用済みにし、引き継ぐユーザーの ID を返す。1 回だけ・パスキーのない人だけ |

### Member / Profile（プロフィール・ログイン）

| 種類 | 名前 | 内容 |
| :-- | :-- | :-- |
| WF | `updateProfile` | 名前・イメージカラーを変える（アカウントの API。プロフィールを変える唯一の入口） |
| WF | `validateSignUp` | 登録の入力を確かめる（better-auth の sign-up の手前） |
| WF | `changeAvatar` | アイコン画像を差し替える |
| WF | `removeAvatar` | アイコン画像を外す |
| WF | `cleanupDeletedUser` | 退会後の後始末（画像・未使用の招待） |
| WF | `deletePasskey` | パスキーを削除する。最後の 1 つは消さない |
| WF | `checkOAuthConsent` | 外部のアプリへの許可の前に、ログインし直した直後か確かめる |
| Qry | `getProfile` | 本人のプロフィール（アカウントの API） |
| Qry | `getDisplayUser` | 画面に出すユーザー |
| Qry | `hasPasskey` | パスキーを作ったか。未作成ならトップとサービスへのログイン（authorize）から `/welcome` へ戻す |
| Qry | `getPasskeySetup` | 今のセッションでパスキーを作れるか（作った・作れる・時間が経って作れない）。`/welcome` と `/claim` の出し分けに使う |
| Qry | `getAvatarFile` | アイコン画像のファイル（配信用） |

### Member / Connection（外部のアプリ・自社のサービス）

| 種類 | 名前 | 内容 |
| :-- | :-- | :-- |
| WF | `revokeConnectedApp` | 外部のアプリ（MCP のクライアント）への許可を取り消す |
| WF | `revokeSessionGrants` | id からログアウトしたとき、そのセッションで自社のサービスに出したリフレッシュトークンを消す |
| WF | `moveSessionGrants` | 同じ人がログインし直したとき、古いセッションで出したトークンを新しいセッションに付け替える |
| WF | `cleanupUnusedApps` | 誰の許可もトークンも残っていない外部のアプリの登録を、登録から 24 時間たっていれば消す。`crons/cleanup-unused-apps.ts` が 1 日 1 回呼ぶ |
| Qry | `listConnectedApps` | 許可している外部のアプリの一覧 |
| Qry | `listFirstPartyOrigins` | 自社のサービスの戻り先の origin。ログインの戻り先の許可リストに入れる |

### Event（サービスへのお知らせ）

| 種類 | 名前 | 内容 |
| :-- | :-- | :-- |
| WF | `publishUserDeleted` | 退会を、イベントを受け取るサービスごとに outbox へ積む。ユーザーを消す前に呼ぶ |
| WF | `deliverEvents` | outbox のイベントを Security Event Token（RFC 8417）にして送る（RFC 8935）。失敗したら 1 分から倍々（最大 6 時間）で再送し、14 回で諦める。`EVENT_SIGNING_KEY` か `ID_ORIGIN` がなければ、回数を進めずにエラーにする。`crons/deliver-events.ts` が 5 分ごとに呼ぶ |

<br/>
<br/>

--

Happy hacking 💛
</samp>
