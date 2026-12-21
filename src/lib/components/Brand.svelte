<script lang="ts">
  // net のロゴ。2 つの輪が重なる印（人と人、人とサービスのつながり）と「net」の文字
  let { size = "md" }: { size?: "sm" | "md" | "lg" } = $props();
</script>

<span class="brand {size}">
  <svg class="mark" viewBox="0 0 32 20" aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" />
    <circle cx="22" cy="10" r="7.5" />
  </svg>
  <span class="word">net</span>
</span>

<style>
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 0.45em;
    color: #f5f5f7;
    font-size: 1rem;
  }

  .brand.sm {
    font-size: 0.85rem;
  }

  .brand.lg {
    font-size: 1.6rem;
  }

  .mark {
    width: 1.7em;
    height: auto;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.2;
  }

  /* 重なったところだけ、少し明るくする */
  .mark circle:last-child {
    stroke: #9fd3c7;
  }

  .word {
    font: 700 1.35em/1 system-ui, sans-serif;
    letter-spacing: 0.02em;
  }
</style>
