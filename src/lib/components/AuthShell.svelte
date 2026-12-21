<script lang="ts">
  import type { Snippet } from "svelte";
  import Brand from "./Brand.svelte";
  import Stage from "./Stage.svelte";

  // ログイン前後の画面（ログイン・ようこそ・同意・移行）の枠。
  // 画面の真ん中に、ロゴとカード（children）を縦に並べる。内容が画面より高ければスクロールする
  let { children, width = "24rem" }: { children: Snippet; width?: string } = $props();
</script>

<Stage>
  <!-- 共通レイアウトの .view と同じく view-transition-name を付ける。
       付けないと、この中の .glass だけ背景がぼけて、ほかの画面と透け方が変わってしまう -->
  <div class="view">
    <div class="column" style:--column-width={width}>
      <header>
        <Brand size="lg" />
        <p>NWU のアカウント</p>
      </header>
      {@render children()}
    </div>
  </div>
</Stage>

<style>
  .view {
    position: absolute;
    inset: 0;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    display: grid;
    /* 内容が低ければ上下の真ん中、高ければ上から並べてスクロール */
    align-content: safe center;
    justify-items: center;
    padding: calc(env(safe-area-inset-top) + 2rem) 1.25rem calc(env(safe-area-inset-bottom) + 2rem);
    box-sizing: border-box;
    view-transition-name: view;
  }

  .column {
    width: min(100%, var(--column-width));
    display: grid;
    gap: 1.5rem;
  }

  header {
    display: grid;
    justify-items: center;
    gap: 0.35rem;
  }

  header p {
    margin: 0;
    color: rgb(255 255 255 / 0.7);
    font: 500 0.8rem/1.2 system-ui, sans-serif;
    letter-spacing: 0.08em;
  }
</style>
