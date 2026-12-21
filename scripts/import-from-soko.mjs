#!/usr/bin/env bun
// soko の本番 D1 から net の D1 へ、メンバーのデータを写す（docs/migration-from-soko.md の手順 3・6）。
// 何度実行しても同じ結果になる（upsert）。移行期間の最初と、切り替えの直前の 2 回実行する。
//
//   bun scripts/import-from-soko.mjs [--soko-db soko-db] [--remote] [--apply]
//   bun scripts/import-from-soko.mjs --copy-avatars --net-bucket <net の R2 のバケット名> [--soko-bucket soko-storage]
//
// --soko-db       soko の D1 のデータベース名（既定 soko-db。soko の void.lock.json の database_name）
// --apply         作った SQL を net の D1 に流す（省略すると SQL のファイルを作るだけ）
// --remote        --apply の先を net の本番 D1 にする（省略するとローカル DB）
// --copy-avatars  アイコン画像を soko の R2 から net の R2 へ写す（D1 は触らない）
//
// 写すもの:
//   user     … ID・登録日時はそのまま。2 回目以降は名前・色・アイコンなどを上書きする
//   account  … 登録用の email/password の行（providerId = 'credential'）だけ
//   invites  … 招待。2 回目以降は使用済みかどうかなどを上書きする
// 写さないもの:
//   passkey  … soko のパスキーは net では使えない（rpID が違う）。写すと「パスキーを作った人」と見なされ、
//              /welcome の案内が出なくなる。移行リンク（/migrate）で作り直してもらう
//   session・verification・jwks・oauth* … 作り直す（全員ログインし直し、MCP はつなぎ直し）
//
// soko の D1 は wrangler で読む（Cloudflare にログインしておく: bunx wrangler login）。読むだけで、soko は変えない。
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

const sokoDb = option("soko-db") ?? "soko-db";
const remote = flag("remote");
const apply = flag("apply");

const run = (cmd, cmdArgs, opts = {}) => {
	const r = spawnSync(cmd, cmdArgs, { encoding: "utf8", ...opts });
	if (r.status !== 0) {
		console.error(r.stderr ?? "");
		fail(`${cmd} ${cmdArgs.slice(0, 4).join(" ")} … が失敗しました`);
	}
	return r.stdout;
};

// soko の本番 D1 に SELECT を投げて、行の配列を返す
const query = (sql) => {
	const out = run("bunx", [
		"wrangler",
		"d1",
		"execute",
		sokoDb,
		"--remote",
		"--json",
		"--command",
		sql,
	]);
	const start = out.indexOf("[");
	if (start < 0) fail(`wrangler の出力を読めません: ${out.slice(0, 200)}`);
	const parsed = JSON.parse(out.slice(start));
	return parsed.flatMap((r) => r.results ?? []);
};

// ---------------------------------------------------------------------------
// アイコン画像
// ---------------------------------------------------------------------------
if (flag("copy-avatars")) {
	const netBucket = option("net-bucket");
	const sokoBucket = option("soko-bucket") ?? "soko-storage";
	if (!netBucket) fail("--net-bucket に net の R2 のバケット名を指定してください");

	const prefix = "/files/avatars/";
	const users = query(
		`SELECT image FROM user WHERE image LIKE '${prefix}%'`,
	);
	const types = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
	const dir = mkdtempSync(join(tmpdir(), "net-avatars-"));
	let copied = 0;
	try {
		for (const { image } of users) {
			const key = image.slice(prefix.length);
			if (!/^[0-9a-f]{32}\.(jpg|png|webp)$/.test(key)) {
				console.warn(`スキップ（キーの形が違う）: ${image}`);
				continue;
			}
			const file = join(dir, key);
			const object = `avatars/${key}`;
			run("bunx", ["wrangler", "r2", "object", "get", `${sokoBucket}/${object}`, "--remote", "--file", file]);
			run("bunx", [
				"wrangler", "r2", "object", "put", `${netBucket}/${object}`,
				"--remote", "--file", file,
				"--content-type", types[key.split(".").pop()],
			]);
			copied++;
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
	console.log(`アイコン画像を ${copied} 件写しました（${sokoBucket} → ${netBucket}）`);
	process.exit(0);
}

// ---------------------------------------------------------------------------
// D1
// ---------------------------------------------------------------------------
const literal = (v) => {
	if (v === null || v === undefined) return "NULL";
	if (typeof v === "number") return String(v);
	if (typeof v === "boolean") return v ? "1" : "0";
	return `'${String(v).replaceAll("'", "''")}'`;
};

// INSERT … ON CONFLICT(id) DO UPDATE。REPLACE は使わない（行を消して入れ直すので、net で作った passkey・session が ON DELETE CASCADE で消える）
const upsert = (table, columns, rows, updateColumns) =>
	rows.map((row) => {
		const values = columns.map((c) => literal(row[c])).join(", ");
		const cols = columns.map((c) => `\`${c}\``).join(", ");
		const onConflict =
			updateColumns.length > 0
				? `DO UPDATE SET ${updateColumns.map((c) => `\`${c}\` = excluded.\`${c}\``).join(", ")}`
				: "DO NOTHING";
		return `INSERT INTO \`${table}\` (${cols}) VALUES (${values}) ON CONFLICT(\`id\`) ${onConflict};`;
	});

const userColumns = ["id", "name", "email", "emailVerified", "image", "createdAt", "updatedAt", "color", "inviteLimit"];
const accountColumns = ["id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt"];
const inviteColumns = ["id", "token_hash", "inviter_user_id", "expires_at", "used_at", "used_by_user_id", "created_at"];

const users = query(`SELECT ${userColumns.join(", ")} FROM user`);
const accounts = query(
	`SELECT ${accountColumns.join(", ")} FROM account WHERE providerId = 'credential'`,
);
const invites = query(`SELECT ${inviteColumns.join(", ")} FROM invites`);

const statements = [
	...upsert("user", userColumns, users, ["name", "email", "emailVerified", "image", "updatedAt", "color", "inviteLimit"]),
	...upsert("account", accountColumns, accounts, []),
	...upsert("invites", inviteColumns, invites, ["inviter_user_id", "expires_at", "used_at", "used_by_user_id"]),
];

const out = option("out") ?? join(tmpdir(), `net-import-${Date.now()}.sql`);
writeFileSync(out, `${statements.join("\n")}\n`);
console.log(`soko から読みました: user ${users.length} 件・account ${accounts.length} 件・invites ${invites.length} 件
SQL: ${out}`);

if (!apply) {
	console.log("中身を確かめてから --apply を付けて実行してください（本番は --remote も）");
	process.exit(0);
}

const r = spawnSync(
	"bunx",
	["void", "db", "execute", ...(remote ? ["--remote"] : []), "--file", out],
	{ stdio: "inherit" },
);
if (r.status !== 0) fail("net の DB への書き込みに失敗しました");
console.log(`net の${remote ? "本番" : "ローカル"} DB に写しました`);
