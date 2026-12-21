<script lang="ts">
// 取り消せない操作の前に出す確認ダイアログ。ブラウザ標準の confirm() は「OK」になってしまうので、
// 押すと何が起きるかをボタン名に書けるよう自前で出す（HIG: ボタン名は結果を表す動詞にする）。
// bind:this で受け取り、const ok = await dialog.ask({ ... }) のように使う
let dialog = $state<HTMLDialogElement>();
let title = $state("");
let message = $state("");
let confirmLabel = $state("");
let cancelLabel = $state("キャンセル");
let resolve: ((ok: boolean) => void) | null = null;

export function ask(options: {
	title: string;
	message: string;
	confirmLabel: string;
	cancelLabel?: string;
}): Promise<boolean> {
	title = options.title;
	message = options.message;
	confirmLabel = options.confirmLabel;
	cancelLabel = options.cancelLabel ?? "キャンセル";
	dialog?.showModal();
	return new Promise((r) => {
		resolve = r;
	});
}

// Esc や背景のタップで閉じたときも「キャンセル」として返す
const finish = (ok: boolean) => {
	resolve?.(ok);
	resolve = null;
	if (dialog?.open) dialog.close();
};
</script>

<!-- biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは dialog 標準の Esc で閉じられる -->
<dialog
  bind:this={dialog}
  class="confirm"
  aria-labelledby="confirm-title"
  aria-describedby="confirm-message"
  onclose={() => finish(false)}
  onclick={(e) => e.target === dialog && finish(false)}
>
  <h2 id="confirm-title">{title}</h2>
  <p id="confirm-message">{message}</p>
  <!-- キャンセルを左（先）、実行を右に置く。誤って Return で実行しないよう、最初の選択はキャンセル -->
  <div class="actions">
    <button type="button" class="cancel" autofocus onclick={() => finish(false)}>{cancelLabel}</button>
    <button type="button" class="destructive" onclick={() => finish(true)}>{confirmLabel}</button>
  </div>
</dialog>

<style>
  /* トップ（pages/index.svelte）の ACCOUNT のポップアップの上に出す。見た目はトップのドット絵に合わせる */
  .confirm {
    box-sizing: border-box;
    width: min(100vw - 2.5rem, 20rem);
    padding: 18px 18px 16px;
    border: 3px solid #d8d2c8;
    background: #1a1a1e;
    color: #d8d2c8;
    box-shadow: 5px 5px 0 #000;
    font: 13px/1.8 "DotGothic16", ui-monospace, monospace;
    text-align: center;
  }

  .confirm::backdrop {
    background: rgb(0 0 0 / 0.55);
  }

  h2 {
    margin: 0 0 8px;
    font-size: 15px;
    line-height: 1.5;
  }

  p {
    margin: 0 0 16px;
    font-size: 12px;
  }

  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  button {
    min-height: 40px;
    padding: 0 12px;
    border: 2px solid #d8d2c8;
    background: #1a1a1e;
    color: #d8d2c8;
    box-shadow: 2px 2px 0 #000;
    font: inherit;
    cursor: pointer;
  }

  button:hover {
    background: #d8d2c8;
    color: #1a1a1e;
  }

  button:active {
    transform: translate(2px, 2px);
    box-shadow: none;
  }

  /* 削除など、取り消せない操作は赤 */
  .destructive {
    color: #ff9a9a;
    border-color: #ff9a9a;
  }

  .destructive:hover {
    background: #ff9a9a;
    color: #1a1a1e;
  }
</style>
