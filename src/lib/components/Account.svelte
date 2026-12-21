<script lang="ts">
import { useShared } from "@void/svelte";

// net のアカウントのページ（pages/account.svelte）の中身。net のページでしかできないもの（パスキーの追加・削除、退会）だけを置く。
// プロフィール・招待コード・接続中のアプリは soko の画面から net のアカウントの API（/api/account/*）で扱う（docs/design/split-from-soko.md の 7.5）

let { sokoUrl }: { sokoUrl: string | null } = $props();

import { onMount } from "svelte";
import { authClient, isPasskeyCancelled } from "../client/auth-client";
import Avatar from "./Avatar.svelte";
import ConfirmDialog from "./ConfirmDialog.svelte";

// アプリのページはログイン必須（middleware/01.auth.ts）なので、user は必ずある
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
	// net のセッションを消すと、この端末でログインした自社のサービス（soko など）も、次の更新でログアウトになる（auth.ts）
	await authClient.signOut();
	window.location.href = "/";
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
	const result = await authClient.passkey.addPasskey({
		name: `パスキー ${passkeys.length + 1}`,
	});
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

// ---- アカウントの削除 ----
let accountError = $state("");
let deleting = $state(false);

async function deleteAccount() {
	accountError = "";
	const ok = await confirmDialog?.ask({
		title: "アカウントを削除しますか？",
		message:
			"プロフィール、パスキー、未使用の招待コードが削除され、元に戻せません。soko などのサービスからもログアウトします。続けると、本人確認のためにパスキーを使います。",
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
// パスキーの一覧を、画面を開いたときに読み込む
onMount(() => {
	loadPasskeys();
});
</script>

<div class="grid">
  <!-- アイコン・名前・イメージカラー。変更は soko のアカウントの画面から（net のアカウントの API を呼ぶ） -->
  <section class="tile wide profile" aria-label="プロフィール">
    <Avatar name={user.name} color={user.color} image={user.image} size={4.5} />
    <div class="who">
      <p class="name">{user.name}</p>
      <p class="code"><span class="swatch" style:background={user.color} aria-hidden="true"></span>イメージカラー</p>
    </div>
  </section>
  {#if sokoUrl}
    <p class="wide hint">名前・イメージカラー・アイコン、招待コード、接続中のアプリは <a href={sokoUrl}>soko</a> のアカウントの画面で変えられます。</p>
  {/if}

  <!-- net でログインするサービス -->
  {#if sokoUrl}
    <section class="tile wide" aria-labelledby="services-title">
      <h2 id="services-title">サービス</h2>
      <ul class="services">
        <li>
          <a class="service" href={sokoUrl}>
            <span class="service-name">soko</span>
            <span class="service-desc">NWU の動画を見る</span>
            <svg class="service-go" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </a>
        </li>
      </ul>
    </section>
  {/if}

  <!-- パスキーは追加・削除できる -->
  <section class="tile wide" aria-labelledby="passkeys-title">
    <h2 id="passkeys-title">パスキー</h2>
    {#if !passkeysLoaded}
      <p class="status">読み込んでいます…</p>
    {:else}
      <ul class="items">
        {#each passkeys as passkey (passkey.id)}
          <li>
            <span class="item-name">{passkey.name ?? "(名前なし)"}</span>
            <small>{new Date(passkey.createdAt).toLocaleDateString("ja-JP")}</small>
            <button type="button" class="btn small" onclick={() => deletePasskey(passkey.id)} aria-label="{passkey.name ?? 'パスキー'} を削除">削除</button>
          </li>
        {/each}
      </ul>
    {/if}
    <button type="button" class="btn" onclick={addPasskey}>パスキーを追加</button>
    {#if passkeyNotice}
      <p class="copied" role="status">{passkeyNotice}</p>
    {/if}
    {#if passkeyError}
      <p role="alert" class="error">{passkeyError}</p>
    {/if}
  </section>

  <!-- 普段使う操作と分けるため、間隔を空けて一番下に置く -->
  <div class="wide account">
    <button type="button" class="tile btn logout" onclick={signOut}>ログアウト</button>
    <button type="button" class="delete-account" onclick={deleteAccount} disabled={deleting}>
      {deleting ? "削除しています…" : "アカウントを削除"}
    </button>
    {#if accountError}
      <p role="alert" class="error">{accountError}</p>
    {/if}
  </div>
</div>

<ConfirmDialog bind:this={confirmDialog} />

<style>
  .grid {
    width: min(100%, 800px);
    margin: 0 auto;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.9rem;
  }

  .wide {
    grid-column: 1 / -1;
  }

  .tile {
    margin: 0;
    padding: 1rem 1.1rem;
    border-radius: 1.1rem;
    min-width: 0;
    /* 背景より一段明るくして、階層を見せる */
    background: rgb(255 255 255 / 0.07);
    border: 1px solid rgb(255 255 255 / 0.08);
  }

  /* net でログインするサービスの一覧 */
  .services {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.5rem;
  }

  .service {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 0.8rem;
    min-height: 52px;
    padding: 0.6rem 0.9rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: 0.9rem;
    background: rgb(255 255 255 / 0.06);
    color: #fff;
    text-decoration: none;
    transition: background 160ms;
    -webkit-tap-highlight-color: transparent;
  }

  .service:active {
    background: rgb(255 255 255 / 0.14);
  }

  @media (hover: hover) {
    .service:hover {
      background: rgb(255 255 255 / 0.12);
    }
  }

  .service:focus-visible {
    outline: 2px solid rgb(255 255 255 / 0.8);
    outline-offset: 2px;
  }

  .service-name {
    font: 700 1rem/1.2 system-ui, sans-serif;
  }

  .service-desc {
    font: 400 0.85rem/1.4 system-ui, sans-serif;
    opacity: 0.8;
  }

  .service-go {
    opacity: 0.7;
  }

  /* セクションの見出し。本文より小さく薄くならないようにする */
  h2 {
    margin: 0 0 0.5rem;
    font: 600 0.9rem/1.3 system-ui, sans-serif;
    letter-spacing: 0.02em;
    opacity: 0.85;
  }

  .profile {
    position: relative;
    display: flex;
    align-items: center;
    gap: 1rem;
  }

  .who {
    min-width: 0;
  }

  .name {
    margin: 0;
    font: 700 1.25rem/1.25 system-ui, sans-serif;
    overflow-wrap: anywhere;
  }

  /* イメージカラーのカラーコード */
  .swatch {
    flex: none;
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.5);
  }

  .code {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0.2rem 0 0;
    font: 500 0.8rem/1.3 system-ui, sans-serif;
    opacity: 0.8;
  }

  /* プロフィールなどを変える場所の案内 */
  .hint {
    margin: -0.3rem 0 0;
    padding: 0 0.3rem;
    font: 400 0.85rem/1.6 system-ui, sans-serif;
    opacity: 0.85;
  }

  .hint a {
    color: #fff;
    font-weight: 600;
  }

  .status {
    margin: 0 0 0.8rem;
    font: 400 0.85rem/1.5 system-ui, sans-serif;
    opacity: 0.8;
  }

  .items {
    list-style: none;
    margin: 0 0 0.8rem;
    padding: 0;
    display: grid;
    gap: 0.25rem;
  }

  .items li {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.25rem 0.2rem;
    border-bottom: 1px solid rgb(255 255 255 / 0.12);
  }

  .item-name {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: 600;
  }

  .items small {
    opacity: 0.8;
  }

  /* ガラスのボタン。タップできる高さは 44pt 以上（HIG） */
  .btn {
    min-height: 44px;
    padding: 0.55rem 1rem;
    border: 1px solid rgb(255 255 255 / 0.3);
    border-radius: 999px;
    background: rgb(255 255 255 / 0.12);
    color: #fff;
    font: 600 0.9rem/1.2 system-ui, sans-serif;
    cursor: pointer;
  }

  .btn.small {
    min-width: 44px;
    padding: 0.35rem 0.85rem;
    font-size: 0.85rem;
  }

  .btn:active:not(:disabled) {
    background: rgb(255 255 255 / 0.22);
  }

  .btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  /* ログアウトとアカウント削除。上のセクションから間隔を空ける */
  .account {
    display: grid;
    gap: 0.4rem;
    margin-top: 1rem;
  }

  .logout:active:not(:disabled) {
    background: rgb(255 255 255 / 0.14);
  }

  .logout {
    padding: 0.9rem;
    color: #ff9a9a;
    border-radius: 1.1rem;
    background: rgb(255 255 255 / 0.07);
    border-color: rgb(255 255 255 / 0.08);
  }

  .delete-account {
    justify-self: center;
    min-height: 44px;
    padding: 0 1rem;
    border: 0;
    background: none;
    color: #ff9a9a;
    font: 500 0.85rem/1.2 system-ui, sans-serif;
    text-shadow: 0 1px 6px rgb(0 0 0 / 0.6);
    cursor: pointer;
  }

  .delete-account:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .copied {
    min-height: 1.3em;
    margin: 0.4rem 0 0;
    font: 500 0.85rem/1.5 system-ui, sans-serif;
  }

  .error {
    margin: 0.6rem 0 0;
    color: #ffb3b3;
    font: 500 0.85rem/1.5 system-ui, sans-serif;
  }

  /* 「コントラストを上げる」設定のときは、薄い文字を白にする */
  @media (prefers-contrast: more) {
    .tile,
    .logout {
      border-color: rgb(255 255 255 / 0.4);
    }

    h2,
    .code,
    .status,
    .items small,
    .hint {
      opacity: 1;
    }
  }
</style>
