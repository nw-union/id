<script lang="ts">
  import type { ErrorPageProps } from "@void/svelte";

  // 無いページ
  let { error: _error }: ErrorPageProps = $props();
</script>

<div class="glass card">
  <h1>ページが見つかりません</h1>
  <p>URL が間違っているか、ページが無くなりました。</p>
  <a class="btn wide" href="/">トップへ戻る</a>
</div>
