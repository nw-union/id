<script lang="ts">
  import { useShared } from "@void/svelte";
  import Account from "../src/lib/components/Account.svelte";
  import PasskeyLogin from "../src/lib/components/PasskeyLogin.svelte";

  // ログイン中ならアカウントの情報、そうでなければログインを出す
  const user = useShared().auth.user;
</script>

{#if user}
  <Account />
{:else}
  <PasskeyLogin />
{/if}
