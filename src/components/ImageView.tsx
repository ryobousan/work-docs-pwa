/** 画像ビューア（PDF と同じピンチ拡大・パン） */
import { useCallback, useRef, useState } from 'react';
import ZoomPane from './ZoomPane';
import type { ZoomApi } from './ZoomPane';
import ZoomControls from './ZoomControls';

export default function ImageView({ url, alt }: { url: string; alt: string }) {
  const apiRef = useRef<ZoomApi | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [error, setError] = useState(false);
  const onReady = useCallback((api: ZoomApi) => {
    apiRef.current = api;
  }, []);

  if (error) {
    return <div className="flex h-full items-center justify-center text-slate-600">画像を開けませんでした</div>;
  }
  return (
    <div className="relative h-full w-full">
      <ZoomPane onReady={onReady} onZoomChange={(z) => setZoomPct(Math.round(z * 100))}>
        {({ zoom, baseWidth }) => (
          <img
            src={url}
            alt={alt}
            draggable={false}
            onError={() => setError(true)}
            className="block select-none bg-white shadow"
            style={{ width: baseWidth * zoom, height: 'auto' }}
          />
        )}
      </ZoomPane>
      <ZoomControls
        zoomPct={zoomPct}
        onZoomIn={() => apiRef.current?.zoomBy(1.5)}
        onZoomOut={() => apiRef.current?.zoomBy(1 / 1.5)}
        onReset={() => apiRef.current?.reset()}
      />
    </div>
  );
}
