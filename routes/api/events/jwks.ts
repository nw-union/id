import { defineHandler } from "void";
import { container } from "../../../server/container.ts";

// イベント（net から自社のサービスに送る Security Event Token）の署名を確かめる公開鍵（JWK Set）。
// 受け取る側（soko など）は、これを取ってキャッシュし、イベントの署名を確かめる。ログインなしで返す
export const GET = defineHandler(async (c) => {
  c.header("Cache-Control", "public, max-age=3600");
  return c.json(await container().eventJwks());
});
