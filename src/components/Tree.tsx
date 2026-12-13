import { useMemo } from 'react';
import type { DirNode, FileNode, TreeNode } from '../types';
import { kindOf } from '../types';
import { normalizeForSearch } from '../normalize';

interface TreeProps {
  nodes: TreeNode[];
  expanded: Set<string>;
  onToggle: (path: string) => void;
  selectedPath: string | null;
  onSelect: (file: FileNode) => void;
  query: string;
}

/** 検索語で絞り込んだツリーを返す（フォルダ名が一致したら中身ごと残す） */
function filterTree(nodes: TreeNode[], q: string): TreeNode[] {
  const out: TreeNode[] = [];
  for (const n of nodes) {
    const hit = normalizeForSearch(n.name).includes(q);
    if (n.type === 'dir') {
      if (hit) {
        out.push(n);
      } else {
        const children = filterTree(n.children, q);
        if (children.length > 0) out.push({ ...n, children });
      }
    } else if (hit) {
      out.push(n);
    }
  }
  return out;
}

const noop = () => {};

export default function Tree({ nodes, expanded, onToggle, selectedPath, onSelect, query }: TreeProps) {
  const q = normalizeForSearch(query.trim());
  const searching = q.length > 0;
  const visible = useMemo(() => (searching ? filterTree(nodes, q) : nodes), [nodes, q, searching]);

  if (searching && visible.length === 0) {
    return <p className="px-4 py-6 text-sm text-slate-500">該当する資料・フォルダはありません</p>;
  }

  return (
    <ul className="no-select py-1" role="tree">
      {visible.map((n) => (
        <TreeItem
          key={n.path}
          node={n}
          depth={0}
          // 検索中はすべて展開して表示
          isOpen={(p) => searching || expanded.has(p)}
          // 検索中は全展開で表示するため開閉しない（検索解除後の開閉状態を崩さない）
          onToggle={searching ? noop : onToggle}
          selectedPath={selectedPath}
          onSelect={onSelect}
        />
      ))}
    </ul>
  );
}

interface ItemProps {
  node: TreeNode;
  depth: number;
  isOpen: (path: string) => boolean;
  onToggle: (path: string) => void;
  selectedPath: string | null;
  onSelect: (file: FileNode) => void;
}

function TreeItem({ node, depth, isOpen, onToggle, selectedPath, onSelect }: ItemProps) {
  const indent = { paddingLeft: `${8 + depth * 18}px` };
  if (node.type === 'dir') {
    return <DirItem dir={node} depth={depth} indent={indent} isOpen={isOpen} onToggle={onToggle} selectedPath={selectedPath} onSelect={onSelect} />;
  }
  const selected = node.path === selectedPath;
  return (
    <li role="treeitem" aria-selected={selected}>
      <button
        type="button"
        onClick={() => onSelect(node)}
        style={indent}
        className={`flex w-full min-h-[44px] items-center gap-2 pr-3 text-left text-[15px] ${
          selected ? 'bg-blue-100 text-blue-900' : 'active:bg-slate-200'
        }`}
      >
        <span className="w-4 shrink-0" />
        <FileBadge ext={node.ext} />
        <span className="break-all py-2">{node.name}</span>
      </button>
    </li>
  );
}

function DirItem({
  dir,
  depth,
  indent,
  isOpen,
  onToggle,
  selectedPath,
  onSelect,
}: Omit<ItemProps, 'node'> & { dir: DirNode; indent: React.CSSProperties }) {
  const open = isOpen(dir.path);
  return (
    <li role="treeitem" aria-expanded={open}>
      <button
        type="button"
        onClick={() => onToggle(dir.path)}
        style={indent}
        className="flex w-full min-h-[44px] items-center gap-2 pr-3 text-left text-[15px] font-medium active:bg-slate-200"
      >
        <svg className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden>
          <path d="M7 4l6 6-6 6V4z" />
        </svg>
        <svg className="h-5 w-5 shrink-0 text-amber-500" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          {open ? (
            <path d="M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v1H7.5a2 2 0 00-1.9 1.4L3 18V6zm3.5 5h15l-2.6 7.4A2 2 0 0117 20H4l2.5-9z" />
          ) : (
            <path d="M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V6z" />
          )}
        </svg>
        <span className="break-all py-2">{dir.name}</span>
      </button>
      {open && (
        <ul role="group">
          {dir.children.length === 0 ? (
            <li className="min-h-[36px] py-2 text-sm text-slate-400" style={{ paddingLeft: `${8 + (depth + 1) * 18 + 24}px` }}>
              資料未登録
            </li>
          ) : (
            dir.children.map((c) => (
              <TreeItem key={c.path} node={c} depth={depth + 1} isOpen={isOpen} onToggle={onToggle} selectedPath={selectedPath} onSelect={onSelect} />
            ))
          )}
        </ul>
      )}
    </li>
  );
}

function FileBadge({ ext }: { ext: string }) {
  const kind = kindOf(ext);
  const style =
    kind === 'pdf' ? 'bg-red-600' : kind === 'html' ? 'bg-emerald-600' : kind === 'image' ? 'bg-sky-600' : 'bg-slate-500';
  const label = kind === 'pdf' ? 'PDF' : kind === 'html' ? 'HTML' : kind === 'image' ? '画像' : ext.toUpperCase();
  return <span className={`shrink-0 rounded px-1 py-0.5 text-[10px] font-bold leading-none text-white ${style}`}>{label}</span>;
}
