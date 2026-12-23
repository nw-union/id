#!/usr/bin/env bun
// 引き継ぎリンクを作る（エンジニア用）。soko から写したメンバーが、
// 元のアカウント（同じユーザー ID）に入ってパスキーを作り直すためのもの。リンクは本人にだけ渡す。
//
//   bun scripts/create-claim.mjs [--remote] [--user <ユーザー ID>] [--days 14] [--origin https://…]
//
// --remote   デプロイ済みの本番 DB に作る（省略するとローカル DB）
// --user     この人の分だけ作る（省略すると、パスキーをまだ持っていない全員の分）
// --days     有効日数（既定 14。1〜90）
// --origin   リンクの id の URL（既定: ローカルなら http://localhost:5173、--remote なら https://id.nw-union.net）
//
// 同じ人の未使用のリンクがあれば、取り消して作り直す（前のリンクは使えなくなる）。
// リンクは 1 回だけ使え、その人がパスキーを作った後は使えない（adapter/drizzle/invite.ts の consumeAccountClaim）
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { claimUrl } from "../domain/Member/rule.ts";
import {
	createInviteToken,
	createTokenHash,
	TOKEN_LENGTH,
} from "../domain/Member/vo.ts";

function fail(message) {
	console.error(`エラー: ${message}`);
	process.exit(1);
}

// --user の書き間違いを見逃すと、全員分のリンクを作り直してしまう（配ったリンクが使えなくなる）。
// 値のないオプション・知らないオプション・余分な引数は、parseArgs（strict）が例外にするので、DB に触る前に止める
const readArgs = () => {
	try {
		const { values } = parseArgs({
			options: {
				remote: { type: "boolean", default: false },
				user: { type: "string" },
				days: { type: "string", default: "14" },
				origin: { type: "string" },
			},
		});
		return values;
	} catch (e) {
		return fail(e.message);
	}
};
const options = readArgs();
// 空の値（--user "$ID" で ID が空のときなど）も、書き忘れとみなす
for (const [name, value] of Object.entries(options))
	if (typeof value === "string" && value.trim() === "")
		fail(`--${name} の値が空です`);

const { remote, user: onlyUser } = options;
const days = Number(options.days);
const origin = new URL(
	options.origin ??
		(remote ? "https://id.nw-union.net" : "http://localhost:5173"),
).origin;
if (!Number.isInteger(days) || days < 1 || days > 90)
	fail("--days は 1〜90 の整数で指定してください");

const text = (v) => `'${String(v).replaceAll("'", "''")}'`;

const execute = (sql, { json = false } = {}) => {
	const result = spawnSync(
		"bunx",
		[
			"void",
			"db",
			"execute",
			...(remote ? ["--remote", "--yes"] : []),
			...(json ? ["--json"] : []),
			sql,
		],
		{ stdio: ["ignore", json ? "pipe" : "ignore", "inherit"] },
	);
	if (result.status !== 0) fail("DB の操作に失敗しました");
	if (!json) return [];
	const out = result.stdout.toString();
	return JSON.parse(out.slice(out.indexOf("["))).flatMap(
		(r) => r.results ?? [],
	);
};

// パスキーをまだ持っていない人（引き継ぎが済んでいない人）
const users = execute(
	`SELECT u.id, u.name FROM user u
	 WHERE NOT EXISTS (SELECT 1 FROM passkey p WHERE p.userId = u.id)
	 ${onlyUser ? `AND u.id = ${text(onlyUser)}` : ""}
	 ORDER BY u.createdAt`,
	{ json: true },
);
if (users.length === 0)
	fail(
		onlyUser
			? "そのユーザーがいないか、もうパスキーを作っています"
			: "パスキーを持っていない人はいません",
	);

const links = [];
const statements = [];
for (const user of users) {
	// トークンの作り方とハッシュは、招待と同じ（domain/Member/vo.ts）
	const token = createInviteToken(
		crypto.getRandomValues(new Uint8Array(TOKEN_LENGTH)),
	);
	const hash = await createTokenHash(token);
	statements.push(
		`DELETE FROM account_claims WHERE user_id = ${text(user.id)} AND used_at IS NULL;`,
		`INSERT INTO account_claims (token_hash, user_id, expires_at) VALUES (${text(hash)}, ${text(user.id)}, datetime('now', '+${days} days'));`,
	);
	links.push({ name: user.name, url: claimUrl(origin, token) });
}
execute(statements.join("\n"));

console.log(`
引き継ぎリンクを作りました（${remote ? "本番 DB" : "ローカル DB"}・${days} 日間有効）
`);
for (const { name, url } of links) console.log(`  ${name}\n    ${url}\n`);
console.log(
	"リンクは、もう一度は表示されません。それぞれ本人にだけ渡してください（開いてボタンを押すと、その人としてログインします）。",
);
