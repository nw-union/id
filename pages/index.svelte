<script module lang="ts">
  // トップは全画面のアニメーションなので、共通レイアウトを使わない
  export const layout = false;
</script>

<script lang="ts">
  import { useShared } from "@void/svelte";
  import { onMount } from "svelte";
  import { authClient, isPasskeyCancelled } from "../src/lib/client/auth-client";
  import Account from "../src/lib/components/Account.svelte";
  import { type Scene, startScene } from "../src/lib/pixel-dog/scene";
  import type { Props } from "./index.server";

  let { services }: Props = $props();

  let canvas: HTMLCanvasElement;
  let about: HTMLDialogElement;
  let account = $state<HTMLDialogElement>();
  let scene: Scene | undefined;

  // ログイン済みなら、LOGIN の代わりに ACCOUNT のボタンを出す
  const user = useShared().auth.user;

  // ACCOUNT: アカウントの情報（パスキー・ログアウト・退会など）をポップアップで出す。
  // 中身は開いている間だけ作る（開くたびにパスキーの一覧を読み込み直す）
  let accountOpen = $state(false);

  function openAccount(event?: MouseEvent) {
    event?.preventDefault();
    accountOpen = true;
    account?.showModal();
  }

  // ログインした直後に、アカウントのポップアップを開いた状態でトップを読み込み直す（ログインした人の情報で描き直すため）。
  // /login・/welcome からも /#account へ来る
  function reloadWithAccount() {
    history.replaceState(null, "", "/#account");
    window.location.reload();
  }

  // LOGIN: このページのまま、パスキーでログインする。
  // soko・外部のアプリからのログインは /login に来るので（auth.ts の loginPage）、ここは関係しない
  let pending = $state(false);
  // うまくいかなかったとき・閉じたときに、ボタンの下に出す（パスキーがない人に、招待リンクから登録することを案内する）
  let loginHint = $state<"cancelled" | "failed" | null>(null);

  async function login(event: MouseEvent) {
    event.preventDefault();
    if (pending) return;
    pending = true;
    loginHint = null;
    try {
      const result = await authClient.signIn.passkey();
      if (result.error) {
        loginHint = isPasskeyCancelled(result.error) ? "cancelled" : "failed";
        return;
      }
      reloadWithAccount();
    } finally {
      pending = false;
    }
  }

  // ボタンはロゴのすぐ下に置く
  let logoBottom = $state(0);

  onMount(() => {
    scene = startScene(canvas, {
      onLogoBottom: (y) => (logoBottom = y),
    });
    if (window.location.hash === "#account") {
      history.replaceState(null, "", "/");
      if (user) openAccount();
    }
    return () => scene?.destroy();
  });

  // ABOUT: 画面の中央に説明を出す（にゅーチャンは動いたまま）
  function openAbout(event: MouseEvent) {
    event.preventDefault();
    about.showModal();
  }

  // ポップアップの枠の外（背景）を押したら閉じる
  function closeOnBackdrop(event: MouseEvent & { currentTarget: HTMLDialogElement }) {
    if (event.target === event.currentTarget) event.currentTarget.close();
  }
</script>

<div class="top">
<canvas
  bind:this={canvas}
  role="img"
  aria-label="ベンチでしゃべる赤い猫のアニメーション"
  onpointerdown={() => scene?.bounce()}
></canvas>

<nav style:top="{logoBottom + 15}px">
  {#if user}
    <a href="#account" onclick={openAccount}>ACCOUNT</a>
  {:else}
    <!-- JavaScript が動かないときは、そのまま /login へ -->
    <a href="/login" onclick={login} aria-busy={pending}>{pending ? "…" : "LOGIN"}</a>
  {/if}
  <a href="#about" onclick={openAbout}>ABOUT</a>
</nav>

{#if loginHint}
  <p class="hint" style:top="{logoBottom + 15 + 37 + 14}px" role="status">
    {#if loginHint === "failed"}
      ログインできませんでした。<br />
    {/if}
    はじめての人は、メンバーから届いた<br />
    招待リンクを開いてください
  </p>
{/if}

<!-- biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは Esc で閉じられる（dialog の標準の動き） -->
<dialog bind:this={about} aria-labelledby="about-title" onclick={closeOnBackdrop}>
  <div class="panel">
    <form method="dialog">
      <button type="submit" class="close" aria-label="閉じる">×</button>
    </form>
    <!-- 開いたときのフォーカスは見出しに置く（指定しないと、最初のボタンの × に当たって枠が出る） -->
    <h2 id="about-title" tabindex="-1" autofocus>What is NWU</h2>
    <div class="body">
      <p>
        NWU（nw-union）は、生活や仕事を持つ人たちが、思考や表現を持ち寄り、消耗せずに続けるための緩やかな共同体である。<br />
        ラップ、文章、映像、コードなどを同列の表現として扱い、完成度や成果、社会的正当性を急がない。
      </p>
      <p>
        NWUは、すでに続いている活動や思考が、いつの間にか「なかったこと」になってしまう感覚に対する、ひとつの抵抗でもある。<br />
        考えや表現を世に出さずに抱え込み、腐らせてしまうことを良しとせず、未完成なままでも置いてみること、出してみることをためらわない。
      </p>
      <p>
        NWUは会社ではない。<br />
        だが、単なる遊びでもない。<br />
        しかし、遊びである。
      </p>
      <p>
        ここでいう遊びとは、軽さや無責任さではなく、<br />
        勝敗や評価から距離を取り、<br />
        意味や価値を自分たちで決め直せる余白を持つことを指す。
      </p>
      <p>
        NWUは、明確なゴールやビジョンを最初から定義しない。<br />
        それらは動き続ける中で輪郭を持つものだと考える。<br />
        起業や収益は目的ではなく、活動を壊さずに続けるために必要になった場合の選択肢＝道具にすぎない。
      </p>
      <p>
        NWUは、誰かの成功や居場所を保証しない。<br />
        ただし、問いを持ち続け、何かを続け、外に置こうとする人に対しては開かれている。<br />
        定義は固定されず、参加する人それぞれの解釈もまた、NWUの一部である。
      </p>
    </div>
  </div>
</dialog>

{#if user}
  <!-- biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは Esc で閉じられる（dialog の標準の動き） -->
  <dialog
    bind:this={account}
    aria-labelledby="account-title"
    onclick={closeOnBackdrop}
    onclose={() => (accountOpen = false)}
  >
    <div class="panel">
      <form method="dialog">
        <button type="submit" class="close" aria-label="閉じる">×</button>
      </form>
      <h2 id="account-title" tabindex="-1" autofocus>NWU ACCOUNT</h2>
      <div class="body">
        {#if accountOpen}
          <Account {services} />
        {/if}
      </div>
    </div>
  </dialog>
{/if}
</div>

<style>
  /* 変数はこのページの中だけで使う（ほかのページの CSS とぶつけない） */
  .top {
    position: fixed;
    inset: 0;
    overflow: hidden;
    background: var(--bg);
    color: var(--ink);
    color-scheme: dark;
    --bg: #1a1a1e;
    --ink: #d8d2c8;
    --accent: #f2d889;
    --pixel: "Press Start 2P", ui-monospace, Menlo, Consolas, monospace;
  }
  .top :global(*) {
    box-sizing: border-box;
  }

  canvas {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    cursor: pointer;
  }

  nav {
    position: fixed;
    inset-inline: 0;
    display: flex;
    justify-content: center;
    gap: 17px;
    pointer-events: none; /* ボタンの間の余白は、下の canvas に押させる */
  }
  nav a {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    min-height: 37px;
    padding: 2px 19px 0;
    font: 11px/1 var(--pixel);
    color: var(--ink);
    background: var(--bg);
    border: 3px solid var(--ink);
    box-shadow: 3px 3px 0 #000;
    text-decoration: none;
  }
  nav a:hover {
    background: var(--ink);
    color: var(--bg);
  }
  nav a:active {
    transform: translate(3px, 3px);
    box-shadow: none;
  }

  /* LOGIN がうまくいかなかったときの案内。ボタンの下に出す */
  .hint {
    position: fixed;
    inset-inline: 0;
    margin: 0 auto;
    width: max-content;
    max-width: calc(100% - 28px);
    padding: 8px 14px;
    font: 12px/1.8 "DotGothic16", ui-monospace, monospace;
    text-align: center;
    background: var(--bg);
    border: 2px solid var(--ink);
  }

  /* 大きさは、canvas の SCALE（0.85）に合わせて元の 85% にしている */

  /* ABOUT。画面の中央（縦も横も）に出す。長いときは本文だけをスクロールする */
  dialog {
    inset: 0;
    margin: auto;
    width: min(560px, calc(100% - 28px));
    max-width: none;
    max-height: calc(100dvh - 40px);
    padding: 0;
    background: var(--bg);
    color: var(--ink);
    border: 3px solid var(--ink);
    box-shadow: 5px 5px 0 #000;
    font: 13px/1.9 "DotGothic16", ui-monospace, monospace;
  }
  dialog[open] {
    display: flex;
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.55);
  }

  .panel {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-height: 0;
    padding: 19px 19px 9px;
  }
  h2 {
    margin: 0 0 12px;
    padding-right: 34px; /* 閉じるボタンと重ねない */
    font: 14px/1.4 var(--pixel);
  }
  /* 操作するものではないので、フォーカスの枠は出さない */
  h2:focus {
    outline: none;
  }
  .body {
    overflow: auto;
    min-height: 0;
  }
  p {
    margin: 0 0 14px;
  }

  .close {
    position: absolute;
    top: 7px;
    right: 7px;
    width: 38px;
    height: 38px;
    font: 14px/1 var(--pixel);
    color: var(--ink);
    background: none;
    border: 0;
    cursor: pointer;
  }
  .close:hover {
    color: var(--accent);
  }

  :focus-visible {
    outline: 3px solid var(--accent);
    outline-offset: 3px;
  }
</style>
