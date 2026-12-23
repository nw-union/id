<script lang="ts">
  import "../src/lib/styles/app.css";
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();
</script>

<!--
  全画面の共通の枠。単色の背景の上に、各ページがガラスの板（.glass）を置く。
  見た目（色・ボタン・入力欄など）は src/lib/styles/app.css にまとめている
-->
<main>
  {@render children()}
</main>

<style>
  main {
    display: grid;
    /* 内容が低ければ上下の真ん中、高ければ上から並べてスクロール */
    align-content: safe center;
    grid-template-columns: minmax(0, 1fr);
    min-height: 100dvh;
    padding: calc(env(safe-area-inset-top) + 28px) 16px calc(env(safe-area-inset-bottom) + 28px);
  }
</style>
