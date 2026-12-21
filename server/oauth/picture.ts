// アイコンの URL を、ほかのサービス（soko など）から使える絶対 URL にする。
// auth.ts（Void の CLI から Node で読まれる）からも使うので、Vite や Void のものを import しない

/**
 * net に保存したもの（/files/avatars/…）は net の origin を付ける. http(s) の URL はそのまま. ほかは null
 */
export const absoluteImage = (
  origin: string,
  image: unknown,
): string | null => {
  if (typeof image !== "string" || image === "") return null;
  if (image.startsWith("/")) return `${origin}${image}`;
  return /^https?:\/\//.test(image) ? image : null;
};
