import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages の公開パス（https://ryobousan.github.io/work-docs-pwa/）
const BASE = '/work-docs-pwa/';

// ビルド日時（画面の「最終更新」に表示）
const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const BUILD_TIME = `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

export default defineConfig({
  base: BASE,
  // pdfjs-dist はトップレベル await を使うため ES2022 で出力
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
  define: {
    __BUILD_TIME__: JSON.stringify(BUILD_TIME),
  },
  plugins: [
    react(),
    VitePWA({
      // 更新は自前で制御する（起動時のみ確認・資料表示中は切り替えない）
      registerType: 'prompt',
      injectRegister: false,
      // アイコン・manifest は globPatterns 側で拾うため二重登録しない
      includeManifestIcons: false,
      manifest: {
        name: '資料ビューア',
        short_name: '資料ビューア',
        description: '業務説明用の資料ビューア',
        lang: 'ja',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        orientation: 'any',
        background_color: '#f8fafc',
        theme_color: '#1e3a5f',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // アプリ本体＋全資料（PDF・HTML・画像）＋pdf.js の文字マップ・標準フォントをプリキャッシュ
        globPatterns: ['**/*.{js,mjs,css,html,ico,svg,json,txt,pdf,png,jpg,jpeg,webp,bcmap,pfb,ttf}'],
        maximumFileSizeToCacheInBytes: 50 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        // 初回インストール時は開いている画面もすぐオフライン対応にする（更新時は待機して自前で切り替え）
        clientsClaim: true,
        // 資料フォルダ内の HTML はアプリ本体（index.html）に置き換えない
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\/docs\//],
      },
    }),
  ],
});
