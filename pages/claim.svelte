<script lang="ts">
  import type { Props } from "./claim.server";

  let { token }: Props = $props();

  let error = $state("");
  let pending = $state(false);

  // 引き継ぎリンクで元のアカウントにログインし、/welcome でパスキーを作る
  async function claim() {
    error = "";
    pending = true;
    try {
      const res = await fetch("/api/auth/claim/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      }).catch(() => null);
      if (!res?.ok) {
        const body = (await res?.json().catch(() => null)) as { message?: string } | null;
        error =
          res && res.status === 400 && body?.message
            ? body.message
            : "引き継げませんでした。時間をおいて、もう一度お試しください";
        return;
      }
      window.location.href = "/welcome";
    } finally {
      pending = false;
    }
  }
</script>

<h1>WELCOME BACK</h1>
<p>soko のアカウントは、NWU ID（id.nw-union.net）に移りました。今までのパスキーはここでは使えないので、この端末で新しいパスキーを作ってください。名前・アイコン・視聴記録はそのまま引き継ぎます。</p>
{#if error}
  <p role="alert" class="error">{error}</p>
{/if}
<button type="button" class="btn primary" onclick={claim} disabled={pending} aria-busy={pending}>
  {pending ? "かくにんしています…" : "▶ 引き継ぐ"}
</button>
<p class="note">このリンクは 1 回だけ使えます。ほかの人には渡さないでください。</p>
