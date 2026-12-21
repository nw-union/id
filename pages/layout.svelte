<script lang="ts">
import Brand from "../src/lib/components/Brand.svelte";
import Stage from "../src/lib/components/Stage.svelte";

let { children } = $props();
</script>

<!--
  アプリのページの共通の枠。ページを移動してもこのレイアウトは作り直されないので、
  背景は途切れずに残り、中身だけが入れ替わる。
-->
<Stage>
  <div class="shell">
    <div class="view">
      <header class="top">
        <a href="/account" class="home" aria-label="net（アカウントのトップへ）"><Brand /></a>
        <span class="sub">NWU のアカウント</span>
      </header>
      <main>
        {@render children()}
      </main>
    </div>
  </div>
</Stage>

<style>
  /* 内容の量に関わらず常に画面いっぱい */
  .shell {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-rows: 1fr;
  }

  .view {
    /* 内容の横幅の最大値。これより広い画面では、内容を真ん中に寄せる（背景は画面いっぱいのまま） */
    --content-max: 720px;
    --gutter: 1.25rem; /* 狭い画面での左右の余白 */
    overflow-y: auto;
    overscroll-behavior-y: contain;
    /* スクロールバーが出ても、左右の余白が変わらず真ん中がずれないようにする */
    scrollbar-gutter: stable both-edges;
    /* 左右は、広い画面では（画面の幅 − 最大値）の半分を余白にして中身を中央に置く */
    padding-top: calc(env(safe-area-inset-top) + 1rem);
    padding-bottom: calc(env(safe-area-inset-bottom) + 3rem);
    padding-left: max(calc(env(safe-area-inset-left) + var(--gutter)), calc((100% - var(--content-max)) / 2));
    padding-right: max(calc(env(safe-area-inset-right) + var(--gutter)), calc((100% - var(--content-max)) / 2));
    /* 中身だけを画面遷移のアニメーション（クロスフェード）の対象にする */
    view-transition-name: view;
  }

  .top {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    margin-bottom: 1.5rem;
  }

  .home {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: inherit;
    text-decoration: none;
    border-radius: 0.6rem;
  }

  .home:focus-visible {
    outline: 2px solid rgb(255 255 255 / 0.8);
    outline-offset: 4px;
  }

  .sub {
    padding-left: 0.8rem;
    border-left: 1px solid rgb(255 255 255 / 0.3);
    color: rgb(255 255 255 / 0.7);
    font: 500 0.8rem/1.2 system-ui, sans-serif;
    letter-spacing: 0.06em;
  }

  /* アニメーションは短く。待たされている感じを出さない */
  :global(::view-transition-old(view)),
  :global(::view-transition-new(view)) {
    animation-duration: 120ms;
  }

  /* 「視差効果を減らす」設定のときは、画面遷移のクロスフェードもしない */
  @media (prefers-reduced-motion: reduce) {
    :global(::view-transition-old(view)),
    :global(::view-transition-new(view)) {
      animation: none;
    }
  }
</style>
