<script lang="ts">
  import type { ErrorPageProps } from "@void/svelte";

  // 無いページ。ログインしていない人は、その前に middleware がログインの画面へ送る
  let { error: _error }: ErrorPageProps = $props();
</script>

<section class="card glass">
  <h1>ページが見つかりません</h1>
  <p class="lead">URL が間違っているか、ページが無くなりました。</p>
  <a class="btn" href="/account">アカウントへ戻る</a>
</section>

<style>
  .btn {
    justify-self: start;
  }
</style>
