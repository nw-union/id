<script module lang="ts">
  // トップは全画面のアニメーションなので、アカウントの画面の共通レイアウトを使わない
  export const layout = false;
</script>

<script lang="ts">
  import { useShared } from "@void/svelte";
  import { onMount } from "svelte";
  import { type Scene, startScene } from "../src/lib/pixel-dog/scene";

  let canvas: HTMLCanvasElement;
  let about: HTMLDialogElement;
  let scene: Scene | undefined;

  // ログイン済みなら、LOGIN の代わりにアカウントのページへのボタンを出す
  const user = useShared().auth.user;

  // ボタンはロゴのすぐ下に置く
  let logoBottom = $state(0);
  // 吹き出しの下端（とがりの先）が、にゅーチャンの頭の少し上に来るようにする
  let catTop = $state(0);
  const aboutMaxHeight = $derived(Math.max(140, catTop - 50));

  onMount(() => {
    scene = startScene(canvas, {
      onLogoBottom: (y) => (logoBottom = y),
      onCatTop: (y) => (catTop = y),
    });
    return () => scene?.destroy();
  });

  // ABOUT: にゅーチャンの動きを止め、正面を向いて口を開け、吹き出しで説明を出す
  function openAbout(event: MouseEvent) {
    event.preventDefault();
    scene?.pause();
    about.showModal();
  }

  // 吹き出しの外（背景）を押したら閉じる
  function closeOnBackdrop(event: MouseEvent) {
    if (event.target === about) about.close();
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
    <a href="/account">ACCOUNT</a>
  {:else}
    <a href="/login">LOGIN</a>
  {/if}
  <a href="#about" onclick={openAbout}>ABOUT</a>
</nav>

<!-- biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは Esc で閉じられる（dialog の標準の動き） -->
<dialog
  bind:this={about}
  aria-labelledby="about-title"
  style:max-height="{aboutMaxHeight}px"
  onclose={() => scene?.resume()}
  onclick={closeOnBackdrop}
>
  <div class="bubble">
    <form method="dialog">
      <button type="submit" class="close" aria-label="閉じる">×</button>
    </form>
    <h2 id="about-title">ABOUT</h2>
    <div class="body">
      <p>NWU へようこそ。ここは、にゅーチャンが夜のベンチでぼんやりしている小さな場所です。</p>
      <p>メンバーはログインして、イベントに参加したり、みんなと動画を見たりできます。</p>
      <p class="note">※ この説明は仮の文章です。</p>
    </div>
  </div>
</dialog>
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

  /* 大きさは、canvas の SCALE（0.85）に合わせて元の 85% にしている */

  /* ABOUT の吹き出し。上側をおおい、下のとがりがにゅーチャンを指す */
  dialog {
    inset: 14px auto auto 50%;
    width: min(476px, calc(100% - 28px));
    max-width: none;
    margin: 0;
    padding: 0;
    transform: translateX(-50%);
    overflow: visible; /* とがりを枠の外に出す */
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
    background: none;
  }
  dialog::before,
  dialog::after {
    content: "";
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    border-style: solid;
    border-color: var(--ink) transparent transparent;
  }
  dialog::before {
    bottom: -22px;
    border-width: 19px 14px 0;
  }
  dialog::after {
    bottom: -14px;
    border-width: 12px 9px 0;
    border-top-color: var(--bg);
  }

  .bubble {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-height: 0;
    padding: 19px 19px 17px;
  }
  h2 {
    margin: 0 0 10px;
    font: 14px/1.4 var(--pixel);
  }
  .body {
    overflow: auto;
    min-height: 0;
  }
  p {
    margin: 0 0 10px;
  }
  .note {
    color: #9a948c;
    font-size: 11px;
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
