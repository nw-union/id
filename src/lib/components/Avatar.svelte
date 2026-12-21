<script lang="ts">
// 四角いアイコン（トップのドット絵に合わせる）。枠の色がユーザーのイメージカラー。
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
</script>

<span class="avatar" style="--ring: {color}; --size: {size}rem" aria-hidden="true">
  {#if src}
    <img {src} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror={() => (failed = src)} />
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
    border: calc(var(--size) * 0.07) solid var(--ring);
    background: #000;
    color: #d8d2c8;
    /* 頭文字はドット絵のフォント。かなや漢字は Press Start 2P にないので DotGothic16 で出す */
    font: calc(var(--size) * 0.4) / 1 "Press Start 2P", "DotGothic16", ui-monospace, monospace;
    box-shadow: calc(var(--size) * 0.06) calc(var(--size) * 0.06) 0 #000;
    overflow: hidden;
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
</style>
