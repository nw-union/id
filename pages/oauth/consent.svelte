<script module lang="ts">
// ログイン前後の画面と同じく、共通レイアウト（ヘッダー付き）を使わない
export const layout = false;
</script>

<script lang="ts">
  import AuthShell from "../../src/lib/components/AuthShell.svelte";
  import { authClient, isPasskeyCancelled } from "../../src/lib/client/auth-client";
  import { knownScopes, SCOPE_LABELS, WRITE_SCOPES } from "../../src/lib/client/oauth-scopes";
  import type { Props } from "./consent.server";

  let { clientName, clientUri, known, redirectHost, scopes, fresh }: Props = $props();

  // 出すのは知っているスコープだけ。書き込みは、要求されていても既定でチェックを外す（必要な人だけが付ける）
  const shown = knownScopes(scopes);
  let checked = $state<Record<string, boolean>>(
    Object.fromEntries(shown.map((s) => [s, !WRITE_SCOPES.has(s)])),
  );
  const selected = $derived(shown.filter((s) => checked[s]));
  const canAccept = $derived(selected.includes("videos:read"));

  let error = $state("");
  let pending = $state<"accept" | "deny" | "reauth" | null>(null);

  // 許可・拒否の後は、サーバーが返した続き（アプリへのリダイレクト）へ better-auth のクライアントが移動する
  async function decide(accept: boolean) {
    error = "";
    pending = accept ? "accept" : "deny";
    try {
      const res = await authClient.$fetch("/oauth2/consent", {
        method: "POST",
        body: { accept, ...(accept ? { scope: selected.join(" ") } : {}) },
      });
      if (res.error) {
        error =
          res.error.code === "SESSION_NOT_FRESH"
            ? "時間が経ったため許可できません。もう一度パスキーで本人確認してください"
            : "処理できませんでした。アプリからもう一度接続し直してください";
        if (res.error.code === "SESSION_NOT_FRESH") fresh = false;
      }
    } finally {
      pending = null;
    }
  }

  // ログインし直す。サーバーは認可を続きから進め、この画面を新しい署名で開き直す
  async function reauthenticate() {
    error = "";
    pending = "reauth";
    try {
      const result = await authClient.signIn.passkey();
      if (result.error && !isPasskeyCancelled(result.error))
        error = "本人確認ができませんでした。もう一度お試しください";
    } finally {
      pending = null;
    }
  }
</script>

<AuthShell width="26rem">
  <main class="card glass">
    <h1>アプリの接続</h1>

    {#if !known}
      <p role="alert" class="error">このアプリは登録されていません。アプリからもう一度接続し直してください。</p>
    {:else}
      <p class="lead">
        <strong>「{clientName ?? "名前のないアプリ"}」</strong>を名乗るアプリが、あなたとして soko を使う許可を求めています。
      </p>
      <dl class="meta">
        {#if clientUri}
          <dt>アプリの URL</dt><dd>{clientUri}</dd>
        {/if}
        <dt>許可の送り先</dt><dd>{redirectHost ?? "不明"}</dd>
      </dl>
      <p class="note">名前はアプリが自分で名乗ったものです。自分で接続を始めたアプリでなければ、許可しないでください。</p>

      <fieldset>
        <legend>許可すること</legend>
        {#each shown as scope (scope)}
          <label class="scope">
            <input
              type="checkbox"
              bind:checked={checked[scope]}
              disabled={scope === "videos:read" || scope === "offline_access"}
            />
            <span>{SCOPE_LABELS[scope]}</span>
          </label>
        {/each}
      </fieldset>
      <p class="note">動画の情報は、このアプリの事業者（AI のサービスなど）に送られます。</p>

      {#if error}
        <p role="alert" class="error">{error}</p>
      {/if}

      {#if fresh}
        <div class="actions">
          <button type="button" class="btn primary" onclick={() => decide(true)} disabled={pending !== null || !canAccept}>
            {pending === "accept" ? "許可しています…" : "許可する"}
          </button>
          <button type="button" class="btn" onclick={() => decide(false)} disabled={pending !== null}>
            {pending === "deny" ? "断っています…" : "許可しない"}
          </button>
        </div>
      {:else}
        <p class="note">許可する前に、パスキーで本人確認をしてください。</p>
        <div class="actions">
          <button type="button" class="btn primary" onclick={reauthenticate} disabled={pending !== null}>
            {pending === "reauth" ? "確認しています…" : "パスキーで本人確認"}
          </button>
          <button type="button" class="btn" onclick={() => decide(false)} disabled={pending !== null}>
            許可しない
          </button>
        </div>
      {/if}
    {/if}
  </main>
</AuthShell>

<style>
  .lead {
    overflow-wrap: anywhere;
  }

  .meta {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.3rem 0.8rem;
    margin: 0;
    font: 400 0.82rem/1.5 system-ui, sans-serif;
  }

  .meta dt {
    opacity: 0.8;
  }

  .meta dd {
    margin: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  fieldset {
    display: grid;
    gap: 0.3rem;
    margin: 0;
    padding: 0.8rem 0.9rem;
    border: 1px solid rgb(255 255 255 / 0.3);
    border-radius: 0.9rem;
  }

  legend {
    padding: 0 0.3rem;
    font: 600 0.78rem/1 system-ui, sans-serif;
    letter-spacing: 0.04em;
  }

  .scope {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    min-height: 44px;
    font: 400 0.9rem/1.5 system-ui, sans-serif;
  }

  .scope input {
    margin-top: 0.25rem;
    width: 1.1rem;
    height: 1.1rem;
    flex: none;
    accent-color: #9fd3c7;
  }

  .actions {
    display: grid;
    gap: 0.6rem;
  }

  @media (prefers-contrast: more) {
    .meta dt {
      opacity: 1;
    }

    fieldset {
      border-color: #fff;
    }
  }
</style>
