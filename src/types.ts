/** tree.json のフォルダ */
export interface DirNode {
  type: 'dir';
  name: string;
  path: string;
  children: TreeNode[];
}

/** tree.json の資料ファイル */
export interface FileNode {
  type: 'file';
  name: string;
  path: string;
  ext: string;
  size: number;
}

export type TreeNode = DirNode | FileNode;

export interface TreeData {
  generatedAt: string;
  children: TreeNode[];
}

/** 資料の URL（日本語名はパス区切りごとにエンコード） */
export function docUrl(path: string): string {
  return `${import.meta.env.BASE_URL}docs/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export function kindOf(ext: string): 'pdf' | 'html' | 'image' | 'other' {
  const e = ext.toLowerCase();
  if (e === 'pdf') return 'pdf';
  if (e === 'html') return 'html';
  if (['png', 'jpg', 'jpeg', 'webp'].includes(e)) return 'image';
  return 'other';
}
