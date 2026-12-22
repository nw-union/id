import { secureHeaders } from "hono/secure-headers";
import { defineMiddleware } from "void";

// すべての応答に付けるセキュリティヘッダー。01.auth.ts のリダイレクトにも付くよう、最初に動かす。
// CSP は本番だけ。開発サーバー（Vite）はインラインのスクリプトや HMR の接続を使うので、付けると動かなくなる
export default defineMiddleware(
  secureHeaders({
    contentSecurityPolicy: import.meta.env.PROD
      ? {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          // Svelte が style 属性（--ring など）を使う。トップのドット絵のフォント（void.config.ts の head）は Google Fonts から読む
          styleSrc: [
            "'self'",
            "'unsafe-inline'",
            "https://fonts.googleapis.com",
          ],
          imgSrc: ["'self'", "data:"],
          fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
          frameSrc: ["'none'"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
        }
      : undefined,
    xFrameOptions: "DENY",
    // サービス（soko など）へ戻るリダイレクトで、送り元の origin だけを渡す
    referrerPolicy: "strict-origin-when-cross-origin",
    // 独自ドメインの他のサブドメインには影響させない
    strictTransportSecurity: "max-age=15552000",
    permissionsPolicy: { camera: [], microphone: [], geolocation: [] },
    // ルートが自分で付けたもの（アイコン画像の Cross-Origin-Resource-Policy など）は、そのまま使う
    overwrite: false,
  }),
);
