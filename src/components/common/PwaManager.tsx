import { useEffect } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useUIStore, type BeforeInstallPromptEvent } from '../../store/useUIStore';

/**
 * PWA の Service Worker 更新通知（prompt型）と
 * インストールイベント（beforeinstallprompt）を統括管理するコンポーネント
 */
export function PwaManager() {
  const setDeferredInstallPrompt = useUIStore((s) => s.setDeferredInstallPrompt);
  const showToast = useUIStore((s) => s.showToast);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onOfflineReady() {
      showToast('オフラインプレイの準備が完了しました');
    },
  });

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, [setDeferredInstallPrompt]);

  if (!needRefresh) return null;

  return (
    <div className="fixed bottom-20 left-4 right-4 z-50 mx-auto max-w-md sm:bottom-6 sm:left-auto sm:right-6">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-400/40 bg-slate-900/95 px-4 py-3 shadow-2xl backdrop-blur">
        <div className="min-w-0">
          <p className="text-sm font-bold text-emerald-300">新しいバージョンがあります</p>
          <p className="text-xs text-slate-400">更新すると最新の機能・調整が反映されます</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => updateServiceWorker(true)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            更新
          </button>
          <button
            type="button"
            aria-label="閉じる"
            onClick={() => setNeedRefresh(false)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
