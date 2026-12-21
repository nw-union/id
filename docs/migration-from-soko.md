# 移行手順: soko のメンバー管理と認証を net に移す

設計は [design/split-from-soko.md](./design/split-from-soko.md) にあります（なぜこうするか）。この文書は、その 6 章を実際の作業の順に並べたものです（何をどの順でするか）。

- ドメインは `net.nw-union.net`・`soko.nw-union.net` を前提にしています。違うドメインを使うなら読み替えてください
- `【net】` は net のリポジトリでの作業、`【soko】` は soko のリポジトリでの作業、`【CF】` は Cloudflare のダッシュボードでの作業、`【案内】` はメンバーへのお知らせです
- コマンドは、それぞれのリポジトリのルートで Node 24 以上を使って実行します（`void` の CLI が必要とします）

## 全体の流れ

```mermaid
flowchart LR
    A["1. net を本番に出す<br/>（まだ誰も使わない）"] --> B["2. データを写す（1 回目）"]
    B --> C["3. 移行期間<br/>soko の移行リンクで<br/>パスキーを作り直す"]
    C --> D["4. データを写す（2 回目）<br/>soko を登録"]
    D --> E["5. 切り替え<br/>soko を net の RP にする"]
    E --> F["6. 片付け<br/>soko から認証を消す"]
```

| 段階 | メンバーへの影響 | 戻せるか |
| :-- | :-- | :-- |
| 1. net を本番に出す | なし | net を消せば戻る |
| 2. データを写す（1 回目） | なし | net の D1 を消せば戻る |
| 3. 移行期間 | 「net に移る」を 1 回押して、パスキーを作る | soko の移行リンクを消せば戻る |
| 4. データを写す（2 回目） | なし | 同上 |
| 5. 切り替え | 全員ログインし直し。MCP の接続をつなぎ直し | soko を前の版に戻せば戻る（soko の `user`・`session` はまだ残っているため） |
| 6. 片付け | なし | **戻せない**（soko の認証のテーブルを消す） |

---

## 1. net を本番に出す

net を `net.nw-union.net` に出します。この時点ではどこからもリンクしないので、誰も使いません。

### 1.1 鍵とトークンを作る【net】

```sh
# イベント（退会のお知らせ）の署名鍵。出力の 1 行目（JSON）を EVENT_SIGNING_KEY に入れる
bun scripts/generate-event-key.mjs

# better-auth の秘密鍵・管理用のトークン・移行の確認に使うトークン
openssl rand -base64 32   # → BETTER_AUTH_SECRET
openssl rand -base64 32   # → ADMIN_TOKEN
openssl rand -base64 32   # → SOKO_MIGRATION_TOKEN（soko にも同じ値を入れる）
```

作った値は、パスワードマネージャーなどに控えておきます（`ADMIN_TOKEN` は 4 章でも使います）。

### 1.2 デプロイする【net】

```sh
bunx void deploy
```

初めてのデプロイで、net 用の D1 と R2 が新しく作られ、`void.lock.json` ができます。**soko の `void.lock.json` を net にコピーしないでください**（soko の本番の D1 を指してしまいます）。できた `void.lock.json` はコミットします。

R2 のバケット名（`void.lock.json` の `r2_buckets[].bucket_name`）を控えておきます（2 章で使います）。

### 1.3 環境変数を入れる【net】

```sh
bunx void secret put BETTER_AUTH_SECRET
bunx void secret put ADMIN_TOKEN
bunx void secret put EVENT_SIGNING_KEY
bunx void secret put NET_ORIGIN=https://net.nw-union.net
bunx void secret put SOKO_ORIGIN=https://soko.nw-union.net
```

`ADMIN_USER_IDS`（サービスを登録できるユーザーの ID。カンマ区切り）は、管理者が net にユーザーとしているようになってから（4.2 の前）入れます。

```sh
bunx void secret put ADMIN_USER_IDS
```

`SOKO_MIGRATION_URL`・`SOKO_MIGRATION_TOKEN` は、soko の移行の API ができてから（3.2）入れます。入れるまでは、net の移行（`/migrate`）は 404 になります。

### 1.4 ドメインを付ける【CF】

Worker `net` に、カスタムドメイン `net.nw-union.net` を付けます。

### 1.5 確かめる

```sh
curl https://net.nw-union.net/.well-known/openid-configuration   # issuer が https://net.nw-union.net/api/auth
curl https://net.nw-union.net/api/events/jwks                     # keys が 1 つ
```

---

## 2. データを写す（1 回目）【net】

soko の本番 D1 から、`user`（ID と登録日時はそのまま）・登録用の `account`・`invites` を net の D1 に写します。soko は読むだけで変えません。

```sh
bunx wrangler login                                  # soko の D1 を読むため（初回だけ）

bun scripts/import-from-soko.mjs                     # SQL のファイルを作るだけ。件数と中身を確かめる
bun scripts/import-from-soko.mjs --apply --remote    # net の本番 D1 に流す

# アイコン画像（R2）。<net のバケット> は 1.2 で控えた名前
bun scripts/import-from-soko.mjs --copy-avatars --net-bucket <net のバケット>
```

- `user.image`（`/files/avatars/<key>`）は net でも同じパスで配信するので、そのままで表示されます
- **パスキーは写しません**。soko のパスキー（rpID = `soko.nw-union.net`）は net では使えないからです。写すと「パスキーを作った人」と見なされ、作り直しの案内が出なくなります
- スクリプトは何度実行しても同じ結果になります（ID が同じ行は上書き）

確かめる:

```sh
bunx void db execute --remote "SELECT COUNT(*) FROM user"
bunx void db execute --remote "SELECT COUNT(*) FROM invites"
```

---

## 3. 移行期間

メンバーに、soko から net へ移ってもらいます。ここで各自が net のパスキーを作ります。

### 3.1 soko に移行の仕組みを足す【soko】

soko は、この時点ではまだ今の better-auth のままです。足すものは次の 2 つです。

**(1) 「net に移る」ボタン**（プロフィールの画面など）

1. ログインし直したばかりのセッション（今のパスキーの削除と同じ条件）でだけ押せるようにします
2. 押したら、1 回だけ使える移行コードを作ります
   - 32 バイト以上の乱数を base64url にしたもの（net は 16〜128 文字の `[A-Za-z0-9_-]` だけを受け付けます）
   - 保存するのはハッシュだけ。期限は 10 分ほど
   - 保存する値: コードのハッシュ・ユーザー ID・期限・使用済みの日時
3. `https://net.nw-union.net/migrate?code=<コード>` へリダイレクトします

**(2) 移行コードを確かめる API**（net のサーバーから呼ばれます）

| | 内容 |
| :-- | :-- |
| パス | 例: `POST /api/net/migration`（net の `SOKO_MIGRATION_URL` に入れる） |
| 認証 | `Authorization: Bearer <SOKO_MIGRATION_TOKEN>`。違えば 401 |
| 要求 | `{"code": "<移行コード>"}` |
| 応答 | `200 {"userId": "<ユーザー ID>"}`: 使えた。**この時点でコードを使用済みにする**（同時に 2 回来ても成功は 1 回だけになるよう、`UPDATE … WHERE used_at IS NULL` の 1 文で） |
| | `400`: 形が違う・`404`: 無い・`410`: 期限切れか使用済み |

soko に `SOKO_MIGRATION_TOKEN`（1.1 で作った値）を secret として入れ、デプロイします。

### 3.2 net を soko の API につなぐ【net】

```sh
bunx void secret put SOKO_MIGRATION_URL=https://soko.nw-union.net/api/net/migration
bunx void secret put SOKO_MIGRATION_TOKEN
```

確かめる: 自分で soko の「net に移る」を押し、net の `/migrate` でパスキーを作り、`https://net.nw-union.net/` で自分のアカウント（名前・色・アイコン）が見えること。

### 3.3 案内する【案内】

- soko のプロフィールから「net に移る」を押し、表示に従ってパスキーを作ってください
- 期限（例: 2 週間後）を伝えます

### 3.4 移行期間中の決まりごと

- **招待は soko で発行します**（net で発行しないでください）。4 章でもう一度写すとき、招待は ID で上書きするので、net で発行した招待と ID がぶつかることがあります
- プロフィールの変更・新しい登録は soko で行われます。4 章でもう一度写すので、そのままで構いません
- 進み具合は net で確かめます:

```sh
# まだパスキーを作っていない人
bunx void db execute --remote "SELECT id, name FROM user WHERE id NOT IN (SELECT userId FROM passkey)"
```

---

## 4. データを写す（2 回目）・soko を登録する

切り替えの直前に行います。

### 4.1 データを写す【net】

2 章と同じコマンドをもう一度実行します（移行期間中の新しい登録・プロフィールの変更・招待の使用を写すため）。

```sh
bun scripts/import-from-soko.mjs --apply --remote
bun scripts/import-from-soko.mjs --copy-avatars --net-bucket <net のバケット>
```

移行期間中に soko で退会した人は、net に残ったままになります。いれば、net で消します。

```sh
bunx void db execute --remote "DELETE FROM user WHERE id = '<ユーザー ID>'"
```

### 4.2 soko をクライアントとして登録する【net】

1. `ADMIN_USER_IDS` に入れたアカウントで、`https://net.nw-union.net/` にパスキーでログインし直します（登録は、ログインしてから 10 分以内にだけできます）
2. `https://net.nw-union.net/admin/clients` を開き、次を入れて「登録する」

   | 項目 | 値 |
   | :-- | :-- |
   | ADMIN_TOKEN | 1.1 で作った値 |
   | 名前 | `soko` |
   | リダイレクト先 | `https://soko.nw-union.net/auth/callback` |
   | ログアウト後の戻り先 | `https://soko.nw-union.net/` |
   | イベントの送り先 | `https://soko.nw-union.net/api/net/events` |

3. 表示された `client_id`・`client_secret` を控えます（**`client_secret` はこのときにしか見られません**）。5 章で soko の secret に入れます

---

## 5. 切り替え【soko】

soko を、net でログインする自前の RP に切り替えます（設計書の 4.1〜4.3・5 章）。1 回のデプロイで出します。

### 5.1 soko に入れるもの

- **テーブル**: `members(user_id, joined_at, updated_at)`・`sessions`（設計書 4.2。リフレッシュトークンとアクセストークンを暗号化して持つ）
  - マイグレーションの中で、今の `user` から `members` を作ります: `INSERT INTO members (user_id, joined_at, updated_at) SELECT id, createdAt, updatedAt FROM user`（切り替え後にまだログインしていない人の分も、通知や MCP で要るため）
- **ログイン**: `/auth/login`・`/auth/callback`・`/auth/logout`（`oauth4webapi`。PKCE・state・nonce）。scope は `openid profile offline_access account`、`resource=https://net.nw-union.net/api/account`（アカウントの API 用のアクセストークンも受け取る。設計書 4.6）
- **Cookie のセッション**: `__Host-soko_session`。ページを開いたときだけ、期限が来ていればリフレッシュトークンで更新（設計書 4.3）
- **middleware**: 未ログインなら `/auth/login`。「パスキー未作成なら `/welcome`」は消す（net が受け持つ）
- **イベントの受け口** `POST /api/net/events`:
  - `Content-Type: application/secevent+jwt` の本文を、`https://net.nw-union.net/api/events/jwks` の公開鍵（ES256）で検証する
  - `typ = secevent+jwt`・`iss = https://net.nw-union.net`・`aud = <soko の client_id>` を確かめる
  - `events["https://net.nw-union.net/events/user.deleted"]` なら、`sub` のユーザーの視聴記録・通知の購読・`members`・`sessions` を消す
  - 同じ `jti` が何度来ても同じ結果になるように作り、`202` を返す（2xx 以外は net が再送します）
- **MCP**: アクセストークンを net の JWKS（`https://net.nw-union.net/api/auth/jwks`）で検証する。`iss = https://net.nw-union.net/api/auth`、`aud = https://soko.nw-union.net/api/mcp`。`/.well-known/oauth-protected-resource` の `authorization_servers` を net に向ける
- **画面**: soko の登録・ログイン・パスキーの画面は消し、net へのリンクにする。プロフィールの編集（名前・色・アイコン）・招待コードの発行・接続中のアプリは soko の画面に残し、裏で net のアカウントの API（`/api/account/*`。設計書 4.6）を呼ぶ形に作り替える。パスキーの管理と退会は net のアカウントの画面（`https://net.nw-union.net/`）へのリンクにする

### 5.2 soko の環境変数

| 名前 | 値 |
| :-- | :-- |
| `EN_ISSUER` など | `https://net.nw-union.net/api/auth`（Discovery は `https://net.nw-union.net/.well-known/openid-configuration`） |
| `EN_CLIENT_ID` | 4.2 の `client_id` |
| `EN_CLIENT_SECRET` | 4.2 の `client_secret` |
| Cookie の暗号鍵 | 新しく作る（`openssl rand -base64 32`） |

（名前は soko の実装に合わせてください）

### 5.3 デプロイして確かめる

1. soko を開く → net のログイン → soko に戻り、名前・色・アイコンが出る
2. soko からログアウト → net のログアウトを経て soko に戻る。もう一度開くとログイン画面
3. net でログアウト → soko を開き直すと（次の更新で）ログアウトになる
4. Claude などから MCP をつなぎ直せる（net の同意画面が出る）

### 5.4 案内する【案内】

- 全員 1 回ログインし直しになること
- Claude・ChatGPT などで soko の MCP を使っている人は、接続をつなぎ直すこと
- 移行期間に間に合わなかった人へ: 移行リンクはもう使えないので、ほかのメンバーから net で招待し直してもらう（ユーザー ID が変わるので、soko の視聴記録は引き継げません）

### 5.5 戻すとき

soko を切り替え前の版に戻してデプロイします。soko の `user`・`session`・`passkey` はまだ残っているので、今までどおり使えます（`members`・`sessions` は残っても害はありません）。

---

## 6. 片付け

切り替えから 1〜2 週間ほど様子を見て、問題がなければ行います。**ここからは戻せません。**

### 6.1 soko から消す【soko】

- コード: `auth.ts`・better-auth と `@better-auth/*` の依存・`src/lib/client/auth-client.ts`・`domain/Member`（`members` を読む部分以外）・移行の API と「net に移る」ボタン・アイコンの配信
- テーブル（マイグレーションで `DROP TABLE`）: `user`・`session`・`account`・`verification`・`passkey`・`invites`・`jwks`・`oauth*`・移行コードのテーブル
- R2 のアイコン画像（`avatars/`）
- secret: `BETTER_AUTH_SECRET`・`SOKO_MIGRATION_TOKEN`

消す前に、soko の D1 をエクスポートしてとっておきます。

```sh
bunx wrangler d1 export soko-db --remote --output soko-before-cleanup.sql
```

### 6.2 net から消す【net】

```sh
bunx void secret delete SOKO_MIGRATION_URL
bunx void secret delete SOKO_MIGRATION_TOKEN
```

この 2 つが無くなると、`/migrate` は 404 になります。移行のコード（`/migrate` の画面・`sokoMigration` プラグイン・`adapter/soko/`・`scripts/import-from-soko.mjs`）は、別の PR で消して構いません。

---

## チェックリスト

- [ ] 1. net: 鍵とトークンを作った・デプロイした・secret を入れた・ドメインを付けた・Discovery と JWKS が見える
- [ ] 2. net: 1 回目のデータの写し（D1・アイコン）
- [ ] 3. soko: 「net に移る」と移行の API を出した / net: `SOKO_MIGRATION_*` を入れた / 自分で移行を試した / 案内した
- [ ] 4. net: 2 回目のデータの写し・soko を登録して `client_id`・`client_secret` を控えた
- [ ] 5. soko: RP に切り替えた・確かめた・案内した
- [ ] 6. soko の D1 をエクスポートした・soko と net から移行用のものを消した
