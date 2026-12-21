<script module lang="ts">
// ログイン前後の画面は共通レイアウトを使わない
export const layout = false;
</script>

<script lang="ts">
  import AuthShell from "../src/lib/components/AuthShell.svelte";
  import { authClient, isPasskeyCancelled } from "../src/lib/client/auth-client";
  import type { Props } from "./migrate.server";

  let { code }: Props = $props();

  let error = $state("");
  let pending = $state(false);
  let done = $state(false);

  // 1. 移行コードで net にログインする（soko に確かめてもらう）。2. この端末で net のパスキーを作る
  async function start() {
    error = "";
    pending = true;
    try {
      const res = await fetch("/api/auth/migrate/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        error = body?.message ?? "移行できませんでした。時間をおいて、もう一度お試しください";
        return;
      }
      const added = await authClient.passkey.addPasskey({ name: "soko から移行" });
      if (added?.error) {
        if (isPasskeyCancelled(added.error)) {
          error = "パスキーを作るのをやめました。もう一度「パスキーを作る」を押してください";
          return;
        }
        error = "パスキーを作れませんでした。もう一度お試しください";
        return;
      }
      done = true;
    } finally {
      pending = false;
    }
  }
</script>

<AuthShell>
  <main class="card glass">
    <h1>soko から net へ</h1>
    {#if done}
      <p class="lead">パスキーを作りました。これからは、このパスキーで soko にログインします。</p>
      <a class="btn primary" href="/account">アカウントを確かめる</a>
    {:else if !code}
      <p role="alert" class="error">移行のリンクが正しくありません。soko から「net に移る」をもう一度押してください。</p>
    {:else}
      <p class="lead">
        NWU のアカウントは net に移りました。今のパスキー（soko のもの）は net では使えないので、この端末で net のパスキーを作ってください。
      </p>
      <ol class="steps">
        <li>soko に確認して、あなたのアカウントでログインします</li>
        <li>この端末で、net のパスキーを作ります</li>
      </ol>
      {#if error}
        <p role="alert" class="error">{error}</p>
      {/if}
      <button type="button" class="btn primary" onclick={start} disabled={pending}>
        {pending ? "確認しています…" : "パスキーを作る"}
      </button>
    {/if}
  </main>
</AuthShell>

<style>
  .steps {
    margin: 0;
    padding-left: 1.3rem;
    display: grid;
    gap: 0.3rem;
    font: 400 0.88rem/1.6 system-ui, sans-serif;
    opacity: 0.9;
  }
</style>
