// public/docs/ を再帰スキャンして public/tree.json を生成する（prebuild で自動実行）
// ・対象拡張子: .pdf .html .png .jpg .jpeg .webp
// ・隠しファイル（.gitkeep 等）は除外。空フォルダはツリーに残す
// ・並び順は先頭番号による自然順（昇順）
// ・濁点分離（NFD）の名前・記号入りの名前・大文字拡張子は、オフラインで開けなくなるためエラーで止める
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS_DIR = path.join(ROOT, 'public', 'docs');
const OUT_FILE = path.join(ROOT, 'public', 'tree.json');
const EXTS = new Set(['.pdf', '.html', '.png', '.jpg', '.jpeg', '.webp']);

const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });

// URL・オフラインキャッシュで不一致の原因になる記号（CLAUDE.md 5章「記号を使わない」をビルド時に強制）
const FORBIDDEN = /[#?%&+,;=@$:[\]\\'"<>|*]/;
const problems = [];

/** 名前の検査。問題があれば problems に積む（ビルドを止めて報告する） */
function checkName(name, relPath, isFile) {
  if (name !== name.normalize('NFC')) {
    problems.push(`濁点・半濁点が分離した文字（NFD）を含む: ${relPath}（名前を付け直してください）`);
  }
  if (FORBIDDEN.test(name)) {
    problems.push(`使えない記号を含む: ${relPath}（記号は使わず「と」等に置き換えてください）`);
  }
  if (isFile) {
    const ext = path.extname(name);
    if (ext !== ext.toLowerCase()) problems.push(`拡張子が大文字: ${relPath}（小文字にしてください）`);
  }
}

async function scan(absDir, relParts) {
  let entries;
  try {
    entries = await fs.readdir(absDir, { withFileTypes: true });
  } catch (err) {
    console.warn(`[WARN] フォルダを読めません: ${absDir} (${err.message})`);
    return [];
  }
  const children = [];
  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue; // .gitkeep 等の隠しファイル
    // 実ファイル名をそのまま使う（正規化すると URL・プリキャッシュと食い違うため、NFD は検査で止める）
    const name = ent.name;
    const abs = path.join(absDir, ent.name);
    const parts = [...relParts, name];
    if (ent.isDirectory()) {
      checkName(name, parts.join('/'), false);
      children.push({ type: 'dir', name, path: parts.join('/'), children: await scan(abs, parts) });
    } else if (ent.isFile()) {
      const ext = path.extname(name).toLowerCase();
      if (!EXTS.has(ext)) continue;
      checkName(name, parts.join('/'), true);
      const stat = await fs.stat(abs);
      children.push({ type: 'file', name, path: parts.join('/'), ext: ext.slice(1), size: stat.size });
    }
  }
  // フォルダ→ファイルの順、各々自然順
  children.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return collator.compare(a.name, b.name);
  });
  return children;
}

async function main() {
  await fs.mkdir(DOCS_DIR, { recursive: true });
  const children = await scan(DOCS_DIR, []);
  if (problems.length > 0) {
    console.error('[ERROR] 資料のファイル名・フォルダ名に問題があります。ビルドを中止しました。');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  const tree = { generatedAt: new Date().toISOString(), children };
  const tmp = `${OUT_FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(tree, null, 1), 'utf8');
  await fs.rename(tmp, OUT_FILE); // アトミック置換
  let files = 0;
  let dirs = 0;
  const walk = (list) => list.forEach((n) => (n.type === 'dir' ? (dirs++, walk(n.children)) : files++));
  walk(children);
  console.log(`[OK] tree.json を生成しました（フォルダ ${dirs} / 資料 ${files}）`);
}

main().catch((err) => {
  console.error('[ERROR] tree.json の生成に失敗しました:', err);
  process.exit(1);
});
