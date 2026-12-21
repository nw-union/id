<script lang="ts">
  import type { Props } from "./clients.server";

  let { enabled, sokoOrigin }: Props = $props();

  let token = $state("");
  let name = $state("soko");
  let redirectUri = $state(sokoOrigin ? `${sokoOrigin}/auth/callback` : "");
  let logoutUri = $state(sokoOrigin ? `${sokoOrigin}/` : "");
  let eventsUri = $state(sokoOrigin ? `${sokoOrigin}/api/net/events` : "");

  let pending = $state(false);
  let error = $state("");
  let created = $state<{ client_id: string; client_secret?: string } | null>(null);

  async function register(e: SubmitEvent) {
    e.preventDefault();
    error = "";
    pending = true;
    try {
      const res = await fetch("/api/admin/clients", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_name: name,
          redirect_uris: [redirectUri],
          post_logout_redirect_uris: logoutUri ? [logoutUri] : [],
          events_uri: eventsUri || null,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | ({ client_id: string; client_secret?: string } & { message?: string })
        | null;
      if (!res.ok || !body?.client_id) {
        error = body?.message ?? `登録できませんでした（${res.status}）`;
        return;
      }
      created = { client_id: body.client_id, client_secret: body.client_secret };
      token = "";
    } finally {
      pending = false;
    }
  }
</script>

<section class="card glass">
  <h1>サービスの登録</h1>
  {#if !enabled}
    <p class="lead">この環境では使えません（ADMIN_TOKEN か ADMIN_USER_IDS が設定されていません）。</p>
  {:else if created}
    <p class="lead">登録しました。<strong>client_secret はこの画面でしか見られません</strong>。サービスの環境変数に入れてください。</p>
    <dl>
      <dt>client_id</dt>
      <dd><code>{created.client_id}</code></dd>
      <dt>client_secret</dt>
      <dd><code>{created.client_secret ?? "（なし）"}</code></dd>
    </dl>
    <a class="btn" href="/account">アカウントへ戻る</a>
  {:else}
    <p class="lead">NWU のサービス（soko など）を、net でログインするクライアントとして登録します。同意画面は出ません。管理者のアカウントで、パスキーでログインし直してから 10 分以内に登録してください。</p>
    <form onsubmit={register}>
      <label class="field"><span>ADMIN_TOKEN</span><input type="password" bind:value={token} required autocomplete="off" /></label>
      <label class="field"><span>名前</span><input bind:value={name} required /></label>
      <label class="field"><span>リダイレクト先（コールバック）</span><input type="url" bind:value={redirectUri} required /></label>
      <label class="field"><span>ログアウト後の戻り先</span><input type="url" bind:value={logoutUri} /></label>
      <label class="field"><span>イベントの送り先（退会を知らせる）</span><input type="url" bind:value={eventsUri} /></label>
      {#if error}
        <p role="alert" class="error">{error}</p>
      {/if}
      <button type="submit" class="btn primary" disabled={pending}>{pending ? "登録しています…" : "登録する"}</button>
    </form>
  {/if}
</section>

<style>
  form {
    display: grid;
    gap: 0.9rem;
  }

  dl {
    margin: 0;
    display: grid;
    gap: 0.3rem;
  }

  dt {
    font: 600 0.82rem/1.2 system-ui, sans-serif;
    opacity: 0.85;
  }

  dd {
    margin: 0 0 0.6rem;
    word-break: break-all;
  }

  code {
    font: 500 0.9rem/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  }
</style>
