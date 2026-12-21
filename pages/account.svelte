<script lang="ts">
  import Account from "../src/lib/components/Account.svelte";
  import type { Props } from "./index.server";

  let { sokoUrl }: Props = $props();
</script>

<h1 class="sr-only">アカウント</h1>
<Account {sokoUrl} />

<style>
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
</style>
