# 資料ビューア PWA（work-docs-pwa）

打合せ・確認時に、スマートフォン／タブレット（Android Chrome）へインストールして使う、業務説明用資料のビューアです。
エクスプローラー風のツリーから PDF・HTML・画像を開き、ピンチで拡大して相手に見せられます。一度読み込めば完全オフラインで動きます。

- 公開URL: https://ryobousan.github.io/work-docs-pwa/
- 仕様（正本）: [CLAUDE.md](CLAUDE.md)

> 公開リポジトリ・GitHub Pages のため、資料は誰でも見られる前提です。実物件名・顧客名・見積金額を含む資料は置かないでください。

## 構成

| パス | 役割 |
|---|---|
| `public/docs/` | 資料の格納先（フォルダ構成がそのままツリーになる）。空フォルダには `.gitkeep` |
| `scripts/gen-tree.mjs` | `public/docs/` を走査して `public/tree.json` を生成（ビルド前に自動実行） |
| `scripts/copy-pdfjs-assets.mjs` | pdf.js の文字マップ・標準フォントを `public/pdfjs/` へコピー（日本語PDFのオフライン表示用） |
| `src/App.tsx` | 画面全体（スマホ＝ツリー⇔ビューア切替、幅 900px 以上＝2ペイン） |
| `src/components/Tree.tsx` | ツリー表示・検索の絞り込み |
| `src/components/ZoomPane.tsx` | ピンチ・ダブルタップ・パン（PDF と画像で共通） |
| `src/components/PdfView.tsx` | pdfjs-dist による PDF 描画（高倍率時は見えている範囲だけ高精細に重ね描き） |
| `src/pwa.ts` | 更新制御（起動時のみ確認・資料表示中は切り替えない） |
| `vite.config.ts` | Vite・PWA（Workbox）設定。全資料をプリキャッシュ |

## 使い方（開発PC）

Node.js（LTS）が必要です（`winget install OpenJS.NodeJS.LTS`）。

```powershell
npm install
```

```powershell
npm run build
```

```powershell
npm run preview
```

`npm run preview` のあと、ブラウザで http://localhost:4173/work-docs-pwa/ を開くと確認できます。

## デプロイ

```powershell
npm run deploy
```

ビルドした `dist/` を `gh-pages` ブランチへ push し、GitHub Pages がそのブランチのルートから公開します。
ソース（`main`）の commit・push は別に行います。

## 資料の追加（Phase 2 以降）

1. `_inbox/` に ZIP を置き、格納先を指定して Claude Code に依頼する（`_inbox/` は Git・ビルド対象外）
2. 5MB 以上の PDF は `C:\dev\11＿PDF_slimmer` で軽量化してから配置する
3. 公開前チェック（PDFプロパティ削除・名前や内容に会社名・人名・物件名・金額がないか）
4. `npm run deploy`

## ライセンス

使用ライブラリ（すべて商用利用可）: React（MIT）、pdfjs-dist（Apache-2.0）、Vite（MIT）、vite-plugin-pwa / Workbox（MIT）、Tailwind CSS（MIT）
