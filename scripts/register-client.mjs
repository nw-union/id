#!/usr/bin/env bun
// 自社のサービス（soko など）を、id でログインする OIDC のクライアントとして DB に登録する（エンジニア用）。
// 自社のサービスの一覧は DB（oauthClient の同意画面を出さないクライアント）が正で、id はそこから
// ログインの戻り先の許可（auth.ts の validateRedirectUri）を作る。サービスを足すのに id のデプロイは要らない。
// クライアントの決まり（リダイレクト先など）は、下の CLIENTS にコードで書く。変えるときは PR でレビューする。
//
//   bun scripts/register-client.mjs <soko|party|sgby|workflowz> [--remote] [--origin https://…] [--id-origin https://…]
//
// --remote      デプロイ済みの本番 DB に登録する（省略するとローカル DB）
// --origin      サービスの origin（既定: CLIENTS の本番かローカルの値）
// --id-origin   id の origin（既定: ローカルなら http://localhost:5173、--remote なら https://id.nw-union.net）
//
// 同じ client_id がもうあれば、設定を書き直し、client_secret も作り直す（前の client_secret は使えなくなる）。
// client_secret はこの画面に 1 回だけ表示する。DB には better-auth と同じ形のハッシュだけを置く。
// 表示された client_id と client_secret を、サービスの環境変数（secret）に入れる。
//
// better-auth の画面や API（adminCreateOAuthClient）を通さず、better-auth の oauth-provider のテーブル（oauthClient・oauthClientResource）
// に直接書く。better-auth を更新して列が変わったら、ここも合わせる（列の意味は oauth-provider の oauthToSchema）。
// 削除: bunx void db execute "DELETE FROM oauthClient WHERE clientId = '<client_id>'"（リソースへの結び付けとトークンも一緒に消える）
import { spawnSync } from "node:child_process";
import { accountResource, FIRST_PARTY_SCOPES } from "../server/oauth/scope.ts";

// ---- 登録するクライアント ----
// client_id は公開してよい値。秘密（client_secret）はコードに書かない
const CLIENTS = {
	soko: {
		name: "soko",
		// ローカルの http の戻り先は、better-auth が web のクライアントに許さない（https だけ。auth.ts に allowInsecureRedirectUri が要る）。
		// ローカルで soko とつなぐときは、それを足してから使う
		origin: { remote: "https://soko.nw-union.net", local: "http://127.0.0.1:5174" },
		// id でログインした後に戻る先（soko の OIDC の RP）
		redirectPaths: ["/auth/callback"],
		// id でログアウトした後に戻る先
		postLogoutRedirectPaths: ["/"],
		// 退会（user.deleted）のイベントの送り先（adapter/event/sender.ts）
		eventsPath: "/api/id/events",
	},
	party: {
		name: "party",
		origin: { remote: "https://party.nw-union.net", local: "http://127.0.0.1:8787" },
		redirectPaths: ["/auth/callback"],
		// ログアウトの画面を持たない
		postLogoutRedirectPaths: [],
		// メンバーのデータを持たないので、退会のイベントは送らない
		eventsPath: null,
	},
	sgby: {
		name: "sgby",
		origin: { remote: "https://sgby.nw-union.net", local: "http://127.0.0.1:5175" },
		redirectPaths: ["/auth/callback"],
		postLogoutRedirectPaths: ["/"],
		eventsPath: "/api/id/events",
	},
	workflowz: {
		name: "WorkFlowz",
		origin: { remote: "https://workflowz.nw-union.net", local: "http://127.0.0.1:5176" },
		redirectPaths: ["/auth/callback"],
		postLogoutRedirectPaths: ["/"],
		// メンバーは WorkFlowz の対応表（ID_MEMBERS）で決めるので、退会のイベントは送らない
		eventsPath: null,
	},
};

function fail(message) {
	console.error(`エラー: ${message}`);
	process.exit(1);
}

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => {
	const i = args.indexOf(`--${name}`);
	return i >= 0 ? args[i + 1] : undefined;
};

const clientId = args[0];
const client = CLIENTS[clientId];
if (!client)
	fail(`登録するクライアントを指定してください（${Object.keys(CLIENTS).join("・")}）`);

const remote = flag("remote");
const origin = new URL(
	option("origin") ?? (remote ? client.origin.remote : client.origin.local),
).origin;
const idOrigin = new URL(
	option("id-origin") ??
		(remote ? "https://id.nw-union.net" : "http://localhost:5173"),
).origin;
const resource = accountResource(idOrigin);

// ---- DB ----
const execute = (sql, { json = false } = {}) => {
	const result = spawnSync(
		"bunx",
		[
			"void",
			"db",
			"execute",
			...(remote ? ["--remote"] : []),
			...(json ? ["--json"] : []),
			sql,
		],
		{ stdio: ["inherit", json ? "pipe" : "inherit", "inherit"] },
	);
	if (result.status !== 0) fail("DB の操作に失敗しました");
	return json ? JSON.parse(result.stdout.toString()) : undefined;
};

// SQL の文字列の値（値はこのファイルの定義と引数からだけ作る）
const text = (v) => (v === null ? "NULL" : `'${String(v).replaceAll("'", "''")}'`);
const json = (v) => text(JSON.stringify(v));

// アカウントの API のリソースは、id が起動したときに auth.ts の設定から作る。まだ無ければ、id を一度開いてもらう
const found = execute(
	`SELECT count(*) AS n FROM oauthResource WHERE identifier = ${text(resource)}`,
	{ json: true },
);
if (JSON.stringify(found).match(/"n":\s*(\d+)/)?.[1] !== "1")
	fail(
		`id のリソース ${resource} が DB にありません。id（${idOrigin}）を一度開いてから、もう一度実行してください`,
	);

// ---- client_secret ----
// 32 バイトの乱数。ハッシュは better-auth の既定（storeClientSecret: "hashed"）と同じ SHA-256 の base64url（パディングなし）
const base64url = (bytes) =>
	Buffer.from(bytes).toString("base64url").replace(/=+$/, "");
const clientSecret = base64url(crypto.getRandomValues(new Uint8Array(32)));
const secretHash = base64url(
	new Uint8Array(
		await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clientSecret)),
	),
);

// ---- 登録 ----
const now = Date.now();
const row = {
	id: base64url(crypto.getRandomValues(new Uint8Array(24))),
	clientId,
	clientSecret: secretHash,
	// 自社のサービスなので同意画面を出さない。この印でイベントの送り先にもなる（adapter/drizzle/outbox.ts）
	skipConsent: 1,
	enableEndSession: 1,
	requirePKCE: 1,
	scopes: FIRST_PARTY_SCOPES,
	clientCredentialsScopes: [],
	// 人ではなく NWU のもの（人に結び付けると、その人の退会でクライアントごと消える。oauthClient.userId は ON DELETE CASCADE）
	referenceId: "nwu",
	name: client.name,
	redirectUris: client.redirectPaths.map((p) => `${origin}${p}`),
	postLogoutRedirectUris: client.postLogoutRedirectPaths.map((p) => `${origin}${p}`),
	tokenEndpointAuthMethod: "client_secret_basic",
	applicationType: "web",
	grantTypes: ["authorization_code", "refresh_token"],
	responseTypes: ["code"],
	metadata: client.eventsPath
		? { events_uri: `${origin}${client.eventsPath}` }
		: {},
	createdAt: now,
	updatedAt: now,
};
const value = (v) =>
	typeof v === "number" ? String(v) : typeof v === "string" ? text(v) : json(v);
const columns = Object.keys(row);
// 作り直しでは, id と作成日時はそのままにする
const updates = columns
	.filter((c) => c !== "id" && c !== "clientId" && c !== "createdAt")
	.map((c) => `${c} = excluded.${c}`);

execute(
	[
		`INSERT INTO oauthClient (${columns.join(", ")}) VALUES (${columns.map((c) => value(row[c])).join(", ")})`,
		`ON CONFLICT (clientId) DO UPDATE SET ${updates.join(", ")};`,
		// アカウントの API（/api/account）のトークンを要求できるようにする
		"INSERT INTO oauthClientResource (id, clientId, resourceId, createdAt)",
		`VALUES (${text(base64url(crypto.getRandomValues(new Uint8Array(24))))}, ${text(clientId)}, ${text(resource)}, ${now})`,
		"ON CONFLICT (clientId, resourceId) DO NOTHING;",
	].join("\n"),
);

console.log(`
クライアントを登録しました（${remote ? "本番 DB" : "ローカル DB"}）
  サービス:       ${origin}
  リダイレクト先: ${row.redirectUris.join(", ")}
  リソース:       ${resource}

  client_id:     ${clientId}
  client_secret: ${clientSecret}

client_secret は、もう一度は表示されません。サービスの環境変数（secret）にだけ入れてください。
id のデプロイは要りません（戻り先の許可は、DB のこの登録から作る）。`);
