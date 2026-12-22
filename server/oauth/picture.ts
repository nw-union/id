// アイコンの URL を、ほかのサービス（soko など）から使える絶対 URL にする。
// auth.ts（Void の CLI から Node で読まれる）からも使うので、Vite や Void のものを import しない

// id に保存したアイコンの URL に付ける印. 画像の応答は 1 年キャッシュされる（immutable）。
// 2026-12-22 まで、画像は Cross-Origin-Resource-Policy: same-origin で返していて、ほかのサブドメイン（soko）では表示できなかった。
// id の画面で見た古い応答はブラウザに残り、soko とも共有される（同じサイト）ので、ほかのサービスには別の URL を渡して使わせない。
// 配信（routes/files/avatars/[key].ts）はクエリを見ない. 同じ印を付け続ける（変えると、キャッシュが効かなくなるだけ）
const SERVICE_IMAGE_QUERY = "?v=2";

/**
 * id に保存したもの（/files/avatars/…）は id の origin と SERVICE_IMAGE_QUERY を付ける. http(s) の URL はそのまま. ほかは null
 */
export const absoluteImage = (
  origin: string,
  image: unknown,
): string | null => {
  if (typeof image !== "string" || image === "") return null;
  if (image.startsWith("/")) return `${origin}${image}${SERVICE_IMAGE_QUERY}`;
  return /^https?:\/\//.test(image) ? image : null;
};
