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
  class="glass confirm"
  aria-labelledby="confirm-title"
  aria-describedby="confirm-message"
  onclose={() => finish(false)}
  onclick={(e) => e.target === dialog && finish(false)}
>
  <h2 id="confirm-title">{title}</h2>
  <p id="confirm-message">{message}</p>
  <!-- キャンセルを左（先）、実行を右に置く。誤って Return で実行しないよう、最初の選択はキャンセル -->
  <div class="actions">
    <button type="button" class="btn" autofocus onclick={() => finish(false)}>{cancelLabel}</button>
    <button type="button" class="btn danger" onclick={() => finish(true)}>{confirmLabel}</button>
  </div>
</dialog>

<style>
  /* 後ろの文字と重なっても読めるよう、ガラスを濃くする */
  .confirm {
    position: fixed;
    width: min(100vw - 2.5rem, 22rem);
    background: color-mix(in srgb, var(--solid) 86%, transparent);
    text-align: center;
  }

  .confirm::backdrop {
    background: rgb(0 0 0 / 0.35);
  }

  p {
    font-size: 14px;
  }

  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
</style>
