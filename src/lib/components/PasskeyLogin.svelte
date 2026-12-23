<script lang="ts">
  // パスキーでログインするボタン。トップ（ログイン前）と /login で使う
  import { authClient, isPasskeyCancelled } from "../client/auth-client";
  import { isOAuthFlow } from "../client/oauth-query";

  let error = $state("");
  let pending = $state(false);

  async function signIn() {
    error = "";
    pending = true;
    try {
      const result = await authClient.signIn.passkey();
      if (result.error) {
        // 本人がパスキーの画面を閉じたときは、何も出さない
        if (!isPasskeyCancelled(result.error))
          error = "パスキーでログインできませんでした。もう一度「パスキーでログイン」を押してください";
        return;
      }
      // 外部のアプリ（MCP のクライアント）の認可の途中なら、サーバーが返した続きの画面（同意画面など）へ
      // better-auth のクライアントが移動する。ここでは何もしない
      if (isOAuthFlow(window.location.search)) return;
      // トップのアカウントの画面へ（ログインした人の情報で描き直すため、読み込み直す）。
      // /#account にいるときは / へ移っても読み込み直されないので、先に # を消す
      history.replaceState(null, "", "/");
      window.location.reload();
    } finally {
      pending = false;
    }
  }
</script>

<div>
  <button type="button" class="btn primary wide" onclick={signIn} disabled={pending} aria-busy={pending}>
    {pending ? "確認しています…" : "パスキーでログイン"}
  </button>
  {#if error}
    <p role="alert" class="error">{error}</p>
  {/if}
</div>

<style>
  div {
    width: min(100%, 300px);
    margin-inline: auto;
  }

  p {
    margin: 12px 0 0;
    text-align: center;
  }
</style>
