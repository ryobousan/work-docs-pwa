/**
 * PWA の更新制御
 * ・更新確認はアプリ起動時（Service Worker 登録時）のみブラウザが自動で行う。
 * ・新しい版は裏で全資料ごと取得（取得途中で切れたら前の版のまま）。
 * ・取得完了時、ツリー画面なら即切り替え（リロード）、資料表示中は切り替えず次回起動時に反映。
 * ・オフライン時は確認に失敗しても何も表示しない（エラーは握りつぶす）。
 */
import { registerSW } from 'virtual:pwa-register';

export type UpdateCheckResult = 'offline' | 'latest' | 'found' | 'applying' | 'deferred' | 'failed';

interface PwaOptions {
  /** 今すぐ切り替えてよいか（資料を開いていなければ true） */
  canApplyNow: () => boolean;
  /** 資料表示中のため次回起動時に反映する、となったとき */
  onDeferred: () => void;
  /** 初回インストールでオフライン利用の準備ができたとき */
  onOfflineReady: () => void;
  /** 新しい版の取得が途中で失敗したとき（前の版のまま使える） */
  onInstallFailed: () => void;
}

let registration: ServiceWorkerRegistration | undefined;
let updateSW: ((reloadPage?: boolean) => Promise<void>) | undefined;
let options: PwaOptions | undefined;
let started = false;

export function initPwa(opts: PwaOptions): void {
  if (started || !('serviceWorker' in navigator)) return;
  started = true;
  options = opts;
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      // 新しい版のインストール（全資料のプリキャッシュ）が完了し、待機中
      if (opts.canApplyNow()) {
        void updateSW?.(true); // 待機中の版へ切り替えてリロード
      } else {
        opts.onDeferred(); // 表示中は切り替えない。アプリを閉じれば次回起動時に有効になる
      }
    },
    onOfflineReady() {
      opts.onOfflineReady();
    },
    onRegisteredSW(_swUrl, r) {
      registration = r;
    },
    onRegisterError() {
      // オフライン等での失敗は表示しない
    },
  });
}

/** 取得中の新しい版が途中で失敗（redundant）したら知らせる */
function watchInstalling(sw: ServiceWorker | null) {
  if (!sw) return;
  const on = () => {
    if (sw.state === 'redundant') {
      sw.removeEventListener('statechange', on);
      options?.onInstallFailed();
    } else if (sw.state === 'installed' || sw.state === 'activated') {
      sw.removeEventListener('statechange', on);
    }
  };
  sw.addEventListener('statechange', on);
}

/** 「更新確認」ボタン用 */
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  if (!navigator.onLine) return 'offline';
  if (!('serviceWorker' in navigator)) return 'failed';
  try {
    // オフライン起動などで登録情報を取れていなければ取り直す
    registration ??= (await navigator.serviceWorker.getRegistration()) ?? undefined;
  } catch {
    /* 取れなければ下で failed */
  }
  if (!registration) return 'failed';

  // 既に取得済みで待機中の版がある（資料表示中に保留したもの）
  if (registration.waiting) {
    if (options?.canApplyNow()) {
      void updateSW?.(true);
      return 'applying';
    }
    return 'deferred';
  }
  try {
    await registration.update();
  } catch {
    return navigator.onLine ? 'failed' : 'offline';
  }
  if (registration.installing) {
    watchInstalling(registration.installing);
    return 'found'; // 取得完了時に onNeedRefresh が呼ばれる
  }
  if (registration.waiting) {
    if (options?.canApplyNow()) {
      void updateSW?.(true);
      return 'applying';
    }
    return 'deferred';
  }
  return 'latest';
}
