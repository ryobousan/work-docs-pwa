import { useCallback, useEffect, useRef, useState } from 'react';
import type { FileNode, TreeData } from './types';
import Tree from './components/Tree';
import Viewer from './components/Viewer';
import { checkForUpdate, initPwa } from './pwa';

/** 2ペイン表示に切り替える幅（Galaxy Tab S10+ 横向きは該当、スマホ・タブレット縦は単画面） */
const WIDE_QUERY = '(min-width: 900px)';

function useMediaQuery(q: string): boolean {
  const [match, setMatch] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [q]);
  return match;
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export default function App() {
  const [tree, setTree] = useState<TreeData | null>(null);
  const [treeError, setTreeError] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<FileNode | null>(null);
  const [query, setQuery] = useState('');
  const [treeOpen, setTreeOpen] = useState(true); // 2ペイン時のツリー開閉
  const [fullscreen, setFullscreen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const isWide = useMediaQuery(WIDE_QUERY);
  const online = useOnline();

  const selectedRef = useRef<FileNode | null>(null);
  selectedRef.current = selected;
  const pushedRef = useRef(false); // 「戻る」用に履歴を積んだか
  const noticeTimer = useRef(0);

  const showNotice = useCallback((msg: string | null, holdMs = 4000) => {
    window.clearTimeout(noticeTimer.current);
    setNotice(msg);
    if (msg && holdMs > 0) noticeTimer.current = window.setTimeout(() => setNotice(null), holdMs);
  }, []);

  // リロード直後に前回の「資料表示中」の履歴が残っていたら打ち消す（戻る操作のズレ防止）
  useEffect(() => {
    if ((history.state as { doc?: boolean } | null)?.doc) history.replaceState(null, '');
    return () => window.clearTimeout(noticeTimer.current);
  }, []);

  // 資料一覧の読み込み（オフライン時はプリキャッシュから）
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}tree.json`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<TreeData>;
      })
      .then(setTree)
      .catch(() => setTreeError(true));
  }, []);

  // PWA（更新確認は起動時のみ。資料表示中は切り替えない）
  useEffect(() => {
    initPwa({
      canApplyNow: () => selectedRef.current === null,
      onDeferred: () => showNotice('新しい版は次回起動時に反映されます', 0),
      onOfflineReady: () => showNotice('オフラインで使える準備ができました', 6000),
      onInstallFailed: () => showNotice('新しい版を取得できませんでした（今の版のまま使えます）'),
    });
  }, [showNotice]);

  // 端末の「戻る」で資料を閉じる
  const ignorePopRef = useRef(false);
  useEffect(() => {
    const onPop = () => {
      if (ignorePopRef.current) {
        ignorePopRef.current = false; // 「閉じる」ボタンで自分が戻したぶん
        return;
      }
      pushedRef.current = false;
      setSelected(null);
      setFullscreen(false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // ブラウザの全画面がジェスチャー等で解除されたら表示も戻す
  useEffect(() => {
    const on = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const toggleDir = useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const openFile = useCallback((f: FileNode) => {
    setSelected(f);
    if (!pushedRef.current) {
      history.pushState({ doc: true }, '');
      pushedRef.current = true;
    }
  }, []);

  const closeViewer = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    // 先に閉じてから履歴を1つ戻す（HTML 内のリンク移動で履歴が増えていても確実に閉じる）
    setSelected(null);
    setFullscreen(false);
    if (pushedRef.current) {
      pushedRef.current = false;
      ignorePopRef.current = true;
      history.back();
    }
  };

  const toggleFullscreen = () => {
    if (!fullscreen) {
      setFullscreen(true);
      // Android のステータスバー等も隠す（失敗してもアプリ内全画面で続行）
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
    } else {
      setFullscreen(false);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
  };

  const onCheckUpdate = async () => {
    if (checking) return;
    setChecking(true);
    showNotice('確認中…', 0);
    try {
      const r = await checkForUpdate();
      if (r === 'offline') showNotice('オフラインのため確認できません');
      else if (r === 'latest') showNotice('最新の状態です');
      else if (r === 'found') showNotice('新しい版を取得中です…', 60000);
      else if (r === 'applying') showNotice('新しい版に切り替えます…', 0);
      else if (r === 'deferred') showNotice('新しい版は次回起動時に反映されます', 0);
      else showNotice('確認できませんでした');
    } finally {
      setChecking(false);
    }
  };

  const offlineBadge = !online && (
    <span className="no-select pointer-events-none shrink-0 rounded bg-white/20 px-1.5 py-0.5 text-[10px] text-white">オフライン</span>
  );

  const showTree = isWide ? treeOpen && !fullscreen : !selected;

  // ---- 画面 ----
  const searchBar = (
    <header className="flex shrink-0 items-center gap-2 bg-[#1e3a5f] px-2 py-2 text-white" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
      {isWide && (
        <button
          type="button"
          onClick={() => setTreeOpen((v) => !v)}
          className="no-select flex h-10 w-10 shrink-0 items-center justify-center rounded active:bg-white/20"
          aria-label={treeOpen ? 'ツリーを閉じる' : 'ツリーを開く'}
        >
          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
          </svg>
        </button>
      )}
      <div className="relative flex-1">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => {
            if (isWide) setTreeOpen(true);
          }}
          placeholder="フォルダ名・資料名で検索"
          enterKeyHint="search"
          className="h-10 w-full rounded-lg border-0 bg-white/95 pl-3 pr-9 text-[16px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-300"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full text-slate-500 active:bg-slate-200"
            aria-label="検索語を消す"
          >
            ×
          </button>
        )}
      </div>
      {offlineBadge}
    </header>
  );

  const viewerBar = selected && (
    <div className="no-select flex h-11 shrink-0 items-center gap-1 border-b border-slate-300 bg-slate-100 px-1">
      <button type="button" onClick={closeViewer} className="flex h-10 items-center gap-1 rounded px-2 text-[15px] text-blue-800 active:bg-slate-300" aria-label="閉じる">
        <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
          <path d="M12.7 4.3a1 1 0 010 1.4L8.4 10l4.3 4.3a1 1 0 01-1.4 1.4l-5-5a1 1 0 010-1.4l5-5a1 1 0 011.4 0z" />
        </svg>
        {isWide ? '閉じる' : '一覧'}
      </button>
      <span className="min-w-0 flex-1 truncate px-1 text-[14px] text-slate-700" title={selected.path}>
        {selected.name}
      </span>
      <button type="button" onClick={toggleFullscreen} className="flex h-10 items-center gap-1 rounded px-2 text-[14px] text-slate-700 active:bg-slate-300" aria-label="全画面表示">
        <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
        </svg>
        全画面
      </button>
    </div>
  );

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden">
      {!fullscreen && (isWide || !selected) && searchBar}

      <div className="relative flex min-h-0 flex-1">
        {/* ツリー（スマホでは資料表示中も消さずに隠すだけ＝位置と開閉状態を保持） */}
        <aside
          className={
            isWide
              ? `${showTree ? 'flex' : 'hidden'} w-[320px] shrink-0 flex-col border-r border-slate-300 bg-white`
              : `absolute inset-0 flex flex-col bg-white ${showTree ? '' : 'invisible'}`
          }
          aria-hidden={!showTree}
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {tree ? (
              <Tree nodes={tree.children} expanded={expanded} onToggle={toggleDir} selectedPath={selected?.path ?? null} onSelect={openFile} query={query} />
            ) : (
              <p className="px-4 py-6 text-sm text-slate-500">{treeError ? '資料一覧を読み込めませんでした' : '読み込み中…'}</p>
            )}
          </div>
          <footer className="no-select flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 border-t border-slate-200 px-3 py-1.5 text-[11px] text-slate-400" style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom))' }}>
            {notice && <span className="mr-auto text-slate-500">{notice}</span>}
            <span>最終更新 {__BUILD_TIME__}</span>
            <button type="button" onClick={onCheckUpdate} disabled={checking} className="rounded border border-slate-300 px-2 py-1 text-slate-500 active:bg-slate-100 disabled:opacity-50">
              更新確認
            </button>
          </footer>
        </aside>

        {/* ビューア */}
        {(isWide || selected) && (
          <main className={`flex min-w-0 flex-1 flex-col bg-slate-200 ${fullscreen ? 'fixed inset-0 z-40' : isWide ? '' : 'absolute inset-0'}`}>
            {!fullscreen && viewerBar}
            <div className="relative min-h-0 flex-1">
              {selected ? (
                <Viewer file={selected} />
              ) : (
                <div className="flex h-full items-center justify-center px-6 text-center text-slate-500">左の一覧から資料を選んでください</div>
              )}
            </div>
            {fullscreen && (
              <button
                type="button"
                onClick={toggleFullscreen}
                className="no-select absolute left-3 top-3 z-50 flex h-10 items-center gap-1 rounded-full bg-slate-900/60 px-3 text-sm text-white active:bg-slate-900/80"
                style={{ marginTop: 'env(safe-area-inset-top)' }}
                aria-label="全画面を終了"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
                </svg>
                戻す
              </button>
            )}
          </main>
        )}
      </div>

      {/* ヘッダーが無い画面（スマホの資料表示・全画面）では左下に小さく表示 */}
      {!online && (fullscreen || (!isWide && selected)) && (
        <div
          className="no-select pointer-events-none fixed left-1 z-50 rounded bg-slate-700/80 px-1.5 py-0.5 text-[10px] text-white"
          style={{ bottom: 'max(0.25rem, env(safe-area-inset-bottom))' }}
        >
          オフライン
        </div>
      )}
    </div>
  );
}
