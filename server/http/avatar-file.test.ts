import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { avatarResponse } from "./avatar-file.ts";

const file = () => ({
  body: new Blob(["png"]).stream(),
  contentType: "image/png",
  etag: '"e1"',
});

describe("avatarResponse", () => {
  test("同じサイトのサブドメイン（soko など）の画面に出せる。キャッシュし、ページとして実行させない", () => {
    const res = avatarResponse(file());
    expect(res.headers.get("Cross-Origin-Resource-Policy")).toBe("same-site");
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  test("セキュリティヘッダーのミドルウェア（overwrite: false）を通っても same-site のまま。ほかの応答は same-origin", async () => {
    const app = new Hono();
    app.use(secureHeaders({ overwrite: false }));
    app.get("/files/avatars/a", () => avatarResponse(file()));
    app.get("/", (c) => c.text("ok"));
    const avatar = await app.request("/files/avatars/a");
    expect(avatar.headers.get("Cross-Origin-Resource-Policy")).toBe(
      "same-site",
    );
    const page = await app.request("/");
    expect(page.headers.get("Cross-Origin-Resource-Policy")).toBe(
      "same-origin",
    );
  });
});
