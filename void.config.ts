import { defineConfig } from "void/config";

export default defineConfig({
  worker: {
    compatibility_date: "2026-02-24",
  },
  // 公開先を明示する。これがないと、ダッシュボードで secret を足した版が本番のときに void deploy が止まる
  cloudflare: {
    workers_dev: true,
    preview_urls: false,
    routes: [],
  },
  head: {
    title: "NWU",
    htmlAttrs: { lang: "ja" },
    meta: [
      { charset: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      { name: "theme-color", content: "#1a1a1e" },
    ],
    link: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: "" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=DotGothic16&family=Press+Start+2P&display=swap",
      },
    ],
  },
});
