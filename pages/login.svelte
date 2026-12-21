<script module lang="ts">
// ログイン前後の画面は共通レイアウト（ヘッダー付き）を使わない
export const layout = false;
</script>

<script lang="ts">
  import { authClient, isPasskeyCancelled } from "../src/lib/client/auth-client";
  import { isOAuthFlow } from "../src/lib/client/oauth-query";
  import PixelScreen from "../src/lib/components/PixelScreen.svelte";

  let signInError = $state("");
  let pending = $state(false);

  async function signIn() {
    signInError = "";
    pending = true;
    try {
      const result = await authClient.signIn.passkey();
      if (result.error) {
        // 本人がパスキーの画面を閉じたときは、何も出さない
        if (!isPasskeyCancelled(result.error))
          signInError = "パスキーでログインできませんでした。もう一度「パスキーでログイン」を押してください";
        return;
      }
      // 外部のアプリ（MCP のクライアント）の認可の途中なら、サーバーが返した続きの画面（同意画面など）へ
      // better-auth のクライアントが移動する。ここでは何もしない
      if (isOAuthFlow(window.location.search)) return;
      // トップのアカウントのポップアップへ（ログインした人の情報で描き直すため、読み込み直す）
      window.location.replace("/#account");
    } finally {
      pending = false;
    }
  }
</script>

<PixelScreen>
  <h1>LOGIN</h1>
  <p>NWU のサービスにはこのアカウントでログインします。</p>

  <section>
    <button type="button" class="btn primary" onclick={signIn} disabled={pending} aria-busy={pending}>
      {pending ? "かくにんしています…" : "▶ パスキーでログイン"}
    </button>
    {#if signInError}
      <p role="alert" class="error">{signInError}</p>
    {/if}
    <p class="note">はじめての人は、メンバーから届いた招待リンクを開いてください。</p>
  </section>
</PixelScreen>

<style>
  section {
    display: grid;
    gap: 8px;
  }
  section p {
    margin: 0;
  }
</style>
