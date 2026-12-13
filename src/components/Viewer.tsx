/** 統合ビューア：拡張子に応じて PDF / HTML / 画像を切り替える */
import type { FileNode } from '../types';
import { docUrl, kindOf } from '../types';
import PdfView from './PdfView';
import ImageView from './ImageView';

export default function Viewer({ file }: { file: FileNode }) {
  const url = docUrl(file.path);
  switch (kindOf(file.ext)) {
    case 'pdf':
      return <PdfView key={url} url={url} />;
    case 'image':
      return <ImageView key={url} url={url} alt={file.name} />;
    case 'html':
      // スクリプトは実行させない（allow-scripts なし）。同一オリジン扱いでオフラインキャッシュから読む
      // ※ allow-scripts と allow-same-origin の併用は厳禁（サンドボックスが無効になる）
      return (
        <iframe
          key={url}
          src={url}
          title={file.name}
          sandbox="allow-same-origin"
          referrerPolicy="no-referrer"
          className="h-full w-full border-0 bg-white"
        />
      );
    default:
      return <div className="flex h-full items-center justify-center text-slate-600">この形式は表示できません</div>;
  }
}
