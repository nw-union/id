# id 設計書: soko からメンバー管理と認証を切り出す

- 状態: 案（レビュー待ち）
- 作成: 2026-12-04 / 更新: 2026-12-08（id の画面をパスキーと同意に要るものだけにし、プロフィール・招待・接続中のアプリは soko の画面から id の API で扱う形に変えた）/ 2026-12-22（id のトップに ACCOUNT のポップアップを置き、プロフィールの編集と招待リンクの発行も id でできるようにした。招待はリンクを開くだけで登録できる形にした。移行の仕組みはいったんなくした） / 2026-12-22（移行は、同じユーザー ID で写して引き継ぎリンクを渡す形にした。接続中のアプリは id の ACCOUNT のポップアップに出す） / 2026-12-24（ドット絵のトップと ACCOUNT・ABOUT のポップアップをなくし、トップ（`/`）にアカウントの画面をそのまま出す形にした。この文書の「ACCOUNT のポップアップ」は、トップのアカウントの画面と読み替える）
- 今の作りは [README](../../README.md) が正。この文書は切り出しの設計と、決めたことの記録
- 対象: `id`（新規）・`soko`（Void / Cloudflare Workers / better-auth 1.7.27 / D1 / R2）

## 0. 結論

**id を NWU の ID 基盤（OpenID Connect のプロバイダー + OAuth 2.1 の認可サーバー）にし、soko はそれを使う「ログインさせてもらう側（RP）」と「MCP のリソースサーバー」だけになる。soko からは better-auth（と Void の認証）をなくす。**

- id（`https://net.nw-union.net`）が持つもの: ユーザー・パスキー・セッション・招待・プロフィール（名前・イメージカラー・アイコン）・退会・外部アプリ（MCP クライアント）の許可と同意画面・トークンの発行
- **id の画面**: ログイン・登録（招待リンク）・外部アプリの同意と、トップの ACCOUNT のポップアップ（プロフィールの編集・招待リンクの発行・パスキーの追加と削除・退会）。プロフィール・招待・接続中のアプリは、**soko の画面**からも id の API（アカウントの API）で扱える（4.6・7.5）
- soko が持つもの: 動画（Content）・通知（Notification）・視聴記録・MCP の `/api/mcp`（トークンを**検証するだけ**）・アカウントの画面（id の API を呼ぶだけ。データは持たない）
- つなぎ方は標準のプロトコルだけにする
  1. **ログイン**: soko → id の OIDC（認可コード + PKCE）。id 側は soko が今 MCP 用に使っている `@better-auth/oauth-provider` をそのまま OIDC プロバイダーとして使う（`openid` スコープ・userinfo・`skip_consent` に対応している）。soko 側は `oauth4webapi` で RP の処理だけを書く。**セッションは D1 の `sessions` に置き、表示に要る値は暗号化した Cookie にも写す**（ふだんは Cookie だけで済み、DB を読むのは更新のときだけ。4.1〜4.3）
  2. **MCP のトークン**: id が発行し、`aud = https://soko.nw-union.net/api/mcp`。soko は id の JWKS で検証する（いまの `server/mcp/auth.ts` は `iss` を変えるだけ）。ブラウザのセッションも MCP も「id が署名した JWT を検証する」同じ仕組みになる
  3. **soko → id のアカウントの API**: プロフィール・招待・接続中のアプリの読み書き。soko のサーバーが、ログインで受け取ったアクセストークン（`aud = https://net.nw-union.net/api/account`、scope `account`）で呼ぶ（4.6）
  4. **id → soko の通知**: 退会（`user.deleted`）だけ。id が署名した Security Event Token（RFC 8417 の形の JWT）を soko の Webhook に POST する。送れなければ id が再送する。プロフィールの変更とログアウトは、セッションの更新（リフレッシュ）で soko に伝わるので、イベントは要らない
- 一番の難所は **パスキーの rpID**。今のパスキーは `rpID = soko.nw-union.net` で作られていて（`auth.ts` で `rpID` を指定していないので、better-auth が baseURL のホスト名を使う）、**id.nw-union.net では使えない**。移行時に全員にパスキーを作り直してもらう（6 章）

## 1. 目的とスコープ

### 目的

- メンバー（人）と認証を soko から外し、今後 NWU の別のサービスを作るときにも同じメンバー・同じパスキーでログインできるようにする
- soko を「動画を見る場所」の責務だけにする。soko の `auth.ts` に集まっている招待・パスキー・OAuth の複雑さを id に閉じ込める

### やること

- id の新規作成（Void / Cloudflare Workers / D1 / R2。soko と同じ構成・同じ Functional DDD の書き方）
- soko の Member コンテキスト・better-auth の設定・ログイン / 登録 / 同意の画面を id に移す
- soko を id の RP に作り替え、better-auth・`void/auth`・`auth.ts` を soko から取り除く
- 既存のユーザー・招待・アイコン画像の移行（ユーザー ID は変えない）

### やらないこと

- メンバーの権限（ロール）。今と同じく「メンバーなら誰でも」
- soko 以外のサービスの対応（id は複数の RP を前提に作るが、最初の RP は soko だけ）
- 共通コード（`domain/shared`・`lib`）の npm パッケージ化。最初はコピーし、落ち着いたら `@nw-union/nw-utils` に寄せる
- パスワード・ソーシャルログイン。ログインは今と同じくパスキーだけ

## 2. 全体像

```
                  ┌──────────────────────── ブラウザ ─────────────────────────┐
                  │  soko の画面                      id の画面                 │
                  │  (動画・プロフィール・招待・      (ログイン・登録・パスキー・ │
                  │   接続中のアプリ)                  退会・同意)              │
                  └──────┬─────────────────────────────────┬──────────────────┘
                         │ Cookie(soko)                    │ Cookie(id)
                         ▼                                 ▼
 ┌──────── soko (Worker + D1、better-auth なし) ┐   ┌──────── id (Worker + D1 + R2) ──────────┐
 │                                              │   │                                          │
 │ server/auth/（自前の RP。oauth4webapi）      │   │ better-auth（IdP / AS）                  │
 │   /auth/login・/auth/callback ───────────────────▶│   passkey (rpID = id.nw-union.net)      │
 │   sessions（D1）+ 暗号化した Cookie    OIDC  │   │   oauth-provider (OIDC + MCP 用の AS)    │
 │   期限が来たら refresh_token で更新 ─────────────▶│   jwt (JWKS)                             │
 │ members テーブル（id・joined_at だけ）       │   │                                          │
 │                                              │   │                                          │
 │ アカウントの画面 ── アクセストークン ────────────▶│ /api/account/*（4.6）                    │
 │                                              │   │                                          │
 │ domain/Content       domain/Notification     │   │                                          │
 │ routes/api/mcp ── JWT を検証 ── JWKS ◀───────────│ /api/auth/jwks                           │
 │                                              │   │                                          │
 │ routes/api/id/events ◀──── SET (署名つき) ──────│ domain/Member  (招待・プロフィール・      │
 │   (退会: user.deleted)                       │   │                アイコン・接続中のアプリ) │
 │                                              │   │ domain/Event   (outbox・再送)            │
 └──────────────────────────────────────────────┘   └──────────────────────────────────────────┘
```

Cookie は各サービスのホストだけのもの（`Domain` 属性を付けない）にする。親ドメイン（`.nw-union.net`）で Cookie を共有する方式は取らない（7.1）。

## 3. 境界: 何がどちらに行くか

### 3.1 ドメイン（コンテキスト）

| いまの soko | 行き先 | 備考 |
| :-- | :-- | :-- |
| `domain/Member`（招待: `issueInvite`・`revokeInvite`・`checkInvite`・`claimInvite`・`linkInvitedUser`・`listInvites`） | **id** | そのまま移す。発行・取り消し・一覧の画面は id の ACCOUNT のポップアップと soko（4.6）。招待リンクでの登録は id |
| `domain/Member`（プロフィール: `updateProfile`・`validateSignUp`・`changeAvatar`・`removeAvatar`・`getAvatarFile`・`getDisplayUser`・`hasPasskey`） | **id** | soko は表示に要る値（名前・色・アイコンの URL）をセッションの Cookie に持つ（4.2）。編集の画面は soko に置き、id のアカウントの API（4.6）を呼ぶ |
| `domain/Member`（アカウント: `cleanupDeletedUser`・`checkPasskeyDeletion`・`checkOAuthConsent`） | **id** | `cleanupDeletedUser` は 2 つに割れる。id はアイコン・招待を消し、soko の分（購読・視聴記録）はイベントで soko が消す（5 章） |
| `domain/Member`（接続中のアプリ: `listConnectedApps`・`revokeConnectedApp`） | **id** | OAuth のトークンを発行するのが id になるため。一覧と取り消しの画面は soko（4.6） |
| `domain/Member`（`getMemberStatus`） | **soko** に残す | MCP のトークンを止めるのに使う。soko の `members`（3.3）にいるかで判断する |
| `domain/Content` | soko | 変更なし（`listMembers` の読み先だけ 3.3 の `members`） |
| `domain/Notification` | soko | 変更なし |
| `domain/shared`・`lib/` | 両方 | コピー。差分が出たら nw-utils に寄せる |

### 3.2 テーブル

| テーブル | 行き先 | 備考 |
| :-- | :-- | :-- |
| `user` | **id** | ID はそのまま id に移す。soko からは消す（代わりに `members`。3.3） |
| `passkey` | id | rpID が変わるので、移しても認証には使えない（6 章）。記録として移すだけ |
| `session`・`verification` | id（新規） | 移行しない（移行時に全員ログアウト）。soko からは消し、代わりに自前の `sessions`（4.2） |
| `account` | id | 登録用の email/password の行（今と同じ）。soko からは消す |
| `invites` | id | そのまま移す |
| `jwks`・`oauth*` | id（新規） | 鍵とトークンは移さない。MCP の接続はつなぎ直してもらう（6.4） |
| R2 のアイコン画像 | id | バケットごとコピー（id 用の新しいバケット） |
| `videos`・`playlists`・`playlist_videos`・`video_watches`・`push_subscriptions`・`rate_limits` | soko | 変更なし |
| `members`（新規） | soko | 3.3 |
| `sessions`（新規） | soko | 4.2 |

### 3.3 soko の `members` テーブル

soko から `user` テーブルはなくなるが、**ログインしていない人についての情報**が 2 か所で要る。

- `domain/Content` の `listMembers`（通知のバッジの本数 `countUnwatchedNew` で、購読しているメンバーの登録日を引く）
- `getMemberStatus`（MCP のトークンを、退会した人のものなら止める）

そのため、soko の DB に最小限の写しを置く。

```
members
  user_id    text primary key   -- id の sub（= 今の user.id）
  joined_at  text not null      -- id の登録日時（ホームの New の判定に使う）
  updated_at text not null
```

- 書き込むのは 3 か所だけ: ログイン（`/auth/callback`）で upsert、セッションの更新で upsert（消えていたら戻さない。4.3）、`user.deleted` で削除（5 章）
- 名前・色・アイコンは持たない（他人の表示は soko にないため）。自分の表示はセッションの Cookie に持つ
- `user_id` は今の `user.id` と同じ値なので、`video_watches.user_id`・`push_subscriptions.user_id` はそのまま使える
- 視聴の記録（`insertWatch`）・購読（`subscribe`）は `members` にいる人だけ書けるようにする（退会のイベントの後、Cookie の期限までの間に書かれた行が残らないように）

## 4. 認証の流れ

### 4.1 soko へのログイン（OIDC）

```mermaid
sequenceDiagram
    autonumber
    participant B as ブラウザ
    participant S as soko
    participant H as id

    B->>S: GET /
    Note over S: 未ログイン
    S-->>B: 302 /auth/login<br/>(state・nonce・PKCE を作り、短命の Cookie に入れる)
    B->>H: GET /api/auth/oauth2/authorize<br/>?client_id=soko&scope=openid profile ...
    opt id に未ログイン
        H-->>B: /login（パスキーでログイン）
    end
    opt パスキー未作成
        H-->>B: /welcome（パスキーを作る）
    end
    Note over H: soko は skip_consent なので同意画面なし
    H-->>B: 302 soko/auth/callback?code=...&state=...
    B->>S: GET /auth/callback?code=...&state=...
    Note over S: state を確かめる
    S->>H: POST token（サーバー間・client_secret + PKCE）
    H-->>S: id_token / access_token / refresh_token
    Note over S: id_token を検証（署名・iss・aud・nonce）<br/>members に upsert・sessions に 1 行作る
    S-->>B: 302 /（Cookie: セッション ID と表示用の値を暗号化したもの）
```

- soko は **事前登録の confidential クライアント**（`client_id = soko`、シークレットは soko の secret に置く）。`skip_consent: true`（同じ運営者のサービスなので同意画面を出さない）。動的登録（DCR）は MCP のクライアント専用
- soko が要求するスコープ: `openid profile`（＋ id 独自のクレーム `color`・`joined_at`）。`email` は使い捨ての値なので要求しない
- soko の `middleware/01.auth.ts` の「未ログインなら `/login`」は「未ログインなら `/auth/login`（→ id）」に変わる。「パスキー未作成なら `/welcome`」は **id の責任**になり、soko からは消える（id はパスキーのない人の認可を完了させない）
- RP の処理（認可リクエスト・state / nonce / PKCE・トークンの交換・ID トークンの検証）は `oauth4webapi`（OpenID の認定を受けた RP 用のライブラリ。Workers で動く）に任せる。`jose` だけで書くこともできるが、検証の漏れが怖いので使わない
- ログアウト: soko の `sessions` の行と Cookie を消し、id の `end_session_endpoint` へ送る（RP-Initiated Logout）。id のセッションも消す

### 4.2 soko のセッション

better-auth の代わりに、soko が自分でセッションを持つ。BFF（RFC 10017 の Backend for Frontend）の形で、トークンはブラウザの JavaScript に渡さない。

- **リフレッシュトークンはサーバー側（D1 の `sessions`）に置き、Cookie には入れない**
- **Cookie にはセッション ID と、表示に要る値の写しを暗号化して入れる**。ふだんのリクエストは Cookie の復号だけで済ませ、DB を読むのは更新（4.3）のときだけにする（今の better-auth の `cookieCache` と同じ考え方）

#### テーブル

```
sessions
  id                text primary key  -- ランダム（256 bit）。Cookie に入れる
  user_id           text not null     -- id の sub
  refresh_token     text not null     -- id のリフレッシュトークン。SESSION_SECRET で暗号化（AES-GCM）して保存
  access_token      text not null     -- id のアクセストークン（アカウントの API 用。4.6）。同じく暗号化して保存
  access_token_expires_at text not null -- アクセストークンの期限（1 時間）
  profile           text not null     -- 表示用の値（name・color・image・joined_at）の JSON。更新に負けたリクエストが Cookie を作り直すのに使う
  refreshed_at      text not null     -- 最後に id から取り直した日時
  refreshing_until  text              -- 更新中の印（4.3）。空か過去なら、誰も更新していない
  expires_at        text not null     -- セッションの寿命（id のリフレッシュトークンの寿命まで）
  created_at        text not null
```

- `user_id` に索引を張る（`user.deleted` で、その人の行をまとめて消すため）
- 期限切れの行は、全件の同期の cron（今 `rate_limits` の古い行を消しているところ）で消す

#### Cookie

- `__Host-soko_session`（HttpOnly・Secure・SameSite=Lax・`Path=/`・`Domain` なし・`Max-Age` は `expires_at` まで）
- 中身は `jose` の JWE（`dir` + `A256GCM`。鍵は soko の secret `SESSION_SECRET`。今の `BETTER_AUTH_SECRET` の代わり）:

  | 項目 | 用途 |
  | :-- | :-- |
  | `sid` | `sessions.id` |
  | `sub` | ユーザー ID |
  | `name`・`color`・`image` | 画面の表示（今の `getDisplayUser` の結果。`image` は id の絶対 URL） |
  | `joined_at` | ホームの New の判定 |
  | `issued_at` | この Cookie を作った日時（4.3 で、ほかのタブが先に更新したかを見る） |
  | `fresh_until` | この時刻までは DB にも id にも聞かずに使う（5 分） |

#### 使い方

- 毎リクエストのすることは **Cookie の復号だけ**。`fresh_until` を過ぎていたら、ページを開いたときだけ 4.3 の更新をする
- `getUser()`・`requireAuth()`（`void/auth`）は、自前の `server/http/session.ts` の `getMember(c)`・`requireMember(c)` に置き換える（`pages/*.server.ts`・`routes/api/*` の 14 か所ほど）
- **CSRF**: Void の認証は「別の origin からの POST などではセッションを使わない」を自動でしていたが、それがなくなる。ミドルウェアで `POST`・`PUT`・`PATCH`・`DELETE` の `Origin` を確かめる（Hono の `csrf()`）。SameSite=Lax と合わせて二重に守る
- ドメインの決まり（AGENTS.md）に合わせ、セッションの読み書きは `adapter/drizzle/session.ts` に、日時は `ClockPort`、ID は `RandomPort` から取る

### 4.3 セッションの更新（リフレッシュ）

**更新するのはページを開いたとき（`GET` のページ）だけ**にする（決定）。API（`fetch`）は更新せず、`fresh_until` を過ぎた Cookie でも受け付ける（`sessions` の行が消えていれば、次にページを開いたときにログアウトになる）。

`fresh_until` を過ぎた Cookie でページを開いたとき、ミドルウェアは次の順に進む。

```mermaid
flowchart TD
    A[Cookie の fresh_until を過ぎた<br/>GET のページ] --> B{sessions に<br/>sid の行がある?}
    B -- ない --> L[ログアウト扱い<br/>Cookie を消して /auth/login へ]
    B -- ある --> C{refreshed_at が<br/>Cookie の issued_at より後?}
    C -- はい<br/>ほかのタブが更新済み --> R[行の profile で<br/>Cookie を作り直す]
    C -- いいえ --> D{更新中の印を取れた?<br/>UPDATE … WHERE refreshing_until<br/>が空か過去}
    D -- 取れない<br/>ほかのタブが更新中 --> P[古い Cookie のまま通す]
    D -- 取れた --> E[id に refresh_token を送る]
    E -- 成功 --> F[行を更新<br/>refresh_token・access_token・profile・refreshed_at<br/>印を外す・members に upsert<br/>Cookie を作り直す]
    E -- invalid_grant<br/>退会・取り消し --> G[行を消す] --> L
    E -- id に届かない --> H[印を外して<br/>古い Cookie のまま通す]
```

- **同時に開いたタブの競合**: 更新中の印（`refreshing_until`。10 秒）を 1 文の `UPDATE … WHERE` で取り、取れた 1 本だけが id に聞く。リフレッシュトークンのローテーションで「使い回し」とみなされて全部失効することはない。負けたタブは古い Cookie のまま通し、次にページを開いたときに、勝ったタブが書いた `profile` で Cookie を作り直す（id には聞かない）
- **プロフィールの変更**を soko の画面で行ったときは、soko はアカウントの API の応答で、すぐに自分の Cookie と `sessions.profile` を作り直す（4.6）。id の画面で変えたときは、本人が次に soko のページを開いたときのリフレッシュ（新しい ID トークン）で伝わる。Cookie は 5 分は id に聞かずに使うので、最短でも 5 分たってから、そのあとページを開いたときになる（名前は ID トークンから取るので、アクセストークンの寿命の 1 時間は関係ない）。本人が soko を開かなければ伝わらず、リフレッシュトークンの寿命（30 日）が切れてログインし直したときに必ず新しくなる。ほかのメンバーから見える名前（`members`）も、本人の soko のセッションが更新されたときに上書きされるので、本人が soko を開くまで古いまま。これを許して、`user.updated` のイベントは作らない（即座に伝えたくなったら足す）
- **退会・id でのログアウト**は、id がリフレッシュを断るので、soko でもログアウトになる（`session.revoked` のイベントは要らない）。退会ではユーザーごとリフレッシュトークンが消える。ログアウトでは、id がその人の soko 向けのリフレッシュトークンを取り消すようにする（better-auth の hooks。要検証）。どちらも soko に効くまで最大 5 分遅れる（今の `cookieCache` と同じ）
- **soko 側でのログアウト**（soko のログアウト・`user.deleted`）は `sessions` の行を消す。Cookie を盗まれていても、次の更新（最大 5 分後）で使えなくなる。id に頼らずに止められる
- id に届かない（落ちている）ときは、古い Cookie のまま通す（`expires_at` まで）。見るだけのサービスなので、止めるより使える方を取る

### 4.4 登録（招待）

今の soko の流れ（招待トークン → 短命の Cookie → sign-up 時に `claimInvite` → `/welcome` でパスキー作成）を**そのまま id に移す**。招待リンクは `https://net.nw-union.net/welcome?invite=…` で、開いて名前を入れ、ボタンを 1 回押すと登録とパスキーの作成まで済む。招待の**発行**は id の ACCOUNT のポップアップか、soko の画面から id の API で行う（4.6）。

### 4.5 MCP（外部アプリ）

| | いま | 切り出した後 |
| :-- | :-- | :-- |
| 認可サーバー（AS） | soko（`/api/auth/oauth2/*`） | id |
| 同意画面・接続中のアプリ | soko（`/oauth/consent`・`/api/connections`） | 同意画面は id（`/oauth/consent`）。接続中のアプリは soko の画面から id の `/api/account/connections`（4.6） |
| `/.well-known/oauth-protected-resource/api/mcp` | soko（AS は soko） | soko（`authorization_servers: ["https://net.nw-union.net/api/auth"]`） |
| `/.well-known/oauth-authorization-server` | soko | id |
| トークンの検証 | soko（自分の JWKS） | soko（id の JWKS。キャッシュする） |
| スコープ | soko の `server/mcp/scope.ts`（`videos:read` など） | **リソースごとに id に登録**（7.3）。`soko:read` など |

- アクセストークンは今と同じ JWT（`typ: at+jwt`）。`iss = https://net.nw-union.net/api/auth`、`aud = https://soko.nw-union.net/api/mcp`、`joined_at` クレームも今と同じ
- 退会した人のトークンを止めるのは今と同じく soko の `getMemberStatus`（`members` にいるか）。`user.deleted` で `members` から消えれば、その時点で止まる
- 「同意はログインし直したばかりのセッションだけ」（`checkOAuthConsent`）は id に移る
- MCP の設計書（soko の `docs/design/mcp.md`）の 5 章のセキュリティの決まりはそのまま守る。変わるのは「AS がどこにあるか」だけ

### 4.6 soko → id のアカウントの API

soko の画面でのプロフィールの編集・招待の発行・接続中のアプリの一覧は、データが id にあるので、soko のサーバーが id の API を呼ぶ（BFF。ブラウザから別のオリジンの id の API は呼ばない。CORS も要らない）。プロフィール・アイコン・招待の API は、id 自身の ACCOUNT のポップアップも、ログイン中のセッション（同じオリジンからの要求だけ）で呼ぶ。

```mermaid
sequenceDiagram
    autonumber
    participant B as ブラウザ
    participant S as soko
    participant H as id

    B->>S: PATCH /api/profile（soko の Cookie）
    Note over S: Cookie からセッション<br/>sessions の access_token を取り出す<br/>（期限切れなら 4.3 と同じ手順で更新）
    S->>H: PATCH /api/account/profile<br/>Authorization: Bearer <アクセストークン>
    Note over H: JWT を検証（署名・iss・aud・typ・scope）<br/>sub のユーザーを更新
    H-->>S: 200（新しいプロフィール）
    Note over S: sessions.profile と Cookie を作り直す
    S-->>B: 200（Set-Cookie）
```

#### トークン

- soko は、ログイン（4.1）で `resource=https://net.nw-union.net/api/account` と scope `account` も要求する。id が返すアクセストークンは JWT（`typ: at+jwt`・`aud` にこのリソース・`sub` はユーザー ID・寿命 1 時間）
- `account` は id の「リソース」（`/api/account`）に結び付けたスコープで、**自社のサービス（管理用の画面で登録したクライアント）だけ**が使える。外部のアプリ（DCR）は要求できない。二重に止める: スコープを `clientRegistrationAllowedScopes` に入れない（`invalid_scope`）、リソースは登録のときに結び付けたクライアントにしか出さない（`enforcePerClientResources` の既定。`invalid_target`）
- リソースの `allowedScopes` は `openid profile offline_access account`。要求したスコープとの共通部分がトークンのスコープになるので、OIDC のスコープも入れておく（入れないと ID トークンとリフレッシュトークンが出ない）。`openid` を含むと、アクセストークンの `aud` には userinfo の URL も入る（配列）。id は `aud` にこのリソースが含まれるかで確かめる
- id の検証（`server/http/account-token.ts`）: id 自身の JWKS で署名、`iss`（`<id>/api/auth`）・`aud`・`typ: at+jwt`・`exp`・`sub`、scope に `account` があること。トークンが無い・正しくないなら 401、スコープが足りなければ 403（`WWW-Authenticate: Bearer error="…"`）
- soko はアクセストークンを `sessions` に暗号化して置く（4.2）。ページを開いたときの更新（4.3）で一緒に取り直すので、ふだんは期限内。API を呼ぶ時点で切れていたら、その場で 4.3 と同じ手順（更新中の印を取ってからリフレッシュ）で取り直す
- id でログアウトしても、出したアクセストークンは期限（最長 1 時間）まで使える。アカウントの API はプロフィールなどを変えるだけなので許容する。退会では id にユーザーがいなくなるので、その時点で使えなくなる

#### API（id）

すべて `Authorization: Bearer <アクセストークン>`。失敗は `{ "error": "…", "message": "…" }`（`message` は画面にそのまま出してよい日本語）。

| メソッドとパス | 内容 | 使う操作（`MemberUsecase`） |
| :-- | :-- | :-- |
| `GET /api/account` | 自分のプロフィール（`name`・`color`・`picture`・`joined_at`。ID トークンのクレームと同じ名前） | `getProfile` |
| `PATCH /api/account/profile` | 名前・色を変える。`{ name?, color? }`（`color: null` は色を外す）。変えた後のプロフィールを返す | `updateProfile` |
| `PUT /api/account/avatar` | アイコン画像を差し替える（`multipart/form-data` の `file`）。`{ picture }` を返す | `changeAvatar` |
| `DELETE /api/account/avatar` | アイコン画像を外す（204） | `removeAvatar` |
| `GET /api/account/invites` | 自分が発行した招待と、あと何回発行できるか | `listInvites` |
| `POST /api/account/invites` | 招待を発行する（201。`token`・`days`・`url`）。トークンはこの応答でだけ返す | `issueInvite` |
| `DELETE /api/account/invites/{id}` | 未使用の招待を取り消す（204） | `revokeInvite` |
| `GET /api/account/connections` | 許可している外部のアプリ | `listConnectedApps` |
| `DELETE /api/account/connections/{clientId}` | 外部のアプリへの許可を取り消す（204） | `revokeConnectedApp` |

- 招待リンクは id の `/welcome?invite=<トークン>`（開くと名前とパスキーを決めるだけで登録できる）。応答の `url` にそのまま入れて返す（soko は id の URL の形を知らなくてよい）
- パスキーの追加・削除と退会は API にしない。どちらも id のページでパスキーの操作（本人確認）が要るので、soko からは id のアカウントの画面（トップのポップアップ。`https://net.nw-union.net/#account`）へのリンクにする

## 5. id → soko のイベント

id から soko に送るのは **退会（`user.deleted`）だけ**。プロフィールの変更とログアウトは、セッションの更新（4.3）で伝わる。

### 5.1 イベント

| イベント | いつ | soko がすること |
| :-- | :-- | :-- |
| `user.deleted` | 退会の後（積むのは `deleteUser.beforeDelete`、送るのは `afterDelete`） | 通知の購読・視聴記録を消し、`members` と `sessions` から消す（今の `cleanupDeletedUser` の soko の分）。その人の Cookie は、次の更新（最大 5 分後）で使えなくなる |

### 5.2 送り方

- 形式: Security Event Token（RFC 8417）を Push（RFC 8935、`Content-Type: application/secevent+jwt`）で送る。ヘッダーは `typ: secevent+jwt`・`alg: ES256`・`kid`。クレームは `iss`（`ID_ORIGIN`）・`aud`（client_id）・`sub`（ユーザー ID）・`jti`（重複を捨てるため）・`iat`、`events` は `{"<id>/events/user.deleted": {"subject": {"format": "opaque", "id": "<ユーザー ID>"}}}`
- 署名: イベント専用の ES256 の鍵（env `EVENT_SIGNING_KEY`。`bun scripts/generate-event-key.mjs` で作る）。公開鍵は `GET /api/events/jwks`。再送の cron には better-auth のコンテキストがなく jwt プラグインの鍵を使えないことと、ID トークンの鍵と用途を分けるため。soko は `typ` と `aud`・`iss` を確かめ、この JWKS で検証する
- 宛先: RP の登録情報（`oauthClient.metadata.events_uri`）の URL（soko なら `POST /api/id/events`）。`skip_consent` の（自社の）クライアントだけが受け取る。2xx で届いたとみなし、ほかは再送する
- 確実に届けるため、id は **outbox テーブル**にイベントを入れ（ユーザーの更新と同じ処理で）、送れたら消す。失敗したものは cron で指数的に再送する。soko 側は **何度届いても同じ結果になる**（冪等）ように作る
- Cloudflare Queues でも作れるが、まずは outbox + cron（D1 だけで完結し、soko の今の作りに近い）にする

## 6. 移行

> **決めたこと（2026-12-22）**: soko を id でのログインに切り替えるときは、soko の本番の D1 から id へ、メンバー（5 人）を**同じユーザー ID のまま**写し（`scripts/import-from-soko.mjs`。写し終えたので削除済み）、エンジニアが作った**引き継ぎリンク**（`/claim?token=…`。`scripts/create-claim.mjs`）を 1 人ずつ渡す。リンクを開いて「引き継ぐ」を押すと元のアカウントでログインし、id でパスキーを作り直す。soko に確かめてもらう移行コード（下の 6.1 の A・`SOKO_MIGRATION_URL`）は作らない。人数が少なく、soko を一度に切り替える（移行期間を設けない）ので、リンクを直接渡す方が単純。リンクは 1 回だけで、その人がパスキーを作った後は使えない。間に合わなかった人には作り直して渡す（ユーザー ID は変わらないので視聴記録も残る）。全員がパスキーを作り直したので、引き継ぎリンクの仕組み（画面・API・スクリプト・`account_claims` テーブル）は消した（2026-12-31）。
>
> 下は検討の記録として残す（移行コード・移行期間の部分は採らなかった）。

### 6.1 パスキーの問題

WebAuthn のパスキーは rpID（いまは `soko.nw-union.net`）に結び付いていて、`id.nw-union.net` のページからは使えない。取れる手は 3 つ。

| 案 | 内容 | 評価 |
| :-- | :-- | :-- |
| A. 作り直してもらう（**推奨**） | 移行期間中、soko（今のパスキーでログインできる）から id への「移行リンク」を出し、id で新しいパスキー（rpID = `id.nw-union.net`）を作ってもらう | メンバーは少人数なので 1 回の手間で済む。仕組みがきれいに残る |
| B. Related Origin Requests | id の rpID を `soko.nw-union.net` のままにし、`https://soko.nw-union.net/.well-known/webauthn` に id の origin を書く | 作り直しは要らないが、id が永遠に soko のドメインに依存する。対応していないブラウザがある |
| C. rpID を `nw-union.net` にする | 親ドメインで新しく作る | 結局作り直しが要る。どのサブドメインでも同じパスキーの署名を求められるようになり、守りが弱くなる |

A の移行リンク:
1. soko（切り替え前なので、まだ今の better-auth のまま）に「id に移る」ボタンを足す。ログインし直したばかりのセッションでだけ押せる
2. soko は 1 回だけ使える短命のコード（ハッシュだけ保存）を作り、`https://net.nw-union.net/migrate?code=…` へ送る
3. id はコードを soko に確かめ、`userId` を受け取る。その人の id のセッションを作り、パスキーの作成画面を出す（下の API）
4. 全員が終わったら（または期限が来たら）6.3 の切り替えをする。間に合わなかった人は、ほかのメンバーが招待し直す（ユーザー ID を引き継げないので視聴記録は消える。許容するかは要相談）

移行コードの確認の API（soko が作る。id の `adapter/soko/migration.ts`）:

| | 内容 |
| :-- | :-- |
| 呼び先 | env `SOKO_MIGRATION_URL`（例: `https://soko.nw-union.net/api/net/migration`）。無ければ id の移行は 404 |
| 認証 | `Authorization: Bearer <SOKO_MIGRATION_TOKEN>`（両方の env に同じ値） |
| 要求 | `POST`、`{"code": "<移行コード>"}`。コードは 16〜128 文字の `[A-Za-z0-9_-]` |
| 応答 | `200 {"userId": "…"}`: 使えた（soko はこの時点でコードを使用済みにする）。`400`・`404`・`410`: 使えない（形が違う・無い・期限切れか使用済み）。ほか: 失敗（id はやり直しを促す） |

id 側の流れ: `/migrate?code=…` の画面 → `POST /api/auth/migrate/redeem`（`sokoMigration` プラグイン。5 回 / 60 秒）→ soko に確認 → id の `user` にその ID があればセッションを作る（6.2 のデータの写しが先に要る）→ 画面でパスキーを作る。

### 6.2 データの移し方

- id の D1 へ: `user`（ID・`createdAt` もそのまま）・`account`（登録用の email/password の行）・`invites`。`passkey` は写さない（id では使えず、写すと「パスキーを作った人」と見なされて作り直しの案内が出なくなる）
- R2 のアイコン画像: id のバケットへコピー。`user.image` のパス（`/files/avatars/<key>`）は id でも同じパスで配信するので変えない。ID トークンの `picture` には `https://net.nw-union.net/files/avatars/<key>` の絶対 URL を入れる
- soko の D1 で: 切り替えのマイグレーションで `members` を作り、今の `user` から `INSERT INTO members SELECT id, createdAt, …` で写す（切り替え後にまだログインしていない人も、通知のバッジの本数と MCP で必要なため）。ユーザー ID は id と同じなので、ID の結び付けは要らない

### 6.3 段階

| 段階 | 内容 | soko の利用者への影響 |
| :-- | :-- | :-- |
| 0. 準備 | soko の `domain/shared`・`lib` を id にコピー。id の雛形（Void・Biome・CI・AGENTS.md）を作る | なし |
| 1. id を作る | Member コンテキスト・passkey・招待・プロフィール・退会・oauth-provider（OIDC）・outbox を実装。`id.nw-union.net` に出す（まだ誰も使わない） | なし |
| 2. 移行期間 | データを id に写し（6.2）、soko に移行リンクを出す（6.1）。期間中に増えた招待・プロフィールの変更は、切り替え直前にもう一度写す | 「パスキーを作り直してください」の案内 |
| 3. 切り替え | soko を自前の RP（4.1〜4.3）に切り替え、`members`・`sessions` を作り（6.2）、MCP の AS を id に向ける。soko の登録・ログイン・プロフィール編集の画面を id へのリンクに置き換える | 全員 1 回ログインし直し。MCP の接続をつなぎ直し |
| 4. 片付け | soko から `auth.ts`・better-auth と `@better-auth/*` の依存・`src/lib/client/auth-client.ts`・`domain/Member`（`getMemberStatus` 以外）と、`user`・`session`・`account`・`verification`・`passkey`・`invites`・`jwks`・`oauth*` のテーブル・アイコンの R2 と配信を消す | なし |

### 6.4 壊れるもの（許容する前提）

- soko のログイン中のセッション（全員ログインし直し）
- MCP のアクセストークン・リフレッシュトークン（発行者が変わるので、クライアントでつなぎ直し）
- 移行期間に間に合わなかった人のパスキー

## 7. 決めたこと・検討したこと

### 7.0 自社のサービスの登録

soko などの自社のサービスは、DCR ではなく、エンジニアが `scripts/register-client.mjs` で DB に直接登録する（2026-12-22 に、管理用の画面 `/admin/clients` と `ADMIN_TOKEN`・`ADMIN_USER_IDS` をやめて変えた。登録は soko をつなぐときの 1 回くらいなので、画面と API を持つより、本番の DB に書ける人だけができる方が簡単で守りも固い）。自社のサービスの一覧は DB が正で、ログインの戻り先の許可は DB の登録から作る（2026-12-22。それまでは env `SOKO_ORIGIN` から作っていた。サービスを足すのに id のデプロイも環境変数も要らないようにした）。soko の MCP のリソースだけは、MCP のスコープと同じく soko の API の決まりとしてコードに書く。クライアントの決まりはスクリプトにコードで書き、`client_secret` だけをスクリプトが作って 1 回表示する（DB にはハッシュだけ）。better-auth のクライアントの管理の API は `clientPrivileges: () => false` で誰にも許さない。クライアントは `referenceId = "nwu"` にして、人に結び付けない（`oauthClient.userId` は ON DELETE CASCADE で、その人の退会でクライアントが消えるため）。`skip_consent`（同意画面を出さない）・`enable_end_session`・`require_pkce`・`client_secret_basic`・scope `openid profile offline_access` で作り、`events_uri` を `metadata` に持つ。`redirect_uris` は `SOKO_ORIGIN` など自社の origin だけ（`server/oauth/redirect.ts`）。

id からログアウトすると（`session.delete.before`）、そのセッションで自社のサービスに出したリフレッシュトークンを消す（`offline_access` のトークンはセッションが消えても残るため）。サービス側は次の更新（4.3）でログアウトになる。パスキーを作っていない人は authorize から `/welcome` に回し、作ってから authorize に戻す。

### 7.1 なぜ OIDC で、Cookie の共有ではないか

`.nw-union.net` の Cookie で id のセッションを soko も読む方式は、実装は小さいが、

- soko が id の DB（セッション）を読むか、毎リクエスト id に問い合わせることになる（D1 は Worker ごとに別）
- どのサブドメインの不具合でもセッションが漏れる
- 将来の別サービス（別ドメインかもしれない）に広げられない

ので取らない。OIDC なら soko は自分のセッションを持ち、id とはログイン・セッションの更新・イベントでしか話さない。

### 7.2 Worker 同士の通信

- ブラウザを経由しないもの: soko → id のトークンエンドポイント（ログイン・更新）・JWKS、id → soko のイベント、移行コードの確認
- Cloudflare では同じゾーンの Worker へ `fetch` すると届かない場合がある（ルートの設定による）。**サービスバインディングを使う**（`void.config.ts` の `cloudflare` に書ける）。soko の RP は自前なので、`oauth4webapi` の `customFetch` にバインディングの `fetch` を渡せる。ただし ID トークンの `iss`・メタデータの URL は公開の URL のままにする（要検証）

### 7.3 MCP のスコープをどこに置くか

`videos:read` などは soko の都合なのに、トークンを出すのは id になる。id に「リソース」（`https://soko.nw-union.net/api/mcp`）と、そのリソースで使えるスコープ・同意画面の説明文を登録する（oauth-provider の `oauthResource` テーブル / 設定）。soko がスコープを足すときは id の設定も変える。頻度は低いので、まずは id の設定ファイルに書く。

スコープの名前は、サービスごとに `<サービス名>:read`・`<サービス名>:write`・`<サービス名>:admin` の 3 つにそろえる（2026-12-22 に決めた）。

| スコープ | できること | soko の今のスコープ |
| :-- | :-- | :-- |
| `soko:read` | 読む（動画・プレイリスト・概要欄・自分の未視聴の本数） | `videos:read` |
| `soko:write` | 自分のことを書く（視聴記録） | `watches:write` |
| `soko:admin` | 全員に影響することをする（同期するプレイリストを足す・新着の取り込みを今すぐ実行する） | `playlists:write`・`sync:run` |

- `admin` は管理者だけの操作という意味ではなく、メンバーなら誰でもできる「全員に影響する操作」。同意画面ではそう説明する
- 操作ごとの細かい許可（プレイリストの追加はよいが、同期はさせない）はできなくなるが、どちらも全員に影響する操作なので分けない
- soko の今の MCP（soko が自分でトークンを出している）は名前を変えない。id につなぎ替えるとき（どのみち全員がつなぎ直す）に、soko の `server/mcp/scope.ts`・`server/mcp/tools.ts` もこの名前にする

### 7.4 アイコン画像

id が配信し、soko は URL を表示するだけ。soko の CSP（`middleware/00.security-headers.ts`）の `img-src` に `https://net.nw-union.net` を足す。配信は今と同じくキーがランダムで不変なので、長くキャッシュしてよい。

### 7.5 画面の分け方

最初は「id の画面は id のページでしかできないものだけ」にしたが、2026-12-22 に、id のトップの ACCOUNT のポップアップでアカウントのことはすべてできるように変えた（soko を開かなくても、招待とプロフィールの変更ができるように）。soko の画面からも、同じ API で扱える。

| 画面 | 置き場所 | 理由 |
| :-- | :-- | :-- |
| ログイン・招待リンクでの登録と最初のパスキー作成（`/welcome?invite=…`） | id | パスキーは rpID（`id.nw-union.net`）のページでしか作れず、使えない |
| パスキーの追加・削除・退会（ACCOUNT のポップアップ。`/#account`） | id | 同じくパスキーの操作（本人確認）が要る |
| 外部のアプリの同意（`/oauth/consent`） | id | OAuth では、認可サーバーのページで本人が許可する決まり |
| プロフィールの編集（名前・色・アイコン）・招待リンクの発行 | id（ACCOUNT のポップアップ）と soko | id の API（4.6）で足りる。soko では `ProfileSheet.svelte` にまとめる |
| 接続中のアプリ | soko | id の API（4.6）で足りる |

検討したこと: id を API だけにし、パスキーの操作も soko のページで行う形。パスキーを親ドメイン（`nw-union.net`）に結び付けることになり（6.1 の C と同じ理由で守りが弱くなる）、OIDC のリダイレクトも使えず、外部のアプリの同意画面も置けないので取らない。

将来 soko 以外のサービスが増えたら、プロフィールなどの画面はそのサービスにも作るか、soko へのリンクにする。id の API は同じものを使える。

### 7.6 なぜ soko から better-auth をなくすか

最初の案では、soko も better-auth を RP（`genericOAuth`）として使い続け、soko に `user`・`session`・`account` を「影のユーザー」として残していた。切り出した後の soko で better-auth がしていることは「ログインしている人は誰か」を返すことだけなので、なくすことにした。

- soko の `user`・`session`・`account`・`verification` がなくなり、自前の最小限の `members`・`sessions` だけになる。影のユーザーの移行（`account` の行を足す・`mapProfileToUser` で ID を合わせる）も要らない
- id から受けるイベントが `user.deleted` だけになる（プロフィールの変更とログアウトはセッションの更新で伝わる）
- ブラウザのセッションも MCP も「id が署名した JWT を検証する」同じ仕組みになる
- Void の内部（`server/http/void-auth.ts` の `__voidAuth`）と better-auth の版の更新に、soko が振り回されなくなる

代わりに、セッションと RP の処理（300 行ほど）と CSRF の対策を soko が自分で持つ。RP の検証は `oauth4webapi` に任せ、自分で書くのはセッションの出し入れと更新の排他だけにする。

## 8. id のリポジトリの形

soko と同じ Functional DDD の構成にする（soko の AGENTS.md の決まりをそのまま使う）。

```
id/
  auth.ts              better-auth: passkey・oauth-provider（OIDC + MCP の AS）・jwt・招待の hooks
  db/schema.ts         invites・outbox（user・passkey・oauth* は better-auth が作る）
  domain/
    Member/            soko の domain/Member を移したもの（invite・profile・avatar・account・connection）
    Event/             outbox（イベントを積む・送る・再送する）
    shared/            soko からコピー
  adapter/
    drizzle/           invite・profile・connection・outbox
    r2/                avatar
    event/             SET を作って署名し、RP に POST する
  server/
    container.ts
    process/           退会・プロフィール変更 → イベントを積むポリシー
  pages/               login（パスキーでログイン）・welcome（招待リンクでの登録とパスキー作成）・index（トップ。ログイン前はログイン、ログイン中はアカウント（プロフィール・招待・パスキー・接続中のアプリ・退会））・oauth/consent
  routes/              /api/account/*（4.6）・/api/events/jwks・/files/avatars/[key]・/.well-known/*
  crons/               outbox の再送
```

切り出した後の soko（増えるもの・変わるものだけ）:

```
soko/
  (auth.ts はなくなる)
  db/schema.ts         members・sessions を足す
  server/
    auth/              RP（oauth4webapi）: ログイン・コールバック・更新・ログアウト
    http/session.ts    Cookie の暗号化・getMember / requireMember（void/auth の代わり）
    id/account.ts      id のアカウントの API を呼ぶ（4.6）
  adapter/drizzle/
    session.ts         sessions の読み書き・更新中の印
  middleware/
    01.auth.ts         Cookie の復号・期限が来たら更新・未ログインなら /auth/login
    02.csrf.ts         Origin の確認
  routes/
    auth/              login・callback・refresh・logout
    api/id/events.ts user.deleted を受ける
    api/profile・api/avatar・api/invites・api/connections  画面から呼ばれ、id のアカウントの API へ取り次ぐ
  src/lib/components/
    ProfileSheet.svelte  プロフィールの編集・招待リンク・接続中のアプリ・通知の設定・id へのリンク
```

## 9. 未決事項

1. ~~**パスキーの移行方式**~~ → 作り直し。メンバーを同じユーザー ID で写し、引き継ぎリンクで入ってもらう（2026-12-22。6 章の冒頭）
2. **ドメイン**: ~~`id.nw-union.net` で良いか~~ → `id.nw-union.net` にした（2026-12-22）。ID 基盤だと一目で分かり、パスキーの確認画面にもこの名前が出る。rpID は `id.nw-union.net` で、ほかのサブドメインからは使えない（6.1 の C の問題は起きない）。Cloudflare の Worker は `id`（D1 は `id-db`、R2 は `id-storage`）。この文書の `id.nw-union.net` は `id.nw-union.net` と読み替える
3. **プロフィールの持ち主**: 名前・色・アイコンを id に置く前提にしたが、「色」は soko だけのものとして soko に残す手もある
4. **Webhook とキューのどちらで送るか**: まずは outbox + cron を推奨（送るのは `user.deleted` だけなので、頻度はごく低い）
5. **共通コード**: しばらくコピーで良いか（`domain/shared/error.ts`・`vo.ts`・`lib/`）
6. ~~**リフレッシュの競合**~~: ページを開いたときだけ更新する、に決めた（4.3）
7. ~~**リフレッシュトークンをどこに置くか**~~: D1 の `sessions` に置き、Cookie にはセッション ID と表示用の値だけを入れる、に決めた（4.2）。RFC 10017 の BFF の形
8. ~~**id の画面をどこまで持つか**~~: ACCOUNT のポップアップでアカウントのことはすべてできるようにし、soko の画面からも id の API で扱える、に決めた（4.6・7.5）
