<script lang="ts">
  import type { Snippet } from "svelte";

  // ログイン前後の画面（ログイン・ようこそ）の枠。見た目はトップ（pages/index.svelte）のドット絵に合わせる。
  // 画面の真ん中に、太い枠の箱（children）を出す。内容が画面より高ければスクロールする。
  // 中の h1・p・.btn・input・.error・.note の見た目もここで決める
  let { children }: { children: Snippet } = $props();
</script>

<div class="screen">
  <main class="window">
    {@render children()}
  </main>
</div>

<style>
  /* 変数はこの枠の中だけで使う（ほかのページの CSS とぶつけない） */
  .screen {
    position: fixed;
    inset: 0;
    overflow-y: auto;
    display: grid;
    /* 内容が低ければ上下の真ん中、高ければ上から並べてスクロール */
    align-content: safe center;
    justify-items: center;
    padding: calc(env(safe-area-inset-top) + 28px) 14px calc(env(safe-area-inset-bottom) + 28px);
    background: var(--bg);
    color: var(--ink);
    color-scheme: dark;
    font: 13px/1.9 "DotGothic16", ui-monospace, monospace;
    --bg: #1a1a1e;
    --ink: #d8d2c8;
    --accent: #f2d889;
    --pixel: "Press Start 2P", ui-monospace, Menlo, Consolas, monospace;
  }
  .screen :global(*) {
    box-sizing: border-box;
  }

  /* トップの ABOUT のポップアップと同じ、太い枠の箱 */
  .window {
    width: min(100%, 400px);
    padding: 19px 19px 17px;
    background: var(--bg);
    border: 3px solid var(--ink);
    box-shadow: 5px 5px 0 #000;
  }

  .window :global(h1) {
    margin: 0 0 12px;
    font: 14px/1.4 var(--pixel);
    color: var(--accent);
  }

  .window :global(p) {
    margin: 0 0 14px;
  }

  .window :global(label) {
    font: 10px/1.4 var(--pixel);
  }

  .window :global(input) {
    width: 100%;
    min-height: 40px;
    padding: 0 10px;
    font: 15px/1 "DotGothic16", sans-serif;
    color: var(--ink);
    background: #000;
    border: 2px solid var(--ink);
    border-radius: 0;
  }

  /* トップの LOGIN・ABOUT と同じ、四角いボタン */
  .window :global(.btn) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 42px;
    padding: 0 16px;
    font: inherit;
    font-size: 13px;
    color: var(--ink);
    background: var(--bg);
    border: 2px solid var(--ink);
    border-radius: 0;
    box-shadow: 3px 3px 0 #000;
    text-decoration: none;
    cursor: pointer;
  }
  .window :global(.btn.primary) {
    border-width: 3px;
  }
  .window :global(.btn:hover) {
    background: var(--ink);
    color: var(--bg);
  }
  .window :global(.btn:active) {
    transform: translate(3px, 3px);
    box-shadow: none;
  }
  .window :global(.btn:disabled) {
    opacity: 0.5;
    cursor: default;
  }
  .window :global(.btn:disabled:hover) {
    background: var(--bg);
    color: var(--ink);
  }
  .window :global(.btn:disabled:active) {
    transform: none;
    box-shadow: 3px 3px 0 #000;
  }

  .window :global(.error) {
    font-size: 12px;
    color: #ffb3b3;
  }

  .window :global(.note) {
    font-size: 12px;
    opacity: 0.8;
  }

  .screen :global(:focus-visible) {
    outline: 3px solid var(--accent);
    outline-offset: 3px;
  }
</style>
