<script lang="ts">
  import { type ErrorPageProps, useRouter } from "@void/svelte";

  // 画面を作れなかったとき。本番では、詳しい理由は出さずサーバーのログに残す（Void が出し分ける）
  let { error }: ErrorPageProps = $props();

  const router = useRouter();
</script>

<div class="glass card">
<h1>表示できません</h1>
<p>
  {error.status >= 500
    ? "うまく読み込めませんでした。時間をおいて、もう一度お試しください。"
    : (error.message || "このページは開けません。")}
</p>
<div class="actions">
  <button type="button" class="btn primary" onclick={() => router.refresh()}>もう一度読み込む</button>
  <a class="btn" href="/">トップへ戻る</a>
</div>
</div>

<style>
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
</style>
