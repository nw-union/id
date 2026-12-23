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
          error = "パスキーでログインできませんでした。もう一度「ログイン」を押してください";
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
  <button type="button" class="glass login" onclick={signIn} disabled={pending} aria-busy={pending}>
    <!-- パスキーのアイコン（人と鍵） -->
    <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
      <circle cx="9" cy="7" r="4" />
      <path d="M9 12.8c-4 0-7 2.2-7 5.2V20h11.6v-5.9A9.6 9.6 0 0 0 9 12.8Z" />
      <path
        fill-rule="evenodd"
        d="M18.4 8.6a3.7 3.7 0 0 0-1.5 7.1v4.7l1.5 1.6 2.3-2.3-1.4-1.4 1.4-1.4-1-1.2a3.7 3.7 0 0 0-1.3-7.1Zm0 2.2a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Z"
      />
    </svg>
    {pending ? "確認しています…" : "ログイン"}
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

  /* ガラスのボタン。暗い背景でも押せると分かるよう、板（.glass）より明るくして、浮いて見せる */
  .login {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    width: 100%;
    min-height: 58px;
    padding: 0 24px;
    font: inherit;
    font-size: 17px;
    font-weight: 600;
    background: linear-gradient(180deg, rgb(255 255 255 / 0.3), rgb(255 255 255 / 0.14));
    border-radius: 999px;
    box-shadow:
      inset 0 1px 1px rgb(255 255 255 / 0.45),
      inset 0 -10px 18px rgb(255 255 255 / 0.07),
      0 12px 32px rgb(0 0 0 / 0.45);
    cursor: pointer;
    transition: transform 0.15s;
  }

  .login:hover {
    background: linear-gradient(180deg, rgb(255 255 255 / 0.38), rgb(255 255 255 / 0.22));
  }

  .login:active {
    transform: scale(0.97);
  }

  .login:disabled {
    opacity: 0.6;
    cursor: default;
    transform: none;
  }

  /* 透明度を下げる設定の人には、透けないボタンにする */
  @media (prefers-reduced-transparency: reduce) {
    .login {
      background: #4a4d57;
    }

    .login:hover {
      background: #5a5e69;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .login {
      transition: none;
    }
  }

  p {
    margin: 12px 0 0;
    text-align: center;
  }
</style>
