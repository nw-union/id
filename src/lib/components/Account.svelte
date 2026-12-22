<script lang="ts">
import { useShared } from "@void/svelte";

// トップ（pages/index.svelte）の ACCOUNT のポップアップの中身。プロフィール（名前・アイコン・イメージカラー）の変更、
// 招待リンクの発行、パスキーの追加・削除、接続中のアプリ（外部のアプリへの許可）の取り消し、退会を置く

import { onMount } from "svelte";
import { AVATAR_SIZE, isHexColor, NAME_MAX } from "../../../domain/Member/rule.ts";
import { authClient, isPasskeyCancelled } from "../client/auth-client";
import { connectedAppLabel, requestedServices } from "../client/oauth-scopes";
import Avatar from "./Avatar.svelte";
import ConfirmDialog from "./ConfirmDialog.svelte";

// ログインしているときだけ出す（pages/index.svelte）ので、user は必ずある
const user = useShared().auth.user;
if (!user) throw new Error("ログインしていません");

// 削除・取り消しの前に出す確認ダイアログ
let confirmDialog = $state<ConfirmDialog>();

// パスキーの追加・削除とアカウントの削除は、ログインし直したばかりのセッションでしかできない（auth.ts の FRESH_AGE_SECONDS）。
// その前に、パスキーでログインし直してセッションを新しくする。続けてよければ true
async function reauthenticate(setError: (message: string) => void) {
	const signedIn = await authClient.signIn.passkey();
	if (signedIn.error) {
		if (!isPasskeyCancelled(signedIn.error))
			setError("本人確認ができませんでした。もう一度お試しください");
		return false;
	}
	// 別のアカウントのパスキーが選ばれたときは、そのアカウントで操作しない
	const { data: session } = await authClient.getSession();
	if (session?.user.id !== user.id) {
		setError(
			"別のアカウントのパスキーが選ばれたため、中止しました。画面を読み込み直します",
		);
		setTimeout(() => window.location.reload(), 2500);
		return false;
	}
	return true;
}

const isNotFresh = (error: { code?: string } | null | undefined) =>
	error?.code === "SESSION_NOT_FRESH";

async function signOut() {
	// id のセッションを消すと、この端末でログインした自社のサービス（soko など）も、次の更新でログアウトになる（auth.ts）
	await authClient.signOut();
	window.location.href = "/";
}

// ---- プロフィール（名前・イメージカラー・アイコン画像） ----
// アカウントの API（/api/account/profile・/api/account/avatar）をログイン中のセッションで呼ぶ.
// better-auth を通さずに変えるので、セッションの Cookie（auth.ts の cookieCache）に古い値が残る。
// DB から読み直して Cookie を作り直してから、ポップアップを開いたまま画面を読み込み直す
async function reloadWithNewUser() {
	await authClient
		.getSession({ query: { disableCookieCache: true } })
		.catch(() => {});
	history.replaceState(null, "", "/#account");
	window.location.reload();
}

const failureMessage = async (res: Response | null, fallback: string) => {
	const data = (await res?.json().catch(() => null)) as {
		message?: string;
	} | null;
	return res && res.status < 500 && data?.message ? data.message : fallback;
};

let editing = $state(false);
let nameInput = $state(user.name);
let colorInput = $state(user.color);
let profileError = $state("");
let saving = $state(false);
const colorValid = $derived(isHexColor(colorInput));

function startEdit() {
	nameInput = user.name;
	colorInput = user.color;
	profileError = "";
	avatarError = "";
	editing = true;
}

async function saveProfile(event: SubmitEvent) {
	event.preventDefault();
	profileError = "";
	saving = true;
	try {
		const res = await fetch("/api/account/profile", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				name: nameInput.trim(),
				color: colorInput.toLowerCase(),
			}),
		}).catch(() => null);
		if (!res?.ok) {
			profileError = await failureMessage(
				res,
				"保存できませんでした。時間をおいて、もう一度「保存」を押してください",
			);
			return;
		}
		await reloadWithNewUser();
	} finally {
		saving = false;
	}
}

let avatarBusy = $state(false);
let avatarError = $state("");

// 中央を正方形に切り抜いて AVATAR_SIZE に縮小し、WebP にする（iPhone の大きな写真でも小さく、形式も揃う）
async function toSquare(file: File): Promise<Blob> {
	const bitmap = await createImageBitmap(file, {
		imageOrientation: "from-image",
	});
	const side = Math.min(bitmap.width, bitmap.height);
	const size = Math.min(side, AVATAR_SIZE);
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = size;
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("canvas");
	ctx.drawImage(
		bitmap,
		(bitmap.width - side) / 2,
		(bitmap.height - side) / 2,
		side,
		side,
		0,
		0,
		size,
		size,
	);
	bitmap.close();
	const blob = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob(resolve, "image/webp", 0.85),
	);
	if (!blob) throw new Error("toBlob");
	return blob;
}

// 画像は選んだ時点で保存する（名前と色の「保存」とは別）
async function pickAvatar(event: Event) {
	const input = event.currentTarget as HTMLInputElement;
	const file = input.files?.[0];
	input.value = ""; // 同じ画像をもう一度選べるように
	if (!file) return;
	avatarError = "";
	avatarBusy = true;
	try {
		let blob: Blob;
		try {
			blob = await toSquare(file);
		} catch {
			avatarError =
				"この画像は読み込めませんでした。JPEG や PNG の画像を選んでください";
			return;
		}
		const body = new FormData();
		body.set("file", blob, "avatar");
		const res = await fetch("/api/account/avatar", {
			method: "PUT",
			body,
		}).catch(() => null);
		if (!res?.ok) {
			avatarError = await failureMessage(
				res,
				"画像をアップロードできませんでした。時間をおいて、もう一度お試しください",
			);
			return;
		}
		await reloadWithNewUser();
	} finally {
		avatarBusy = false;
	}
}

async function removeAvatar() {
	const ok = await confirmDialog?.ask({
		title: "アイコン画像を削除しますか？",
		message: "名前の頭文字のアイコンに戻ります。",
		confirmLabel: "削除",
	});
	if (!ok) return;
	avatarError = "";
	avatarBusy = true;
	const res = await fetch("/api/account/avatar", { method: "DELETE" }).catch(
		() => null,
	);
	if (res?.ok) {
		await reloadWithNewUser();
		return;
	}
	avatarBusy = false;
	avatarError =
		"画像を削除できませんでした。時間をおいて、もう一度お試しください";
}

// ---- パスキー ----
type PasskeyItem = {
	id: string;
	name?: string | null;
	createdAt: Date | string;
};
let passkeys = $state<PasskeyItem[]>([]);
let passkeysLoaded = $state(false);
let passkeyError = $state("");
let passkeyNotice = $state("");

// パスキーの名前は、どれも表示名（作ったときのもの）なので、一覧では作成日時で見分ける
const createdLabel = (createdAt: Date | string) =>
	new Date(createdAt).toLocaleString("ja-JP", {
		dateStyle: "medium",
		timeStyle: "short",
	});

async function loadPasskeys() {
	const { data, error: err } = await authClient.passkey.listUserPasskeys();
	if (err)
		passkeyError =
			"パスキーの一覧を読み込めませんでした。ページを再読み込みしてください";
	else passkeys = data ?? [];
	passkeysLoaded = true;
}

async function addPasskey() {
	passkeyError = "";
	passkeyNotice = "";
	// 名前は、端末やパスワードマネージャーに出るアカウント名（WebAuthn の user.name）にもなる。
	// 渡さないと better-auth は登録用の使い捨てのメールアドレスを使うので、表示名を渡す（一覧では作成日時で見分ける）
	const result = await authClient.passkey.addPasskey({ name: user.name });
	// ログインから時間が経っているときは、パスキーの画面を出す前に断られる。先に本人確認をする。
	// 本人確認と追加でパスキーの画面を 1 回のタップで続けて出すと、ブラウザによっては 2 回目が拒まれるので、追加はもう一度押してもらう
	if (isNotFresh(result?.error)) {
		if (await reauthenticate((message) => (passkeyError = message)))
			passkeyNotice =
				"本人確認ができました。もう一度「パスキーを追加」を押してください";
		return;
	}
	// 本人がパスキーの画面を閉じたときは、何も出さない
	if (result?.error && !isPasskeyCancelled(result.error)) {
		// 同じ端末に同じアカウントのパスキーは 2 つ作れない（その場合のメッセージは英語で返ってくる）
		passkeyError = /previously registered/i.test(result.error.message ?? "")
			? "この端末には、すでにパスキーが登録されています。別の端末や別のパスワードマネージャーで追加してください"
			: "パスキーを追加できませんでした。もう一度「パスキーを追加」を押してください";
	}
	await loadPasskeys();
}

async function deletePasskey(id: string) {
	if (passkeys.length <= 1) {
		passkeyError =
			"最後のパスキーは削除できません。先に別のパスキーを追加してください";
		return;
	}
	const ok = await confirmDialog?.ask({
		title: "パスキーを削除しますか？",
		message: "このパスキーでは、ログインできなくなります。",
		confirmLabel: "削除",
	});
	if (!ok) return;
	passkeyError = "";
	passkeyNotice = "";
	let { error: err } = await authClient.passkey.deletePasskey({ id });
	// ログインから時間が経っているときは、本人確認をしてから削除し直す
	if (isNotFresh(err)) {
		if (!(await reauthenticate((message) => (passkeyError = message))))
			return;
		({ error: err } = await authClient.passkey.deletePasskey({ id }));
	}
	if (err)
		passkeyError =
			"パスキーを削除できませんでした。時間をおいて、もう一度お試しください";
	await loadPasskeys();
}

// ---- 招待 ----
// 招待リンクを開くと、名前とパスキーを決めるだけで登録できる（pages/welcome.svelte）。
// API はアカウントの API と同じ（/api/account/invites。ログイン中のセッションで呼ぶ）
type InviteItem = {
	id: number;
	createdAt: string;
	expiresAt: string | null;
	usedAt: string | null;
	usedByName: string | null;
};
let invites = $state<InviteItem[]>([]);
let remaining = $state(0);
let invitesLoaded = $state(false);
let inviteError = $state("");
let issuing = $state(false);
// 発行した招待リンク. DB にはハッシュしか残らないので、見せられるのは発行した直後だけ
let issuedUrl = $state("");
let copied = $state(false);
const canShare = typeof navigator !== "undefined" && "share" in navigator;

// 日時は SQLite の "YYYY-MM-DD HH:MM:SS"（UTC）で来る
const parseDate = (value: string) => new Date(`${value.replace(" ", "T")}Z`);
const formatDate = (value: string) =>
	parseDate(value).toLocaleDateString("ja-JP", {
		month: "numeric",
		day: "numeric",
	});
const isExpired = (invite: InviteItem) =>
	invite.expiresAt !== null && parseDate(invite.expiresAt) < new Date();

const errorMessage = async (res: Response, fallback: string) => {
	const body = (await res.json().catch(() => null)) as {
		message?: string;
	} | null;
	return res.status === 409 && body?.message ? body.message : fallback;
};

async function loadInvites() {
	const res = await fetch("/api/account/invites");
	if (res.ok) {
		const view = (await res.json()) as {
			remaining: number;
			invites: InviteItem[];
		};
		invites = view.invites;
		remaining = view.remaining;
	} else
		inviteError =
			"招待の一覧を読み込めませんでした。ページを再読み込みしてください";
	invitesLoaded = true;
}

async function issueInvite() {
	inviteError = "";
	issuing = true;
	try {
		const res = await fetch("/api/account/invites", { method: "POST" });
		if (!res.ok) {
			inviteError = await errorMessage(
				res,
				"招待リンクを作れませんでした。時間をおいて、もう一度お試しください",
			);
			return;
		}
		issuedUrl = ((await res.json()) as { url: string }).url;
		copied = false;
		await loadInvites();
	} finally {
		issuing = false;
	}
}

async function copyInvite() {
	try {
		await navigator.clipboard.writeText(issuedUrl);
		copied = true;
	} catch {
		inviteError = "コピーできませんでした。リンクを選んでコピーしてください";
	}
}

async function shareInvite() {
	try {
		await navigator.share({ title: "NWU への招待", url: issuedUrl });
	} catch {
		// 本人が共有をやめたときは何もしない
	}
}

async function revokeInvite(id: number) {
	const ok = await confirmDialog?.ask({
		title: "招待を取り消しますか？",
		message: "この招待リンクでは、登録できなくなります。発行できる回数は戻ります。",
		confirmLabel: "取り消す",
	});
	if (!ok) return;
	inviteError = "";
	const res = await fetch(`/api/account/invites/${id}`, { method: "DELETE" });
	if (!res.ok)
		inviteError =
			"招待を取り消せませんでした。時間をおいて、もう一度お試しください";
	await loadInvites();
}

// ---- 接続中のアプリ ----
// MCP で soko・WorkFlowz を使う外部のアプリ（Claude・ChatGPT など）への許可. API はアカウントの API と同じ（/api/account/connections。ログイン中のセッションで呼ぶ）
type AppItem = {
	clientId: string;
	name: string | null;
	uri: string | null;
	scopes: string[];
	consentedAt: string;
	lastUsedAt: string | null;
};
let apps = $state<AppItem[]>([]);
let appsLoaded = $state(false);
let appError = $state("");

async function loadApps() {
	const res = await fetch("/api/account/connections").catch(() => null);
	if (res?.ok) apps = ((await res.json()) as { apps: AppItem[] }).apps;
	else
		appError =
			"接続中のアプリを読み込めませんでした。ページを再読み込みしてください";
	appsLoaded = true;
}

async function revokeApp(app: AppItem) {
	const services = requestedServices(app.scopes).join("・") || "サービス";
	const ok = await confirmDialog?.ask({
		title: "接続を解除しますか？",
		message: `「${connectedAppLabel(app)}」は、あなたとして ${services} を使えなくなります（使用中のものは最長 1 時間で止まります）。もう一度使うには、アプリから接続し直してください。`,
		confirmLabel: "解除",
	});
	if (!ok) return;
	appError = "";
	const res = await fetch(
		`/api/account/connections/${encodeURIComponent(app.clientId)}`,
		{ method: "DELETE" },
	).catch(() => null);
	if (!res?.ok)
		appError =
			"接続を解除できませんでした。時間をおいて、もう一度お試しください";
	await loadApps();
}

// ---- アカウントの削除 ----
let accountError = $state("");
let deleting = $state(false);

async function deleteAccount() {
	accountError = "";
	const ok = await confirmDialog?.ask({
		title: "アカウントを削除しますか？",
		message:
			"プロフィール、パスキー、未使用の招待リンクが削除され、元に戻せません。soko などのサービスからもログアウトします。続けると、本人確認のためにパスキーを使います。",
		confirmLabel: "削除",
	});
	if (!ok) return;
	deleting = true;
	try {
		// 取り消せない操作なので、セッションが新しくても、直前にパスキーで本人確認し直す
		if (!(await reauthenticate((message) => (accountError = message))))
			return;
		const { error: err } = await authClient.deleteUser();
		if (err) {
			accountError =
				"アカウントを削除できませんでした。時間をおいて、もう一度お試しください";
			return;
		}
		window.location.href = "/";
	} finally {
		deleting = false;
	}
}

// ---- 読み込み ----
// パスキー・招待・接続中のアプリの一覧を、ポップアップを開いたときに読み込む（開くたびに作り直される）
onMount(() => {
	loadPasskeys();
	loadInvites();
	loadApps();
});
</script>

<!-- アイコン・名前・イメージカラー。「編集」で変えられる -->
{#if !editing}
  <section class="profile" aria-label="プロフィール">
    <Avatar name={user.name} color={user.color} image={user.image} size={3.2} />
    <div class="who">
      <p class="name">{user.name}</p>
      <p class="code"><span class="swatch" style:background={user.color} aria-hidden="true"></span>{user.color}</p>
    </div>
    <button type="button" class="btn small edit" onclick={startEdit}>編集</button>
  </section>
{:else}
  <section aria-labelledby="profile-title">
    <h3 id="profile-title">PROFILE</h3>
    <div class="avatar-edit">
      <Avatar name={nameInput.trim() || user.name} color={colorValid ? colorInput : user.color} image={user.image} size={3.2} />
      <div class="avatar-actions">
        <label class="btn small" class:disabled={avatarBusy}>
          {avatarBusy ? "送信しています…" : "画像を選ぶ"}
          <input type="file" accept="image/*" class="file" disabled={avatarBusy} onchange={pickAvatar} />
        </label>
        {#if user.image}
          <button type="button" class="btn small" disabled={avatarBusy} onclick={removeAvatar}>画像を削除</button>
        {/if}
      </div>
    </div>
    <p class="status">画像は選ぶとすぐに保存されます。</p>
    {#if avatarError}
      <p role="alert" class="error">{avatarError}</p>
    {/if}
    <form class="profile-form" onsubmit={saveProfile}>
      <label class="field">
        <span>名前</span>
        <input type="text" bind:value={nameInput} maxlength={NAME_MAX} autocomplete="nickname" required />
      </label>
      <label class="field" for="color-text">
        <span>イメージカラー</span>
      </label>
      <div class="color-row">
        <input type="color" value={colorValid ? colorInput : "#000000"} oninput={(e) => (colorInput = e.currentTarget.value)} aria-label="色を選ぶ" />
        <input
          id="color-text"
          type="text"
          bind:value={colorInput}
          maxlength={7}
          spellcheck="false"
          autocomplete="off"
          aria-invalid={!colorValid}
          aria-describedby={colorValid ? undefined : "color-error"}
        />
      </div>
      {#if !colorValid}
        <p id="color-error" class="error">「#ff8800」のように、# と 6 桁の英数字（0〜9、a〜f）で入力してください</p>
      {/if}
      {#if profileError}
        <p role="alert" class="error">{profileError}</p>
      {/if}
      <div class="form-actions">
        <button type="submit" class="btn" disabled={saving || !colorValid || !nameInput.trim()}>
          {saving ? "保存しています…" : "保存"}
        </button>
        <button type="button" class="btn" disabled={saving} onclick={() => (editing = false)}>キャンセル</button>
      </div>
    </form>
  </section>
{/if}

<!-- 招待リンクを作って渡す。開いた人は、名前とパスキーを決めるだけで登録できる -->
<section aria-labelledby="invites-title">
  <h3 id="invites-title">INVITES</h3>
  <p class="status">招待リンクを渡すと、その人は名前とパスキーを決めるだけで参加できます（7 日間有効・1 回だけ使えます）。</p>
  <button type="button" class="btn" onclick={issueInvite} disabled={issuing || !invitesLoaded || remaining <= 0}>
    {issuing ? "作っています…" : "招待リンクを作る"}
  </button>
  <small class="remaining">{invitesLoaded ? `あと ${remaining} 回` : ""}</small>
  {#if issuedUrl}
    <div class="issued">
      <input class="url" value={issuedUrl} readonly aria-label="招待リンク" onfocus={(e) => e.currentTarget.select()} />
      <div class="issued-actions">
        <button type="button" class="btn small" onclick={copyInvite}>{copied ? "コピーしました" : "コピー"}</button>
        {#if canShare}
          <button type="button" class="btn small" onclick={shareInvite}>共有</button>
        {/if}
      </div>
      <p class="notice">このリンクは今だけ表示されます。招待したい人にだけ渡してください。</p>
    </div>
  {/if}
  {#if invitesLoaded && invites.length > 0}
    <ul class="items">
      {#each invites as invite (invite.id)}
        <li>
          {#if invite.usedAt}
            <span class="item-name">{invite.usedByName ?? "(退会したメンバー)"} さんが参加</span>
            <small>{formatDate(invite.usedAt)}</small>
          {:else if isExpired(invite)}
            <span class="item-name muted">期限切れ</span>
            <small>{formatDate(invite.createdAt)} 発行</small>
          {:else}
            <span class="item-name">未使用</span>
            <small>{invite.expiresAt ? `${formatDate(invite.expiresAt)} まで` : "期限なし"}</small>
            <button type="button" class="btn small" onclick={() => revokeInvite(invite.id)}>取り消し</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if inviteError}
    <p role="alert" class="error">{inviteError}</p>
  {/if}
</section>

<!-- パスキーは追加・削除できる -->
<section aria-labelledby="passkeys-title">
  <h3 id="passkeys-title">PASSKEYS</h3>
  {#if !passkeysLoaded}
    <p class="status">読み込んでいます…</p>
  {:else}
    <ul class="items">
      {#each passkeys as passkey (passkey.id)}
        <li>
          <span class="item-name">{createdLabel(passkey.createdAt)} に作成</span>
          <button type="button" class="btn small" onclick={() => deletePasskey(passkey.id)} aria-label="{createdLabel(passkey.createdAt)} に作成したパスキーを削除">削除</button>
        </li>
      {/each}
    </ul>
  {/if}
  <button type="button" class="btn" onclick={addPasskey}>パスキーを追加</button>
  {#if passkeyNotice}
    <p class="notice" role="status">{passkeyNotice}</p>
  {/if}
  {#if passkeyError}
    <p role="alert" class="error">{passkeyError}</p>
  {/if}
</section>

<!-- 外部のアプリ（Claude などの MCP のクライアント）への許可. 一覧と解除だけ（接続はアプリから始める） -->
<section aria-labelledby="apps-title">
  <h3 id="apps-title">APPS</h3>
  {#if !appsLoaded}
    <p class="status">読み込んでいます…</p>
  {:else if apps.length === 0}
    <p class="status">接続中のアプリはありません。</p>
  {:else}
    <ul class="items">
      {#each apps as app (app.clientId)}
        <li>
          <span class="item-name">{connectedAppLabel(app)}</span>
          <small>{new Date(app.lastUsedAt ?? app.consentedAt).toLocaleDateString("ja-JP")}</small>
          <button type="button" class="btn small" onclick={() => revokeApp(app)} aria-label="{connectedAppLabel(app)} の接続を解除">解除</button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if appError}
    <p role="alert" class="error">{appError}</p>
  {/if}
</section>

<!-- 普段使う操作と分けるため、間隔を空けて一番下に置く -->
<div class="account">
  <button type="button" class="btn logout" onclick={signOut}>ログアウト</button>
  <button type="button" class="delete-account" onclick={deleteAccount} disabled={deleting}>
    {deleting ? "削除しています…" : "アカウントを削除"}
  </button>
  {#if accountError}
    <p role="alert" class="error">{accountError}</p>
  {/if}
</div>

<ConfirmDialog bind:this={confirmDialog} />

<style>
  /* 色とフォントは、トップ（pages/index.svelte）の変数（--ink・--bg・--accent・--pixel）を使う */
  section {
    margin: 0;
  }

  /* 見出しのあるセクションの間は、間隔を広めに取る */
  section + section {
    padding-top: 28px;
  }

  h3 {
    margin: 0 0 10px;
    font: 11px/1.4 var(--pixel);
    color: var(--accent);
  }

  .profile {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 10px;
  }

  .who {
    flex: 1;
    min-width: 0;
  }

  .edit {
    flex: none;
    align-self: flex-start;
  }

  /* プロフィールの編集 */
  .avatar-edit {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .avatar-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .file {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }

  label.btn {
    display: inline-flex;
    align-items: center;
  }

  label.btn.disabled {
    opacity: 0.5;
    cursor: default;
  }

  .profile-form {
    display: grid;
    gap: 6px;
    margin-top: 12px;
  }

  .field {
    display: grid;
    gap: 4px;
    font-size: 12px;
  }

  .profile-form input[type="text"] {
    width: 100%;
    min-height: 38px;
    padding: 0 10px;
    font: 15px/1 "DotGothic16", sans-serif;
    color: var(--ink);
    background: #000;
    border: 2px solid var(--ink);
  }

  .profile-form input[aria-invalid="true"] {
    border-color: #ff8a8a;
  }

  .color-row {
    display: flex;
    gap: 8px;
  }

  .color-row input[type="color"] {
    flex: none;
    width: 44px;
    height: 38px;
    padding: 2px;
    background: #000;
    border: 2px solid var(--ink);
    cursor: pointer;
  }

  .color-row input[type="text"] {
    font-family: ui-monospace, Menlo, monospace;
    font-size: 14px;
  }

  .form-actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
  }

  .name {
    margin: 0;
    font-size: 17px;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .code {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 12px;
    opacity: 0.8;
  }

  .swatch {
    flex: none;
    width: 11px;
    height: 11px;
    border: 1px solid var(--ink);
  }


  .status {
    margin: 0 0 10px;
    font-size: 12px;
    opacity: 0.8;
  }

  .items {
    list-style: none;
    margin: 12px 0 10px;
    padding: 0;
  }

  .items li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 0;
    border-bottom: 1px dashed rgb(216 210 200 / 0.35);
  }

  .item-name {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .items small {
    font-size: 11px;
    opacity: 0.75;
  }

  /* トップの LOGIN・ABOUT と同じ、四角いボタン */
  .btn {
    min-height: 40px;
    padding: 0 16px;
    font: inherit;
    font-size: 13px;
    color: var(--ink);
    background: var(--bg);
    border: 2px solid var(--ink);
    box-shadow: 2px 2px 0 #000;
    cursor: pointer;
  }

  .btn:hover {
    background: var(--ink);
    color: var(--bg);
  }

  .btn:active {
    transform: translate(2px, 2px);
    box-shadow: none;
  }

  .btn.small {
    min-height: 32px;
    padding: 0 10px;
    font-size: 12px;
  }

  .account {
    display: grid;
    gap: 4px;
    margin-top: 24px;
  }

  .logout {
    color: #ff9a9a;
    border-color: #ff9a9a;
  }

  .logout:hover {
    background: #ff9a9a;
    color: var(--bg);
  }

  .delete-account {
    justify-self: center;
    min-height: 40px;
    padding: 0 12px;
    border: 0;
    background: none;
    color: #ff9a9a;
    font: inherit;
    font-size: 12px;
    text-decoration: underline;
    cursor: pointer;
  }

  .delete-account:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .remaining {
    margin-left: 10px;
    font-size: 11px;
    opacity: 0.75;
  }

  .issued {
    margin: 12px 0 0;
  }

  .url {
    width: 100%;
    min-height: 38px;
    padding: 0 10px;
    font: 12px/1 ui-monospace, Menlo, monospace;
    color: var(--ink);
    background: #000;
    border: 2px solid var(--ink);
  }

  .issued-actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
  }

  .muted {
    opacity: 0.6;
  }

  .btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .btn:disabled:hover {
    background: var(--bg);
    color: var(--ink);
  }

  .notice,
  .error {
    margin: 8px 0 0;
    font-size: 12px;
  }

  .error {
    color: #ffb3b3;
  }
</style>
