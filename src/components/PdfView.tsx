/**
 * PDF ビューア（pdfjs-dist）
 * ・各ページを幅フィット×倍率で表示。devicePixelRatio を考慮して高精細に描画
 * ・画面付近のページだけ描画し、離れたページは解放（メモリ節約）
 * ・高倍率で全体描画が大きくなりすぎる場合は、見えている範囲だけを原寸の精細さで重ね描き
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import ZoomPane from './ZoomPane';
import type { ZoomApi } from './ZoomPane';
import ZoomControls from './ZoomControls';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const PAGE_GAP = 8; // ページ間の余白（css px）
const MAX_BASE_PIXELS = 8_000_000; // ページ全体描画の上限画素数（端末メモリ保護）
const MAX_DETAIL_PIXELS = 12_000_000;
const MAX_CANVAS_EDGE = 4096; // 一部 Android GPU のテクスチャ上限（片辺）

/** 描画済み canvas のメモリを確実に解放してから取り除く */
function releaseCanvases(holder: HTMLElement | null) {
  if (!holder) return;
  holder.querySelectorAll('canvas').forEach((c) => {
    c.width = 0;
    c.height = 0;
  });
  holder.replaceChildren();
}

/** 新しい canvas に差し替え（古い canvas は解放） */
function swapCanvas(holder: HTMLElement | null, canvas: HTMLCanvasElement) {
  if (!holder) {
    canvas.width = 0;
    canvas.height = 0;
    return;
  }
  const old = [...holder.querySelectorAll('canvas')];
  holder.replaceChildren(canvas);
  old.forEach((c) => {
    c.width = 0;
    c.height = 0;
  });
}

interface PageSize {
  w: number; // PDF 単位（scale 1）
  h: number;
}

export default function PdfView({ url }: { url: string }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoomPct, setZoomPct] = useState(100);
  const apiRef = useRef<ZoomApi | null>(null);
  const layoutRef = useRef<{ tops: number[]; heights: number[] }>({ tops: [], heights: [] });

  // PDF 読み込み
  useEffect(() => {
    let cancelled = false;
    setDoc(null);
    setSizes([]);
    setError(null);
    setCurrentPage(1);
    const base = import.meta.env.BASE_URL;
    const task = pdfjsLib.getDocument({
      url,
      cMapUrl: `${base}pdfjs/cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${base}pdfjs/standard_fonts/`,
    });
    task.promise
      .then(async (pdf) => {
        if (cancelled) return;
        const list: PageSize[] = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          if (cancelled) return; // 別の資料へ切り替えた
          const page = await pdf.getPage(i);
          const vp = page.getViewport({ scale: 1 });
          list.push({ w: vp.width, h: vp.height });
        }
        if (cancelled) return;
        setSizes(list);
        setDoc(pdf);
      })
      .catch((err) => {
        if (!cancelled && (err as Error)?.name !== 'AbortException') {
          console.error(err);
          setError('PDFを開けませんでした');
        }
      });
    return () => {
      cancelled = true;
      void task.destroy(); // 読み込み済みの文書もまとめて破棄される
    };
  }, [url]);

  const onReady = useCallback((api: ZoomApi) => {
    apiRef.current = api;
  }, []);

  const goPage = (n: number) => {
    const p = Math.min(Math.max(1, n), sizes.length);
    const top = layoutRef.current.tops[p - 1];
    if (top !== undefined) apiRef.current?.scrollToY(top);
  };

  if (error) {
    return <div className="flex h-full items-center justify-center text-slate-600">{error}</div>;
  }
  if (!doc || sizes.length === 0) {
    return <div className="flex h-full items-center justify-center text-slate-500">読み込み中…</div>;
  }

  return (
    <div className="relative h-full w-full">
      <ZoomPane onReady={onReady} onZoomChange={(z) => setZoomPct(Math.round(z * 100))}>
        {({ zoom, baseWidth, scrollEl, gesturing }) => {
          // ページの配置を計算（各ページを幅フィット）
          const tops: number[] = [];
          const heights: number[] = [];
          let y = 0;
          for (const s of sizes) {
            const h = (s.h * baseWidth * zoom) / s.w;
            tops.push(y);
            heights.push(h);
            y += h + PAGE_GAP;
          }
          layoutRef.current = { tops, heights };
          return (
            <PageScroller scrollEl={scrollEl} tops={tops} heights={heights} onPage={setCurrentPage}>
              {sizes.map((s, i) => (
                <PdfPage
                  key={i}
                  doc={doc}
                  pageNo={i + 1}
                  cssWidth={baseWidth * zoom}
                  cssHeight={heights[i]}
                  pdfScale={(baseWidth * zoom) / s.w}
                  scrollEl={scrollEl}
                  gesturing={gesturing}
                />
              ))}
            </PageScroller>
          );
        }}
      </ZoomPane>
      <ZoomControls
        zoomPct={zoomPct}
        onZoomIn={() => apiRef.current?.zoomBy(1.5)}
        onZoomOut={() => apiRef.current?.zoomBy(1 / 1.5)}
        onReset={() => apiRef.current?.reset()}
        page={sizes.length > 1 ? { current: currentPage, total: sizes.length, go: goPage } : undefined}
      />
    </div>
  );
}

/** スクロール位置から現在ページを求める */
function PageScroller({
  scrollEl,
  tops,
  heights,
  onPage,
  children,
}: {
  scrollEl: HTMLDivElement | null;
  tops: number[];
  heights: number[];
  onPage: (n: number) => void;
  children: React.ReactNode;
}) {
  const ref = useRef({ tops, heights });
  ref.current = { tops, heights };
  useEffect(() => {
    if (!scrollEl) return;
    const update = () => {
      const mid = scrollEl.scrollTop + scrollEl.clientHeight / 3;
      const { tops: t } = ref.current;
      let n = 1;
      for (let i = 0; i < t.length; i++) if (t[i] <= mid) n = i + 1;
      onPage(n);
    };
    update();
    scrollEl.addEventListener('scroll', update, { passive: true });
    return () => scrollEl.removeEventListener('scroll', update);
  }, [scrollEl, onPage]);
  return <div className="flex flex-col" style={{ gap: PAGE_GAP }}>{children}</div>;
}

interface PdfPageProps {
  doc: PDFDocumentProxy;
  pageNo: number;
  cssWidth: number;
  cssHeight: number;
  pdfScale: number; // PDF 単位 → css px
  scrollEl: HTMLDivElement | null;
  gesturing: boolean;
}

function PdfPage({ doc, pageNo, cssWidth, cssHeight, pdfScale, scrollEl, gesturing }: PdfPageProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const baseHolderRef = useRef<HTMLDivElement>(null);
  const detailHolderRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const pageRef = useRef<PDFPageProxy | null>(null);
  const baseTaskRef = useRef<RenderTask | null>(null);
  const detailTaskRef = useRef<RenderTask | null>(null);
  const renderedScaleRef = useRef(0);
  const cappedRef = useRef(false);

  const getPage = useCallback(async () => {
    if (!pageRef.current) pageRef.current = await doc.getPage(pageNo);
    return pageRef.current;
  }, [doc, pageNo]);

  // 画面付近に来たら描画対象にする
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !scrollEl) return;
    const io = new IntersectionObserver((entries) => setVisible(entries[0].isIntersecting), {
      root: scrollEl,
      rootMargin: '100% 50%',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [scrollEl]);

  // ページ全体の描画
  useEffect(() => {
    if (!visible) {
      // 離れたら解放
      baseTaskRef.current?.cancel();
      detailTaskRef.current?.cancel();
      releaseCanvases(baseHolderRef.current);
      releaseCanvases(detailHolderRef.current);
      pageRef.current?.cleanup();
      renderedScaleRef.current = 0;
      return;
    }
    if (gesturing) return; // ピンチ中は CSS 拡大で代用
    const dpr = window.devicePixelRatio || 1;
    let scale = pdfScale * dpr;
    const pageW = cssWidth / pdfScale;
    const pageH = cssHeight / pdfScale;
    const pixels = pageW * scale * pageH * scale;
    const edgeScale = MAX_CANVAS_EDGE / Math.max(pageW, pageH);
    cappedRef.current = pixels > MAX_BASE_PIXELS || scale > edgeScale;
    if (cappedRef.current) scale = Math.min(scale, Math.sqrt(MAX_BASE_PIXELS / (pageW * pageH)), edgeScale);
    if (Math.abs(scale - renderedScaleRef.current) < 1e-3) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const page = await getPage();
        if (cancelled) return;
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        baseTaskRef.current?.cancel();
        const task = page.render({ canvasContext: ctx, viewport: vp, background: '#ffffff' });
        baseTaskRef.current = task;
        await task.promise;
        if (cancelled) {
          canvas.width = 0;
          canvas.height = 0;
          return;
        }
        swapCanvas(baseHolderRef.current, canvas); // 描き終えてから差し替え（白くちらつかない）
        renderedScaleRef.current = scale;
      } catch (err) {
        if ((err as Error)?.name !== 'RenderingCancelledException') console.error(err);
      }
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      baseTaskRef.current?.cancel();
    };
  }, [visible, gesturing, pdfScale, cssWidth, cssHeight, getPage]);

  // 高倍率時：見えている範囲だけ精細に重ね描き
  useEffect(() => {
    detailTaskRef.current?.cancel();
    releaseCanvases(detailHolderRef.current);
    if (!visible || gesturing || !scrollEl) return;
    let timer = 0;
    let disposed = false;
    const renderDetail = async () => {
      if (!cappedRef.current || disposed) {
        releaseCanvases(detailHolderRef.current);
        return;
      }
      const wrap = wrapRef.current;
      if (!wrap) return;
      const r = wrap.getBoundingClientRect();
      const v = scrollEl.getBoundingClientRect();
      const x0 = Math.max(0, v.left - r.left);
      const y0 = Math.max(0, v.top - r.top);
      const x1 = Math.min(r.width, v.right - r.left);
      const y1 = Math.min(r.height, v.bottom - r.top);
      if (x1 <= x0 || y1 <= y0) {
        releaseCanvases(detailHolderRef.current);
        return;
      }
      let dpr = window.devicePixelRatio || 1;
      const area = (x1 - x0) * (y1 - y0) * dpr * dpr;
      if (area > MAX_DETAIL_PIXELS) dpr *= Math.sqrt(MAX_DETAIL_PIXELS / area);
      const edge = Math.max(x1 - x0, y1 - y0) * dpr;
      if (edge > MAX_CANVAS_EDGE) dpr *= MAX_CANVAS_EDGE / edge;
      try {
        const page = await getPage();
        if (disposed) return;
        const vp = page.getViewport({ scale: pdfScale * dpr });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.ceil((x1 - x0) * dpr));
        canvas.height = Math.max(1, Math.ceil((y1 - y0) * dpr));
        canvas.style.cssText = `position:absolute;left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px;`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        detailTaskRef.current?.cancel();
        const task = page.render({
          canvasContext: ctx,
          viewport: vp,
          transform: [1, 0, 0, 1, -x0 * dpr, -y0 * dpr],
          background: '#ffffff',
        });
        detailTaskRef.current = task;
        await task.promise;
        if (disposed) {
          canvas.width = 0;
          canvas.height = 0;
          return;
        }
        swapCanvas(detailHolderRef.current, canvas);
      } catch (err) {
        if ((err as Error)?.name !== 'RenderingCancelledException') console.error(err);
      }
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(renderDetail, 180);
    };
    schedule();
    scrollEl.addEventListener('scroll', schedule, { passive: true });
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      scrollEl.removeEventListener('scroll', schedule);
      detailTaskRef.current?.cancel();
    };
  }, [visible, gesturing, scrollEl, pdfScale, cssWidth, cssHeight, getPage]);

  // ページ破棄時に描画中タスクを止める
  useEffect(
    () => () => {
      baseTaskRef.current?.cancel();
      detailTaskRef.current?.cancel();
      releaseCanvases(baseHolderRef.current);
      releaseCanvases(detailHolderRef.current);
    },
    [],
  );

  return (
    <div ref={wrapRef} className="relative overflow-hidden bg-white shadow" style={{ width: cssWidth, height: cssHeight }}>
      <div ref={baseHolderRef} className="absolute inset-0" />
      <div ref={detailHolderRef} className="absolute inset-0" />
    </div>
  );
}
