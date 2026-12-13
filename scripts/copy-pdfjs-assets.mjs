// pdf.js の文字マップ（cmaps）と標準フォント（standard_fonts）を public/pdfjs/ へコピーする
// フォント非埋め込みの日本語PDFもオフラインで正しく表示するため（プリキャッシュ対象）
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'node_modules', 'pdfjs-dist');
const DEST = path.join(ROOT, 'public', 'pdfjs');

async function main() {
  for (const sub of ['cmaps', 'standard_fonts']) {
    const from = path.join(SRC, sub);
    const to = path.join(DEST, sub);
    await fs.rm(to, { recursive: true, force: true });
    await fs.mkdir(to, { recursive: true });
    await fs.cp(from, to, {
      recursive: true,
      // ライセンス文書以外の不要ファイルは除外
      filter: (p) => !p.endsWith('.md'),
    });
  }
  console.log('[OK] pdf.js の cmaps / standard_fonts をコピーしました');
}

main().catch((err) => {
  console.error('[ERROR] pdf.js アセットのコピーに失敗しました:', err);
  process.exit(1);
});
