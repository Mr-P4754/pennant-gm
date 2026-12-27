import { useRef } from 'react';
import { Download, Smartphone, Trophy, Upload } from 'lucide-react';
import { formatMoney } from '../engine/rank';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';
import { TeamChip } from '../components/common/RankBadge';

export function ArchivePage() {
  const { game, toggleAutoRosterForUser, getBackupJson, importBackupJson } = useGameStore();
  const deferredInstallPrompt = useUIStore((s) => s.deferredInstallPrompt);
  const setDeferredInstallPrompt = useUIStore((s) => s.setDeferredInstallPrompt);
  const showToast = useUIStore((s) => s.showToast);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!game) return null;

  const handleExport = () => {
    const json = getBackupJson();
    if (!json) return;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pennant-gm-${game.userTeamId}-${game.year}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('セーブデータをJSONファイルとして保存しました');
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      await importBackupJson(text);
      showToast('セーブデータを復元しました（タイトル画面のセーブ一覧から再開できます）');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'インポートに失敗しました');
    }
  };

  const handleInstallPwa = async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    const res = await deferredInstallPrompt.userChoice;
    if (res.outcome === 'accepted') {
      showToast('ホーム画面へインストールしました');
    }
    setDeferredInstallPrompt(null);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-black text-white">球団史・設定・バックアップ</h1>
        <p className="text-xs text-slate-400">
          歴代ペナント記録の確認、セーブデータのバックアップ、PWAオフライン設定
        </p>
      </div>

      {/* 年度別球団史 */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5">
        <h2 className="flex items-center gap-2 text-sm font-black text-amber-300">
          <Trophy className="h-4 w-4" />
          歴代シーズンアーカイブ
        </h2>

        {game.history.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            まだ完了したシーズンがありません。1シーズン終了すると記録が刻まれます。
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-xs tabular-nums">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2">年度</th>
                  <th className="px-2 py-2">日本一</th>
                  <th className="px-2 py-2">セ優勝</th>
                  <th className="px-2 py-2">パ優勝</th>
                  <th className="px-2 py-2">自球団成績</th>
                  <th className="px-2 py-2 text-right">単年収支</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {[...game.history].reverse().map((h) => {
                  const js = game.teams[h.japanSeriesChampionId];
                  const cu = game.teams[h.cuChampionId];
                  const pf = game.teams[h.pfChampionId];
                  return (
                    <tr key={h.year}>
                      <td className="py-2.5 font-black text-white">{h.year}年</td>
                      <td className="px-2 py-2.5">
                        {js && (
                          <TeamChip
                            shortName={js.shortName}
                            color={js.primaryColor}
                            name={js.name}
                          />
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-slate-300">{cu?.name}</td>
                      <td className="px-2 py-2.5 text-slate-300">{pf?.name}</td>
                      <td className="px-2 py-2.5 font-bold text-slate-200">
                        {h.userTeamRank}位 ({h.userTeamWins}勝{h.userTeamLosses}敗
                        {h.userTeamDraws}分)
                      </td>
                      <td
                        className={`px-2 py-2.5 text-right font-bold ${
                          h.userTeamNetIncome >= 0 ? 'text-emerald-300' : 'text-red-400'
                        }`}
                      >
                        {h.userTeamNetIncome >= 0 ? '+' : ''}
                        {formatMoney(h.userTeamNetIncome)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 設定・バックアップ・PWA */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
          <h2 className="text-sm font-black text-white">ゲーム設定・バックアップ</h2>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div>
              <div className="text-xs font-bold text-white">自球団の1・2軍／オーダー自動管理</div>
              <div className="text-[11px] text-slate-400">
                ONにすると毎週自動でベストメンバーを組み直します
              </div>
            </div>
            <button
              type="button"
              onClick={toggleAutoRosterForUser}
              className={`min-h-[36px] rounded-lg px-3.5 text-xs font-black transition ${
                game.config.autoRosterForUser
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {game.config.autoRosterForUser ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-white hover:border-emerald-400"
            >
              <Download className="h-4 w-4 text-emerald-400" />
              JSONバックアップ保存
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-white hover:border-sky-400"
            >
              <Upload className="h-4 w-4 text-sky-400" />
              JSONから復元
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImportFile(f);
                e.target.value = '';
              }}
            />
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
          <h2 className="flex items-center gap-1.5 text-sm font-black text-white">
            <Smartphone className="h-4 w-4 text-emerald-400" />
            PWA（アプリ化・オフラインプレイ）
          </h2>
          <p className="text-xs leading-relaxed text-slate-300">
            PENNANT GM は PWA に対応しています。ホーム画面に追加すると全画面アプリのように起動でき、初回読込後はオフライン環境でもペナント進行とセーブが可能です。
          </p>
          {deferredInstallPrompt ? (
            <button
              type="button"
              onClick={handleInstallPwa}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400"
            >
              <Download className="h-4 w-4" />
              この端末にアプリをインストール
            </button>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-[11px] text-slate-400">
              iOS Safari の場合は共有ボタン（↑）から「ホーム画面に追加」、PC Chrome/Edge の場合はアドレスバー右端のインストールアイコンから追加できます。
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
