#!/usr/bin/env bun
// soko の本番の D1・R2 から id（net）へ、メンバーのデータを写す（エンジニア用。soko を id でのログインに切り替えるときに 1 回使う）。
// 写したメンバーは、引き継ぎリンク（scripts/create-claim.mjs）で元のアカウントに入り、パスキーを作り直す。
// 何度実行しても同じ結果になる（upsert）。soko は読むだけで変えない。
//
//   bun scripts/import-from-soko.mjs                    # 写す SQL を作るだけ（中身を確かめる）
//   bun scripts/import-from-soko.mjs --apply [--remote] # id の DB に流す（--remote で本番）
//   bun scripts/import-from-soko.mjs --copy-avatars [--remote]   # アイコン画像を soko の R2 から id の R2 へ写す
//
// --soko-db      soko の D1 の名前（既定 soko-db。soko の void.lock.json の database_name）
// --soko-bucket  soko の R2 の名前（既定 soko-storage）
// --id-bucket    id の R2 の名前（既定 id-storage）
//
// 写すもの:
//   user     … ID・登録日時はそのまま（soko の視聴記録などは、このユーザー ID で結び付いている）。2 回目以降は名前・色・アイコンなどを上書きする
//   account  … 登録用の email/password の行（providerId = 'credential'）だけ
//   invites  … 招待（発行した数の上限を数えるため）。id の招待と ID がぶつからないよう、トークンのハッシュで同じものかを見る
// 写さないもの:
//   passkey  … soko のパスキーは id では使えない（rpID が違う）。引き継ぎリンクで作り直してもらう
//   session・verification・jwks・oauth* … 作り直す（全員ログインし直し、MCP はつなぎ直し）
//
// soko の D1・R2 は wrangler で読む（Cloudflare にログインしておく: bunx wrangler login）
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AVATAR_PREFIX, isAvatarKey } from "../domain/Member/rule.ts";

// nw-union の Cloudflare のアカウント（package.json の deploy と同じ）
const ACCOUNT_ID = "de4fb9e6068c5316ec2332e738698b44";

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
const sokoBucket = option("soko-bucket") ?? "soko-storage";
const idBucket = option("id-bucket") ?? "id-storage";
const remote = flag("remote");
const apply = flag("apply");

const run = (cmd, cmdArgs, opts = {}) => {
	const r = spawnSync(cmd, cmdArgs, {
		encoding: "utf8",
		env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID },
		...opts,
	});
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
	return JSON.parse(out.slice(start)).flatMap((r) => r.results ?? []);
};

// ---------------------------------------------------------------------------
// アイコン画像
// ---------------------------------------------------------------------------
if (flag("copy-avatars")) {
	const users = query(
		`SELECT image FROM user WHERE image LIKE '${AVATAR_PREFIX}%'`,
	);
	const types = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
	const dir = mkdtempSync(join(tmpdir(), "id-avatars-"));
	const target = remote ? ["--remote"] : ["--local"];
	let copied = 0;
	try {
		for (const { image } of users) {
			const key = image.slice(AVATAR_PREFIX.length);
			if (!isAvatarKey(key)) {
				console.warn(`スキップ（キーの形が違う）: ${image}`);
				continue;
			}
			const file = join(dir, key);
			// R2 の中では avatars/<キー>（adapter/r2/avatar.ts）
			const object = `avatars/${key}`;
			run("bunx", [
				"wrangler",
				"r2",
				"object",
				"get",
				`${sokoBucket}/${object}`,
				"--remote",
				"--file",
				file,
			]);
			run("bunx", [
				"wrangler",
				"r2",
				"object",
				"put",
				`${idBucket}/${object}`,
				...target,
				"--file",
				file,
				"--content-type",
				types[key.split(".").pop()],
			]);
			copied++;
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
	console.log(
		`アイコン画像を ${copied} 件写しました（${sokoBucket} → ${idBucket}${remote ? "" : "（ローカル）"}）`,
	);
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

// INSERT … ON CONFLICT … DO UPDATE。REPLACE は使わない（行を消して入れ直すので、id で作ったパスキー・セッションが ON DELETE CASCADE で消える）
const upsert = (table, columns, rows, conflict, updateColumns) =>
	rows.map((row) => {
		const values = columns.map((c) => literal(row[c])).join(", ");
		const cols = columns.map((c) => `\`${c}\``).join(", ");
		const onConflict =
			updateColumns.length > 0
				? `DO UPDATE SET ${updateColumns.map((c) => `\`${c}\` = excluded.\`${c}\``).join(", ")}`
				: "DO NOTHING";
		return `INSERT INTO \`${table}\` (${cols}) VALUES (${values}) ON CONFLICT(\`${conflict}\`) ${onConflict};`;
	});

const userColumns = [
	"id",
	"name",
	"email",
	"emailVerified",
	"image",
	"createdAt",
	"updatedAt",
	"color",
	"inviteLimit",
];
const accountColumns = [
	"id",
	"accountId",
	"providerId",
	"userId",
	"password",
	"createdAt",
	"updatedAt",
];
// id（自動の連番）は写さない。id の招待とぶつかるため
const inviteColumns = [
	"token_hash",
	"inviter_user_id",
	"expires_at",
	"used_at",
	"used_by_user_id",
	"created_at",
];

const users = query(`SELECT ${userColumns.join(", ")} FROM user`);
const accounts = query(
	`SELECT ${accountColumns.join(", ")} FROM account WHERE providerId = 'credential'`,
);
const invites = query(`SELECT ${inviteColumns.join(", ")} FROM invites`);

const statements = [
	...upsert("user", userColumns, users, "id", [
		"name",
		"email",
		"emailVerified",
		"image",
		"updatedAt",
		"color",
		"inviteLimit",
	]),
	...upsert("account", accountColumns, accounts, "id", []),
	...upsert("invites", inviteColumns, invites, "token_hash", [
		"inviter_user_id",
		"expires_at",
		"used_at",
		"used_by_user_id",
	]),
];

const out = option("out") ?? join(tmpdir(), `id-import-${Date.now()}.sql`);
writeFileSync(out, `${statements.join("\n")}\n`, { mode: 0o600 });
console.log(`soko から読みました: user ${users.length} 件・account ${accounts.length} 件・invites ${invites.length} 件
SQL: ${out}`);
for (const u of users) console.log(`  ${u.id}  ${u.name}`);

if (!apply) {
	console.log(
		"中身を確かめてから --apply を付けて実行してください（本番は --remote も）",
	);
	process.exit(0);
}

const r = spawnSync(
	"bunx",
	[
		"void",
		"db",
		"execute",
		...(remote ? ["--remote", "--yes"] : []),
		"--file",
		out,
	],
	{ stdio: "inherit" },
);
if (r.status !== 0) fail("id の DB への書き込みに失敗しました");
console.log(`id の${remote ? "本番" : "ローカル"} DB に写しました`);
