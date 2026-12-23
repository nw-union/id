<!--injected-by-void-v1.1.11-->
## Void

- This project uses [Void](https://void.cloud), a full-stack Vite framework for Cloudflare Workers with file-based API routing, server-rendered pages, and typed backend services.
- Use Void's CLI and typed APIs. Before working with Void, read the relevant Markdown docs in `node_modules/void/docs/`; start with `guide/quickstart.md` for setup and `reference/cli.md` for commands.

<!--/injected-by-void-->

## アーキテクチャ（Functional DDD）

ビジネスロジックは `domain/` に閉じ込める。依存の向きは `pages/ routes/ middleware/ crons/ auth.ts → server/ → domain/ ← adapter/`。コンテキストの入口の I/F は `api.ts`、出口の I/F（副作用）は `port.ts`。Scott Wlaschin の『Domain Modeling Made Functional』にならい、コンテキストの中は技術の種類ではなくワークフロー（近い操作のまとまり）で分ける。

| ディレクトリ | 役割 |
| :-- | :-- |
| `domain/<Context>/` | コンテキスト（イベストの集約）ごとのドメイン。コンテキストは Member・Event の 2 つで、どれも同じ形にする（下の「コンテキストの中身」）。コンテキスト同士は互いを知らず、つなぐのは `server/process/`（ポリシー）と `server/container.ts` |
| `domain/shared/` | コンテキストをまたいで使うドメインの概念。`error.ts`（`AppError`。判別共用体で、エラーは例外ではなく `Result` で返す）・`vo.ts`・`port.ts`（`ClockPort`・`RandomPort`） |
| `adapter/` | Port の実装（`drizzle/`・`r2/`・`event/`（イベントの署名と送信）・`system.ts`）。SQL はここにだけ書く |
| `server/` | Web 層とドメインをつなぐもの。直下に `container.ts`（Composition Root）。`process/`（コンテキストをつなぐ流れ: `policy.ts`（ポリシー））・`http/`（HTTP の都合: `error.ts`（AppError → HTTP）・`auth-error.ts`（AppError → better-auth の APIError）・`invite-cookie.ts`・`avatar-file.ts`）・`oauth/`（スコープ・リダイレクト先の許可リスト）・`log/`（ロガー） |
| `lib/` | どの層からも（ブラウザからも）使う、アプリに依存しない汎用の関数。いまは空（nw-utils にあるものはそちらを使う）。フレームワークやアプリの層を import しない（Biome で禁止している） |
| `src/lib/` | ブラウザと UI のコードだけ。`components/`（Svelte のコンポーネント）・`client/`（ブラウザで動く処理: `auth-client.ts`・`oauth-query.ts` など）・`styles/app.css`（全画面の見た目。色・ガラスの板・ボタン・入力欄） |

### コンテキストの中身

```
domain/<Context>/
  api.ts         入口の I/F。…Usecase と、操作ごとの Cmd / Evt / Query / View、DTO
  type.ts        ドメインの型
  vo.ts          Value Object（lib/vo のパーサーで検証して作る値）
  port.ts        副作用の I/F（adapter/ が実装する）
  converter.ts   Converter: ドメインの型 → DTO の変換（convTo…Dto など）。必要なコンテキストだけ
  workflow/      ワークフロー。近い操作をまとめて 1 ファイル（例: Member の invite.ts・account.ts・profile.ts）
  usecase.ts     new…Usecase。workflow/ に依存を渡して …Usecase を作るだけ
```

依存の向き（矢印は import する向き）:

```
usecase → workflow/* → api・converter・type・vo・port → shared → lib
                       converter → api・type
                       port → type・vo
                       type → vo
```

- `workflow/<名前>.ts` は、上から順に「依存（`Pick<…Port, "…">` で、そのワークフローが使うメソッドだけ）→ Step（純粋な関数。バリデーションや計算）→ 実装（`new…Workflow`。Step と Port を `stepAsync(...)` でつなぐ）」と並べる。1 つのワークフローを 1 ファイルで上から読めるようにする
- 入力の検証（Cmd / Query → ドメインの型）は、そのワークフローの最初の Step にする（DTO → ドメインの型の変換は converter.ts に置かない）。複数のワークフローで使う検証は `vo.ts` に置く
- コマンド（状態を変えるもの）と Query（読むだけ）は分けずに、同じワークフローのファイルに置く
- Step や定数をほかのワークフローから使うときは、そのワークフローのファイルから import する（例: `workflow/account.ts` が `workflow/avatar.ts` の `removeOldAvatar` を使う）

### ユースケース（…Usecase）

- コンテキストごとに 1 つの `…Usecase`（`MemberUsecase`・`EventUsecase`）を `api.ts` に定義する。`server/container.ts` は `memberUsecase`・`eventUsecase` を返す
- Web 層は `domain/<Context>/api.ts` の型と、`server/container.ts` が返す `…Usecase` だけを使う
- `api.ts` の書き方（`domain/Member/api.ts` が見本）:
  - 操作ごとに関数の型を 1 つ書き（例: `type IssueInvite = (cmd: IssueInviteCmd) => ResultAsync<IssueInviteEvt, AppError>`）、そのすぐ後に、その操作の Cmd / Evt / Query / View を置く。関数の型には、何をするかと失敗の条件をコメントで書く
  - `// Commands` と `// Queries` の区切りで分け、最後に `…Usecase` の interface（`// Commands`・`// Queries` の順に、操作の名前と関数の型を並べる）と、複数の操作で使う DTO を置く
- 各ワークフローは `Pick<…Usecase, "…">` を返し、`usecase.ts` がまとめる（`…Usecase` をすべて実装していることを型で確かめる）
- better-auth の手前のチェック（`validateSignUp`・`checkPasskeyDeletion`）と、登録の入口のチェック（`checkInvite`）は、書き込み（登録・更新・削除）の前提を確かめるコマンドの一部なのでコマンドに置く
- 名前: コマンドの入力は `…Cmd`、結果は `…Evt`（起きたこと）か `void`。DTO を返すときも `…Evt` で包む。Query の入力は `…Query`、戻り値は `…View`（画面 1 つ分などのまとまり）か `…Dto`（その中の 1 件）
- 別のコンテキストの操作をつなぐときは（例: 退会したら Event に積んでから Member の後始末をする）、`server/process/policy.ts` に書く

### 守ること

- `domain/` は `void/*`・`hono`・`better-auth`・`svelte`・`@schema` や外側の層を import しない（Biome で禁止している）
- Port（`port.ts`）は `type.ts` のドメインの型を返す。`api.ts` の DTO を返さない（DTO への変換は `converter.ts` の `convTo…Dto` で行う）
- Web 層（`pages/`・`routes/`・`middleware/`・`crons/`・`auth.ts`）は DB を直接触らない。必要なら `…Usecase` にコマンドか Query を足して `server/container.ts` から呼ぶ（Biome で禁止している）
- `auth.ts` は Void の CLI（`void db generate` など）から Node で直接読み込まれる。そこから辿られる `domain/`・`adapter/`・`server/`・`lib/` では:
  - 相対 import に必ず `.ts` を付ける（拡張子なしは解決できない。Biome で強制している）
  - `@schema` などの Vite のエイリアスを使わない。`db/schema.ts` は相対パスで読む（Biome で禁止している）
  - 型だけの import は `import type` にし、enum など型を消すだけで動かない構文を使わない（`verbatimModuleSyntax`・`erasableSyntaxOnly`）
- 入力の検証（VO のスキーマ）は `@nw-union/nw-utils/lib/vo` のパーサー（`v.chain(v.string, ...)`）で書き、lib/vo の `newVo("型名", schema)` で VO を作る関数にする（失敗は lib/err の `ValidationError`。フィールド名を変えるときは `rslt.mapErr(withName("name"))`。任意項目は `v.emptyAsNull`）。VO の型は `InferVo<typeof newXxx>` で取り出す。決まった形にないものは `v.check(関数)` で判定する。lib/vo にないもの（`trim`・`toNumber`）と、内部で作った値を VO にする `mustVo` は `domain/shared/vo.ts` にある（`lib/valibot` の `newType` はルートのエラーを返すので使わない）。文字数の上限は、ユーザーが入力するものはコードポイントで数える（`v.maxLength` は UTF-16 の長さで数える）
- ブラウザからも使う関数は、アプリに依存しないものなら `lib/` に置く（http(s) の URL かの判定 `isHttpUrl` と base64url の変換は `@nw-union/nw-utils/lib/url` を使う）。アプリの決まりごと（名前の上限など）でブラウザからも使うものは、いまは `domain/Member/rule.ts` に置いている（lib/vo・VO・`shared/error.ts` を import しない。Biome で禁止している）。VO を import すると、スキーマや Result（`@nw-union/nw-utils/lib/rslt`）などがクライアントのバンドルに入る
- 確認と書き込みを 1 文で行う必要がある操作（招待の発行と消費、など）は、Port の 1 メソッドにして、その契約をコメントに書く
- drizzle の `db.batch` は `db.run(sql)` を受け付けない。複数の文は 1 つずつ実行する
- Void は使うバインディング（D1・R2 など）を `routes/`・`pages/`・`src/` などの import から決める。`server/`・`adapter/` だけで使うものは見つからないので、`void.config.ts` の `inference.bindings` に書く（R2 は `storage: true` にしている）
- アカウントの API（`/api/account/*`）を id 自身の画面から Cookie のセッションで呼ばせるときは、`withAccountUser` に `{ allowSession: true }` を渡す（同じオリジンからの要求だけを受け付ける）。パスキーの操作が要るものは API にしない
- 日時は `ClockPort`、乱数は `RandomPort` から受け取る（ドメインで `new Date()`・`Math.random()` を直接使わない）
- ログは `server/log/log.ts` の `log()`（`@nw-union/nw-utils` の `Logger`）から出す。`console.*` を直接使わない。出力先と最小レベルは環境変数 `LOG_ADAPTER`（json / console）と `LOG_LEVEL`。DB・ストレージ・外部サービスのエラーは `logAppError`（`server/log/logger.ts`）で残し、画面には出さない
- Result は `@nw-union/nw-utils/lib/rslt` を使う（neverthrow は使わない）。`ResultAsync` は `Promise<Result>` なので、つなぐときは `stepAsync`（値を変えない処理は `throughAsync`）、まとめるときは `sequence`・`sequenceAsync`・`collect`、Web 層で取り出すときは `server/http/error.ts` の `respond`・`valueOrThrow` を使う
- パターンマッチは `@nw-union/nw-utils/lib/match` の `match` を使う（ts-pattern は使わない）。Result の成功・失敗で分けるときも `isErr` の if ではなく `match(r).ok(...).err(...).exhaustive()` で書く
- エラーは `@nw-union/nw-utils/lib/err` を使う（標準の Error を継承し、種類を文字列リテラルの `type` で持つ）。`domain/shared/error.ts` が `ValidationError`・`NotFoundError` を lib/err から再 export し、ほかの種類（`ForbiddenError` など）は `BaseError` を継承して足す。`AppError` は判別共用体なので `match` の `.exhaustive()` で分ける。新しい種類の `type` はフィールドではなく文字列リテラルを返すゲッターにする（スタックトレースの先頭に出すため）
  - `ValidationError` の `details` は `フィールド名: 文言` の形（lib/vo と同じ）。画面に出すのは `firstDetail(e)`（最初の文言）なので、ユーザーに見せる文言は `newValidationErrorWithMessage(name, message)` で作る
  - テストでエラーを比べるときは `toEqual({ type: ... })` ではなく `toMatchObject`（`type` はゲッターなので、自分のプロパティとしては持たない）
  - ルートの `@nw-union/nw-utils` のエラークラス（`SystemError` など）は使わない。例外はロガー（`server/log/logger.ts` の `logAppError`）で、nw-utils のロガーがまだルートのエラーしか受け取らないため `SystemError` に包む

### テスト

- ワークフロー（`workflow/<名前>.ts`）・`converter.ts`・`vo.ts` には、実装と同じ場所に `*.test.ts` を書く（`bun test`）。ワークフローのテストには、Step（純粋な関数）のテストと、fake の Port を使った操作のテストの両方を置く。`usecase.ts` には、`…Usecase` の操作がそろっていることを確かめるテストを書く。Result の取り出しと fake の戻り値には `@nw-union/nw-utils/lib/rslt/testing` の `unwrap`・`unwrapErr`・`okAsync`・`errAsync` を使う
- fake の Port では SQL・エイリアス・CLI からの読み込みの問題は見つからない。adapter や `auth.ts` から辿られるファイルを変えたら、`bun run build` と `bunx void db generate` も通ることを確かめる
- better-auth の設定・フック（`auth.ts`）や画面の出し分けを変えたら、`e2e/` の結合テストに足す。`bun run build` の後に `bun run test:e2e`（ビルドしたアプリを Node から動かす）
- `bun run check` で、フォーマット・lint・型チェック・テストをまとめて確かめる
