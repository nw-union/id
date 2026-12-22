<script lang="ts">
  import { authClient, isPasskeyCancelled } from "../../src/lib/client/auth-client";
  import { knownScopes, MCP_SERVICES, REQUIRED_SCOPES, requestedServices, SCOPE_LABELS, WRITE_SCOPES } from "../../src/lib/client/oauth-scopes";
  import type { Props } from "./consent.server";

  let { clientName, clientUri, known, redirectHost, scopes, fresh }: Props = $props();

  // 出すのは知っているスコープだけ。書き込みは、要求されていても既定でチェックを外す（必要な人だけが付ける）
  const shown = knownScopes(scopes);
  let checked = $state<Record<string, boolean>>(
    Object.fromEntries(shown.map((s) => [s, !WRITE_SCOPES.has(s)])),
  );
  const selected = $derived(shown.filter((s) => checked[s]));
  // どれかのサービスの read があれば許可できる（read は外せないので、要求されていれば選ばれている）
  const services = requestedServices(shown);
  const canAccept = $derived(MCP_SERVICES.some((s) => selected.includes(s.read)));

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

<h1>CONNECT APP</h1>

{#if !known}
  <p role="alert" class="error">このアプリは登録されていません。アプリからもう一度接続し直してください。</p>
{:else}
  <p class="lead">
    <strong>「{clientName ?? "名前のないアプリ"}」</strong>を名乗るアプリが、あなたとして {services.length > 0 ? services.join("・") : "NWU のサービス"} を使う許可を求めています。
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
          disabled={REQUIRED_SCOPES.has(scope)}
        />
        <span>{SCOPE_LABELS[scope]}</span>
      </label>
    {/each}
  </fieldset>
  <p class="note">読んだ内容（動画の情報・日記など）は、このアプリの事業者（AI のサービスなど）に送られます。</p>

  {#if error}
    <p role="alert" class="error">{error}</p>
  {/if}

  {#if fresh}
    <div class="actions">
      <button type="button" class="btn primary" onclick={() => decide(true)} disabled={pending !== null || !canAccept} aria-busy={pending === "accept"}>
        {pending === "accept" ? "許可しています…" : "▶ 許可する"}
      </button>
      <button type="button" class="btn" onclick={() => decide(false)} disabled={pending !== null} aria-busy={pending === "deny"}>
        {pending === "deny" ? "断っています…" : "許可しない"}
      </button>
    </div>
  {:else}
    <p class="note">許可する前に、パスキーで本人確認をしてください。</p>
    <div class="actions">
      <button type="button" class="btn primary" onclick={reauthenticate} disabled={pending !== null} aria-busy={pending === "reauth"}>
        {pending === "reauth" ? "確認しています…" : "▶ パスキーで本人確認"}
      </button>
      <button type="button" class="btn" onclick={() => decide(false)} disabled={pending !== null}>
        許可しない
      </button>
    </div>
  {/if}
{/if}

<style>
  /* 色とフォントは 共通レイアウト（pages/layout.svelte）の変数（--ink・--bg・--accent・--pixel）を使う */
  .lead {
    overflow-wrap: anywhere;
  }

  .lead strong {
    color: var(--accent);
    font-weight: normal;
  }

  .meta {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 2px 12px;
    margin: 0 0 14px;
    padding: 8px 10px;
    font-size: 12px;
    line-height: 1.6;
    border: 2px dashed rgb(216 210 200 / 0.45);
  }

  .meta dt {
    opacity: 0.8;
  }

  .meta dd {
    margin: 0;
    overflow-wrap: anywhere;
  }

  fieldset {
    display: grid;
    gap: 2px;
    margin: 0 0 14px;
    padding: 6px 12px 8px;
    border: 2px solid var(--ink);
  }

  legend {
    padding: 0 6px;
    font: 10px/1.4 var(--pixel);
    color: var(--accent);
  }

  .scope {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    font: inherit;
    cursor: pointer;
  }

  /* ドット絵ふうの四角いチェックボックス */
  .scope input {
    appearance: none;
    flex: none;
    display: grid;
    place-content: center;
    width: 18px;
    height: 18px;
    margin: 0;
    background: #000;
    border: 2px solid var(--ink);
    cursor: pointer;
  }

  .scope input::before {
    content: "";
    width: 8px;
    height: 8px;
    background: var(--accent);
    transform: scale(0);
  }

  .scope input:checked::before {
    transform: scale(1);
  }

  .scope input:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .actions {
    display: grid;
    gap: 10px;
  }
</style>
