<script lang="ts">
  import type { ErrorPageProps } from "@void/svelte";

  // 無いページ。ログインしていない人は、その前に middleware がログインの画面へ送る
  let { error: _error }: ErrorPageProps = $props();
</script>

<h1>NOT FOUND</h1>
<p>ページが見つかりません。URL が間違っているか、ページが無くなりました。</p>
<a class="btn" href="/">トップへ戻る</a>
