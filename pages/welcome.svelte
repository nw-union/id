<script lang="ts">
  import { useShared } from "@void/svelte";
  import { NAME_MAX } from "../domain/Member/rule.ts";
  import { authClient, isPasskeyCancelled } from "../src/lib/client/auth-client";
  import type { Props } from "./welcome.server";

  let { mode: initialMode, invite, returnTo }: Props = $props();

  // 登録が済んだら（パスキーの作成をやめたときなど）、パスキーを作るだけの状態にする
  let mode = $state(initialMode);
  const user = useShared().auth.user;
  let name = $state(user?.name ?? "");
  let error = $state("");
  let pending = $state(false);

  // 招待リンクで来た人を登録する（ログインした状態になる）。できたら true。
  // 招待のトークンは要求の本体の invite で送り、ユーザーを作るときに auth.ts が使用済みにする。
  // メールアドレスとパスワードはユーザー作成に必要なだけの使い捨て。画面にも出さず、保存もしない
  async function signUp(): Promise<boolean> {
    const id = crypto.randomUUID();
    const password = [...crypto.getRandomValues(new Uint8Array(32))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const created = await authClient.signUp.email({
      email: `${id}@nwu.invalid`,
      password,
      name: name.trim(),
      invite,
    } as Parameters<typeof authClient.signUp.email>[0]);
    if (created.error) {
      // 名前の誤り・使えない招待は、サーバーの文言をそのまま出す
      error =
        created.error.status === 400 && created.error.message
          ? created.error.message
          : "登録できませんでした。時間をおいて、もう一度お試しください";
      return false;
    }
    mode = "passkey";
    return true;
  }

  // 名前を保存する（パスキーの作成をやめて戻ってきた人）。プロフィールの変更はアカウントの API だけ（auth.ts）
  async function saveName(): Promise<boolean> {
    const res = await fetch("/api/account/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim() }),
    }).catch(() => null);
    if (res?.ok) return true;
    const body = (await res?.json().catch(() => null)) as { message?: string } | null;
    error =
      res && res.status === 400 && body?.message
        ? body.message
        : "名前を保存できませんでした。もう一度お試しください";
    return false;
  }

  // 名前を決めて、この端末でパスキーを作る。パスキーがログインの唯一の手段なので、作るまでほかの画面には出さない
  // （トップ（pages/index.server.ts）とサービスへのログイン（auth.ts）がここへ戻す）
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    error = "";
    pending = true;
    try {
      if (mode === "invite") {
        if (!(await signUp())) return;
      } else if (!(await saveName())) return;
      // 名前は、端末やパスワードマネージャーに出るアカウント名（WebAuthn の user.name）にもなる。
      // 渡さないと better-auth は登録用の使い捨てのメールアドレスを使うので、表示名を渡す
      const added = await authClient.passkey.addPasskey({ name: name.trim() });
      if (added?.error) {
        // 本人がパスキーの画面を閉じたときは、もう一度押してもらう（登録は済んでいる）
        if (isPasskeyCancelled(added.error)) {
          error = "パスキーはまだ作られていません。もう一度「パスキーを作って始める」を押してください";
          return;
        }
        // 登録から時間が経つと（auth.ts の FRESH_AGE_SECONDS）、パスキーを作れなくなる
        if (added.error.code === "SESSION_NOT_FRESH") mode = "expired";
        else error = "パスキーを作れませんでした。もう一度お試しください";
        return;
      }
      // 名前をアカウントの API で変えたときは、セッションの Cookie（auth.ts の cookieCache）に古い名前が残るので、DB から読み直す
      await authClient.getSession({ query: { disableCookieCache: true } }).catch(() => {});
      // サービス（soko など）のログインの途中で来たなら、その続き（認可）へ戻る
      if (returnTo) {
        window.location.href = returnTo;
        return;
      }
      // トップのアカウントの画面へ（ログインした人の情報で描き直すため、読み込み直す）
      window.location.replace("/");
    } finally {
      pending = false;
    }
  }

  // パスキーを作らずにやめる（共有の端末で、登録の途中の状態を残さないように）
  async function signOut() {
    error = "";
    pending = true;
    try {
      const res = await authClient.signOut();
      if (res.error) {
        error = "ログアウトできませんでした。もう一度お試しください";
        return;
      }
      window.location.href = "/";
    } finally {
      pending = false;
    }
  }
</script>

<div class="glass card">
{#if mode === "expired"}
  <h1>リンクの期限が切れました</h1>
  <p>時間が経ったため、この画面ではパスキーを作れなくなりました。新しいリンクをもらって、開き直してください。</p>
  <p>招待で登録した人は、招待してくれたメンバーに新しい招待リンクをもらってください。soko から引き継いだ人は、引き継ぎリンクを送ってくれた人に新しい引き継ぎリンクをもらってください（招待リンクで登録すると別のアカウントになり、記録を引き継げません）。</p>
  {#if error}
    <p role="alert" class="error">{error}</p>
  {/if}
  <button type="button" class="btn wide" onclick={signOut} disabled={pending} aria-busy={pending}>ログアウト</button>
{:else if mode === "invalid"}
  <h1>招待リンクが使えません</h1>
  <p>招待リンクが正しくないか、期限切れか、すでに使われています。招待してくれたメンバーに、新しい招待リンクをもらってください。</p>
  <a class="btn wide" href="/">トップへ</a>
{:else}
  <h1>ようこそ</h1>
  <p>NWU で呼ばれたい名前を決めて、この端末でパスキーを作ります。</p>

  <form onsubmit={submit}>
    <label for="name">名前</label>
    <input id="name" bind:value={name} maxlength={NAME_MAX} required autocomplete="nickname" />
    {#if error}
      <p role="alert" class="error">{error}</p>
    {/if}
    <button type="submit" class="btn primary" disabled={pending || !name.trim()} aria-busy={pending}>
      {pending ? "設定しています…" : "パスキーを作って始める"}
    </button>
    <p class="note">次からは、パスキー（指紋・顔認証など）でログインします。</p>
  </form>
{/if}
</div>

<style>
  form {
    display: grid;
    gap: 8px;
  }
  form p {
    margin: 0;
  }
  .primary {
    margin-top: 6px;
  }
</style>
