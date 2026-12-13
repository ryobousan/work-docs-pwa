/**
 * ピンチ拡大縮小・ダブルタップ拡大・パン（慣性つき）に対応したスクロール領域
 * ・倍率 1 = 表示幅に合わせた大きさ（幅フィット）
 * ・ピンチ中は CSS transform で軽く拡大し、指を離したときに倍率を確定して再描画する
 * ・PC ではホイールでスクロール、Ctrl＋ホイールで拡大縮小
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 8;
const PADDING = 8; // 資料の周囲の余白（px）

export interface ZoomRenderArgs {
  zoom: number;
  /** 倍率 1 のときの資料幅（css px） */
  baseWidth: number;
  /** スクロール要素（PDF の可視判定に使う） */
  scrollEl: HTMLDivElement | null;
  /** ピンチ操作中か（重い再描画を控える） */
  gesturing: boolean;
}

interface ZoomPaneProps {
  children: (args: ZoomRenderArgs) => ReactNode;
  /** 外部（ページ送りボタン等）から操作するためのハンドル */
  onReady?: (api: ZoomApi) => void;
  /** 倍率表示などに使う */
  onZoomChange?: (zoom: number) => void;
}

export interface ZoomApi {
  zoomBy: (factor: number) => void;
  reset: () => void;
  scrollToY: (contentY: number) => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Pending {
  fx: number; // 拡大前の資料座標（css px）
  fy: number;
  relX: number; // 確定後にその点を置く画面位置（スクロール要素内）
  relY: number;
  k: number; // 倍率比
}

export default function ZoomPane({ children, onReady, onZoomChange }: ZoomPaneProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const [baseWidth, setBaseWidth] = useState(0);
  const [gesturing, setGesturing] = useState(false);
  const pendingRef = useRef<Pending | null>(null);

  // 表示幅の監視（回転・2ペインの開閉に追従）
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setScrollEl(el);
    const update = () => setBaseWidth(Math.max(100, el.clientWidth - PADDING * 2));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** 画面上の点（client 座標）を中心に倍率を変更する */
  const zoomAt = useCallback((newZoomRaw: number, clientX: number, clientY: number, relTarget?: { x: number; y: number }) => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const cur = zoomRef.current;
    const newZoom = clamp(newZoomRaw, MIN_ZOOM, MAX_ZOOM);
    const rect = el.getBoundingClientRect();
    const relX = clientX - rect.left;
    const relY = clientY - rect.top;
    pendingRef.current = {
      fx: el.scrollLeft + relX - content.offsetLeft,
      fy: el.scrollTop + relY - content.offsetTop,
      relX: relTarget ? relTarget.x : relX,
      relY: relTarget ? relTarget.y : relY,
      k: newZoom / cur,
    };
    zoomRef.current = newZoom;
    setZoom(newZoom);
    if (newZoom === cur) {
      // 倍率が変わらなくても transform の解除とスクロール位置の反映は行う
      applyPending();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyPending = () => {
    const el = scrollRef.current;
    const content = contentRef.current;
    const p = pendingRef.current;
    if (!el || !content) return;
    content.style.transform = '';
    content.style.transformOrigin = '';
    if (!p) return;
    pendingRef.current = null;
    el.scrollLeft = content.offsetLeft + p.fx * p.k - p.relX;
    el.scrollTop = content.offsetTop + p.fy * p.k - p.relY;
  };

  // 倍率確定後（再レイアウト後・描画前）にスクロール位置を合わせる
  useLayoutEffect(() => {
    applyPending();
    onZoomChange?.(zoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  // 外部操作用 API
  useEffect(() => {
    if (!onReady) return;
    onReady({
      zoomBy: (f) => {
        const el = scrollRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        zoomAt(zoomRef.current * f, r.left + r.width / 2, r.top + r.height / 2);
      },
      reset: () => {
        const el = scrollRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        // 現在画面上端にある位置を保ったまま幅フィットへ
        zoomAt(1, r.left, r.top, { x: 0, y: 0 });
        requestAnimationFrame(() => (el.scrollLeft = 0));
      },
      scrollToY: (y) => {
        const el = scrollRef.current;
        const content = contentRef.current;
        if (!el || !content) return;
        el.scrollTop = content.offsetTop + y - PADDING;
      },
    });
  }, [onReady, zoomAt]);

  // ---- タッチ・ペン・マウス操作 ----
  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;

    type Pt = { x: number; y: number };
    const pointers = new Map<number, Pt>();
    // ピンチは最初の2本の指だけで行う（手のひら・3本目の指は無視）
    let pinch: {
      ids: [number, number];
      startDist: number;
      startMidX: number;
      startMidY: number;
      relX: number;
      relY: number;
      s: number;
      dx: number;
      dy: number;
    } | null = null;
    let samples: { t: number; x: number; y: number }[] = [];
    let inertiaId = 0;
    let lastTap: { t: number; x: number; y: number } | null = null;
    let downInfo: { t: number; x: number; y: number; moved: boolean } | null = null;

    const stopInertia = () => {
      if (inertiaId) cancelAnimationFrame(inertiaId);
      inertiaId = 0;
    };

    const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

    const beginPinch = () => {
      const [[idA, a], [idB, b]] = [...pointers.entries()];
      const rect = el.getBoundingClientRect();
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const relX = midX - rect.left;
      const relY = midY - rect.top;
      const fx = el.scrollLeft + relX - content.offsetLeft;
      const fy = el.scrollTop + relY - content.offsetTop;
      pinch = { ids: [idA, idB], startDist: Math.max(10, dist(a, b)), startMidX: midX, startMidY: midY, relX, relY, s: 1, dx: 0, dy: 0 };
      content.style.transformOrigin = `${fx}px ${fy}px`;
      lastTap = null;
      downInfo = null;
      samples = [];
      setGesturing(true);
    };

    /** commit=true で倍率を確定、false（中断）なら元の表示に戻す */
    const endPinch = (commit: boolean) => {
      if (!pinch) return;
      const p = pinch;
      pinch = null;
      setGesturing(false);
      if (!commit || Math.abs(p.s - 1) < 0.01) {
        content.style.transform = '';
        content.style.transformOrigin = '';
        if (commit) {
          el.scrollLeft -= p.dx;
          el.scrollTop -= p.dy;
        }
        return;
      }
      const rect = el.getBoundingClientRect();
      zoomAt(zoomRef.current * p.s, rect.left + p.relX, rect.top + p.relY, { x: p.relX + p.dx, y: p.relY + p.dy });
    };

    const resetAll = () => {
      pointers.clear();
      endPinch(false);
      samples = [];
      downInfo = null;
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      stopInertia();
      try {
        el.setPointerCapture(e.pointerId); // 指が領域外へ出ても追従
      } catch {
        /* 取得できなくても操作は続ける */
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch) return; // 3本目以降は無視
      if (pointers.size === 1) {
        downInfo = { t: e.timeStamp, x: e.clientX, y: e.clientY, moved: false };
        samples = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }];
      } else if (pointers.size === 2) {
        beginPinch();
      }
    };

    const onMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      pointers.set(e.pointerId, cur);
      if (downInfo && dist(cur, downInfo) > 10) downInfo.moved = true;

      if (pinch) {
        const a = pointers.get(pinch.ids[0]);
        const b = pointers.get(pinch.ids[1]);
        if (!a || !b) return;
        const z = zoomRef.current;
        const s = clamp(dist(a, b) / pinch.startDist, MIN_ZOOM / z, MAX_ZOOM / z);
        pinch.s = s;
        pinch.dx = (a.x + b.x) / 2 - pinch.startMidX;
        pinch.dy = (a.y + b.y) / 2 - pinch.startMidY;
        content.style.transform = `translate(${pinch.dx}px, ${pinch.dy}px) scale(${s})`;
        return;
      }
      if (pointers.size === 1) {
        // 倍率確定の直後（スクロール位置の反映前）はパンしない（跳ね防止）
        if (pendingRef.current) return;
        el.scrollLeft -= cur.x - prev.x;
        el.scrollTop -= cur.y - prev.y;
        samples.push({ t: e.timeStamp, x: cur.x, y: cur.y });
        if (samples.length > 6) samples.shift();
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);

      if (e.type !== 'pointerup') {
        // キャンセル・キャプチャ喪失（端スワイプ・通知の引き出し等）は、確定せずすべて初期化
        resetAll();
        return;
      }
      if (pinch) {
        if (pinch.ids.includes(e.pointerId)) {
          endPinch(true);
          // 残った指でそのままパンできるよう基準を取り直す
          const rest = [...pointers.values()][0];
          samples = rest ? [{ t: e.timeStamp, ...rest }] : [];
        }
        return;
      }
      if (pointers.size > 0) return;

      // ダブルタップ判定（タッチ・ペンのみ）
      if (downInfo && !downInfo.moved && e.pointerType !== 'mouse') {
        const now = e.timeStamp;
        const pt = { x: e.clientX, y: e.clientY };
        if (lastTap && now - lastTap.t < 320 && dist(lastTap, pt) < 40) {
          lastTap = null;
          downInfo = null;
          const target = zoomRef.current < 1.5 ? 2.5 : 1;
          zoomAt(target, e.clientX, e.clientY);
          return;
        }
        lastTap = { t: now, ...pt };
      }
      downInfo = null;

      // 慣性スクロール
      if (samples.length >= 2) {
        const first = samples[0];
        const last = samples[samples.length - 1];
        const dt = last.t - first.t;
        if (dt >= 8 && e.timeStamp - last.t < 80) {
          const MAX_V = 3; // px/ms
          let vx = clamp((last.x - first.x) / dt, -MAX_V, MAX_V);
          let vy = clamp((last.y - first.y) / dt, -MAX_V, MAX_V);
          let prevT = performance.now();
          const step = (t: number) => {
            const d = Math.min(32, t - prevT);
            prevT = t;
            el.scrollLeft -= vx * d;
            el.scrollTop -= vy * d;
            const decay = Math.pow(0.95, d / 16);
            vx *= decay;
            vy *= decay;
            if (Math.abs(vx) + Math.abs(vy) > 0.02) inertiaId = requestAnimationFrame(step);
            else inertiaId = 0;
          };
          inertiaId = requestAnimationFrame(step);
        }
      }
      samples = [];
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return; // 通常ホイールは標準スクロール
      e.preventDefault();
      zoomAt(zoomRef.current * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('lostpointercapture', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      stopInertia();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('lostpointercapture', onUp);
      el.removeEventListener('wheel', onWheel);
    };
  }, [zoomAt]);

  return (
    <div
      ref={scrollRef}
      className="relative h-full w-full overflow-auto bg-slate-500/90"
      style={{ touchAction: 'none', overscrollBehavior: 'contain' }}
    >
      <div
        ref={contentRef}
        style={{
          width: baseWidth * zoom,
          margin: `${PADDING}px auto`,
          willChange: gesturing ? 'transform' : undefined,
        }}
      >
        {baseWidth > 0 && children({ zoom, baseWidth, scrollEl, gesturing })}
      </div>
    </div>
  );
}
