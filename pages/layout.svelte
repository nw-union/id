<script lang="ts">
  import "../src/lib/styles/app.css";
  import { useShared } from "@void/svelte";
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();

  // 背景の光の色。ログイン中は本人のイメージカラーにする
  const tint = $derived(useShared().auth?.user?.color ?? "#3f8cff");
</script>

<!--
  全画面の共通の枠。背景のやわらかい光の上に、各ページがガラスの板（.glass）を置く。
  見た目（色・ボタン・入力欄など）は src/lib/styles/app.css にまとめている
-->
<div class="aura" style:--tint={tint} aria-hidden="true"></div>
<main>
  {@render children()}
</main>

<style>
  .aura {
    position: fixed;
    inset: 0;
    z-index: -1;
    background:
      radial-gradient(42rem 34rem at 12% 8%, color-mix(in srgb, var(--tint) 50%, transparent), transparent 70%),
      radial-gradient(36rem 32rem at 92% 38%, light-dark(rgb(255 170 120 / 0.42), rgb(214 104 62 / 0.3)), transparent 70%),
      radial-gradient(44rem 34rem at 38% 104%, color-mix(in srgb, var(--tint) 38%, transparent), transparent 70%);
  }

  main {
    display: grid;
    /* 内容が低ければ上下の真ん中、高ければ上から並べてスクロール */
    align-content: safe center;
    grid-template-columns: minmax(0, 1fr);
    min-height: 100dvh;
    padding: calc(env(safe-area-inset-top) + 28px) 16px calc(env(safe-area-inset-bottom) + 28px);
  }
</style>
