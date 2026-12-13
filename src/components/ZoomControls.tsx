/** 右下の拡大縮小・ページ送りボタン */
interface Props {
  zoomPct: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  page?: { current: number; total: number; go: (n: number) => void };
}

const btn =
  'flex h-10 min-w-10 items-center justify-center rounded-full bg-slate-900/70 px-2 text-white text-lg active:bg-slate-900/90 disabled:opacity-30';

export default function ZoomControls({ zoomPct, onZoomIn, onZoomOut, onReset, page }: Props) {
  return (
    <div className="no-select pointer-events-none absolute bottom-3 right-3 flex flex-col items-end gap-2">
      {page && (
        <div className="pointer-events-auto flex items-center gap-1">
          <button type="button" className={btn} onClick={() => page.go(page.current - 1)} disabled={page.current <= 1} aria-label="前のページ">
            ‹
          </button>
          <span className="rounded-full bg-slate-900/70 px-3 py-2 text-sm tabular-nums text-white">
            {page.current} / {page.total}
          </span>
          <button type="button" className={btn} onClick={() => page.go(page.current + 1)} disabled={page.current >= page.total} aria-label="次のページ">
            ›
          </button>
        </div>
      )}
      <div className="pointer-events-auto flex items-center gap-1">
        <button type="button" className={btn} onClick={onZoomOut} aria-label="縮小">
          −
        </button>
        <button type="button" className={`${btn} text-sm tabular-nums`} onClick={onReset} aria-label="幅に合わせる">
          {zoomPct}%
        </button>
        <button type="button" className={btn} onClick={onZoomIn} aria-label="拡大">
          ＋
        </button>
      </div>
    </div>
  );
}
