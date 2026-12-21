<script lang="ts">
  import { useRouter, type ErrorPageProps } from "@void/svelte";

  // 画面を作れなかったとき。本番では、詳しい理由は出さずサーバーのログに残す（Void が出し分ける）
  let { error }: ErrorPageProps = $props();

  const router = useRouter();
</script>

<section class="card glass">
  <h1>表示できませんでした</h1>
  <p class="lead">
    {error.status >= 500
      ? "時間をおいて、もう一度お試しください。"
      : (error.message || "このページは開けません。")}
  </p>
  <div class="actions">
    <button type="button" class="btn primary" onclick={() => router.refresh()}>もう一度読み込む</button>
    <a class="btn" href="/account">アカウントへ戻る</a>
  </div>
</section>

<style>
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }
</style>
