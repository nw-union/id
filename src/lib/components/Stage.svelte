<script lang="ts">
import type { Snippet } from "svelte";
import "../styles/glass.css";
import "../styles/ui.css";

let { children }: { children: Snippet } = $props();
</script>

<!--
  画面の背景。NWU のサービス（soko）と色味をそろえた、落ち着いたグラデーション。
  中身（ガラスのカード）は、この上に重ねる
-->
<div class="stage">
  {@render children()}
</div>

<style>
  .stage {
    position: fixed;
    inset: 0;
    overflow: hidden;
    background:
      radial-gradient(120% 80% at 20% 0%, #3f5654 0%, transparent 60%),
      radial-gradient(100% 70% at 100% 100%, #23403d 0%, transparent 55%),
      #2c3939;
    color: #f5f5f7;
  }

  /* ホーム画面から開いたとき（PWA）も、画面の下端まで覆う */
  @media (display-mode: standalone) {
    .stage {
      bottom: auto;
      height: 100lvh;
    }
  }

  :global(body) {
    margin: 0;
    background: #2c3939;
  }
</style>
