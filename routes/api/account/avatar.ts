import { defineHandler } from "void";
import { container } from "../../../server/container.ts";
import { withAccountUser } from "../../../server/http/account-api.ts";
import { respond } from "../../../server/http/error.ts";
import { absoluteImage } from "../../../server/oauth/picture.ts";

// アイコン画像を差し替える（multipart/form-data の "file"）。切り抜き・縮小は呼ぶ側（soko・net の ACCOUNT のポップアップ）がする。
// 画像とその削除は、net のトップの ACCOUNT のポップアップからも（ログイン中のセッションで）使う
export const PUT = defineHandler((c) =>
  withAccountUser(
    c,
    async (userId) => {
      const form = await c.req.formData().catch(() => null);
      const file = form?.get("file");
      return respond(
        c,
        container().memberUsecase.changeAvatar({
          userId,
          file:
            file instanceof File
              ? new Uint8Array(await file.arrayBuffer())
              : null,
        }),
        (evt) =>
          c.json({
            picture: absoluteImage(new URL(c.req.url).origin, evt.image),
          }),
      );
    },
    { allowSession: true },
  ),
);

// アイコン画像を外して、頭文字の表示に戻す
export const DELETE = defineHandler((c) =>
  withAccountUser(
    c,
    (userId) =>
      respond(c, container().memberUsecase.removeAvatar({ userId }), () =>
        c.body(null, 204),
      ),
    { allowSession: true },
  ),
);
