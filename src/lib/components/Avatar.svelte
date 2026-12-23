<script lang="ts">
import { onMount } from "svelte";

// 丸いアイコン。枠の色がユーザーのイメージカラー。
// image（URL）があればその画像、なければ（読み込みに失敗したときも）名前の頭文字を入れる
let {
	name,
	color,
	image = null,
	size = 3,
}: {
	name: string;
	color: string;
	image?: string | null;
	size?: number;
} = $props();

// サロゲートペアの絵文字なども 1 文字として扱う
const initial = $derived([...name.trim()][0]?.toUpperCase() ?? "?");

// 画像が読み込めなかった URL。別の URL に変わったら、また試す
let failed = $state<string | null>(null);
const src = $derived(image && image !== failed ? image : null);

// サーバーが描いた画像は、画面の JavaScript が動く前に読み込みに失敗していることがある（そのときの onerror は CSP で止まり、届かない）。
// 動き始めたときに、すでに失敗していないかを確かめる
let img = $state<HTMLImageElement>();
onMount(() => {
	if (img?.complete && img.naturalWidth === 0) failed = src;
});
</script>

<span class="avatar" style="--ring: {color}; --size: {size}rem" aria-hidden="true">
  {#if src}
    <img bind:this={img} {src} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror={() => (failed = src)} />
  {:else}
    {initial}
  {/if}
</span>

<style>
  .avatar {
    display: inline-grid;
    place-items: center;
    flex: none;
    box-sizing: border-box;
    width: var(--size);
    height: var(--size);
    padding: calc(var(--size) * 0.04);
    border: calc(var(--size) * 0.045) solid var(--ring);
    border-radius: 50%;
    background: var(--fill);
    color: var(--ink);
    font-size: calc(var(--size) * 0.4);
    font-weight: 600;
    line-height: 1;
    overflow: hidden;
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    border-radius: 50%;
  }
</style>
