<script module lang="ts">
// ログイン前後の画面は共通レイアウト（ヘッダー付き）を使わない
export const layout = false;
</script>

<script lang="ts">
  import { useRouter, useShared } from "@void/svelte";
  import AuthShell from "../src/lib/components/AuthShell.svelte";
  import { authClient, isPasskeyCancelled } from "../src/lib/client/auth-client";
  import { GUEST_NAME, NAME_MAX } from "../domain/Member/rule.ts";
  import type { Props } from "./welcome.server";

  let { returnTo }: Props = $props();

  const router = useRouter();
  const user = useShared().auth.user;
  if (!user) throw new Error("ログインしていません");

  // 仮の名前は出さず、空欄から入力してもらう。パスキーの作成をやめて戻ったときは、保存した名前を出す
  let name = $state(user.name === GUEST_NAME ? "" : user.name);
  let error = $state("");
  let pending = $state(false);

  // 名前を保存してから、この端末でパスキーを作る。パスキーがログインの唯一の手段なので、作るまでアプリには入れない
  // （middleware/01.auth.ts がここへ戻す）
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    error = "";
    pending = true;
    try {
      const saved = await authClient.updateUser({ name: name.trim() });
      if (saved.error) {
        error = "名前を保存できませんでした。もう一度お試しください";
        return;
      }
      const added = await authClient.passkey.addPasskey({ name: "最初のパスキー" });
      if (added?.error) {
        // 本人がパスキーの画面を閉じたときは、何も出さない
        if (isPasskeyCancelled(added.error)) return;
        // 登録から時間が経つと（auth.ts の FRESH_AGE_SECONDS）、パスキーを作れなくなる
        error =
          added.error.code === "SESSION_NOT_FRESH"
            ? "登録から時間が経ったため、パスキーを作れません。招待してくれたメンバーに、新しい招待コードをもらってください"
            : "パスキーを作れませんでした。もう一度お試しください";
        return;
      }
      // サービス（soko など）のログインの途中で来たなら、その続き（認可）へ戻る
      if (returnTo) {
        window.location.href = returnTo;
        return;
      }
      router.visit("/account", { replace: true });
    } finally {
      pending = false;
    }
  }
</script>

<AuthShell>
  <main class="card glass">
    <h1>ようこそ</h1>
    <p class="lead">NWU で呼ばれたい名前を決めて、この端末でパスキーを作ります。</p>

    <form onsubmit={submit}>
      <div class="field">
        <label for="name">名前</label>
        <input id="name" bind:value={name} maxlength={NAME_MAX} required autocomplete="nickname" />
      </div>
      {#if error}
        <p role="alert" class="error">{error}</p>
      {/if}
      <button type="submit" class="btn primary" disabled={pending || !name.trim()}>
        {pending ? "設定しています…" : "パスキーを作って始める"}
      </button>
      <p class="note">次からは、パスキー（指紋・顔認証など）でログインします。名前とアイコンは、あとから変えられます。</p>
    </form>
  </main>
</AuthShell>

<style>
  form {
    display: grid;
    gap: 0.8rem;
  }
</style>
