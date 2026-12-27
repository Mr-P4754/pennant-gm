import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Download,
  Play,
  PlusCircle,
  ShieldAlert,
  Sparkles,
  Trash2,
  Trophy,
} from 'lucide-react';
import { LEAGUE_NAMES, TEAM_MASTERS } from '../data/teams';
import { formatMoney } from '../engine/rank';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';
import { TeamChip } from '../components/common/RankBadge';

export function TitlePage() {
  const navigate = useNavigate();
  const { saves, refreshSaves, startNewGame, loadSave, deleteSave, isSimulating } =
    useGameStore();
  const deferredInstallPrompt = useUIStore((s) => s.deferredInstallPrompt);
  const setDeferredInstallPrompt = useUIStore((s) => s.setDeferredInstallPrompt);
  const showToast = useUIStore((s) => s.showToast);

  const [mode, setMode] = useState<'MENU' | 'NEW_GAME'>('MENU');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('TKY');
  const [gamesPerSeason, setGamesPerSeason] = useState<60 | 143>(143);
  const [bankruptcyMode, setBankruptcyMode] = useState<'penalty' | 'gameover'>('penalty');
  const [autoRosterForUser, setAutoRosterForUser] = useState<boolean>(false);

  useEffect(() => {
    refreshSaves();
  }, [refreshSaves]);

  const handleLoad = async (saveId: string) => {
    const ok = await loadSave(saveId);
    if (ok) navigate('/home');
  };

  const handleCreate = async () => {
    await startNewGame(
      {
        gamesPerSeason,
        bankruptcyMode,
        autoRosterForUser,
      },
      selectedTeamId,
    );
    navigate('/home');
  };

  const handleInstallPwa = async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    const res = await deferredInstallPrompt.userChoice;
    if (res.outcome === 'accepted') {
      showToast('アプリをインストールしました！');
    }
    setDeferredInstallPrompt(null);
  };

  const selectedMaster = TEAM_MASTERS.find((t) => t.id === selectedTeamId)!;

  return (
    <div className="min-h-[100dvh] bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.16),_transparent_55%),#020617] px-4 py-8 pb-safe sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        {/* ヒーローヘッダー */}
        <header className="flex flex-col items-start justify-between gap-4 border-b border-slate-800/80 pb-6 sm:flex-row sm:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" />
              プロ野球ペナント運営＆球団経営シミュレーション
            </div>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-5xl">
              PENNANT <span className="text-emerald-400">GM</span>
            </h1>
            <p className="mt-1.5 text-sm text-slate-400">
              12球団・2リーグ制のペナントを制し、常勝球団と黒字経営を築き上げよう。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {deferredInstallPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
              >
                <Download className="h-4 w-4" />
                アプリをインストール
              </button>
            )}
            <button
              type="button"
              onClick={() => setMode(mode === 'MENU' ? 'NEW_GAME' : 'MENU')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
            >
              <PlusCircle className="h-4 w-4" />
              {mode === 'MENU' ? '新しくペナントを始める' : 'セーブ一覧へ戻る'}
            </button>
          </div>
        </header>

        {mode === 'MENU' ? (
          <section className="mt-8 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-white">セーブデータ一覧</h2>
              <span className="text-xs text-slate-400">ブラウザ内（IndexedDB）に自動保存</span>
            </div>

            {saves.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/50 p-10 text-center">
                <Trophy className="mx-auto h-10 w-10 text-emerald-400/80" />
                <p className="mt-3 text-base font-bold text-white">
                  まだセーブデータがありません
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  12球団から好きなチームを選んでペナントレースを始めましょう。
                </p>
                <button
                  type="button"
                  onClick={() => setMode('NEW_GAME')}
                  className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-black text-slate-950 transition hover:bg-emerald-400"
                >
                  <PlusCircle className="h-4 w-4" />
                  新規ペナント作成
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {saves.map((slot) => (
                  <div
                    key={slot.saveId}
                    className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/85 p-4 transition hover:border-slate-700"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className="h-3.5 w-3.5 rounded-full"
                            style={{ backgroundColor: slot.userTeamColor }}
                          />
                          <h3 className="text-base font-black text-white">
                            {slot.userTeamName}
                          </h3>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-2 text-xs text-slate-300 tabular-nums">
                          <span className="rounded bg-slate-800 px-2 py-0.5 font-bold">
                            {slot.year}年
                          </span>
                          <span className="rounded bg-slate-800 px-2 py-0.5">
                            {slot.gamesPerSeason}試合制
                          </span>
                          <span className="rounded bg-slate-800 px-2 py-0.5">
                            {slot.userWins}勝 {slot.userLosses}敗
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-slate-400">資金</div>
                        <div
                          className={`text-sm font-black tabular-nums ${
                            slot.userFunds < 0 ? 'text-red-400' : 'text-emerald-300'
                          }`}
                        >
                          {formatMoney(slot.userFunds)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-slate-800 pt-3">
                      <span className="text-[11px] text-slate-500">
                        最終更新: {new Date(slot.updatedAt).toLocaleString('ja-JP')}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => deleteSave(slot.saveId)}
                          aria-label="セーブ削除"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 text-slate-400 hover:border-red-500/60 hover:bg-red-500/10 hover:text-red-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isSimulating}
                          onClick={() => handleLoad(slot.saveId)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          再開する
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : (
          <section className="mt-6 space-y-6">
            {/* Step 1: 球団選択 */}
            <div>
              <h2 className="text-base font-black text-white">1. 担当する球団を選択</h2>
              <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
                {(['CU', 'PF'] as const).map((leagueId) => (
                  <div
                    key={leagueId}
                    className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-sm font-black text-emerald-300">
                        {LEAGUE_NAMES[leagueId].name}
                      </h3>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300">
                        {LEAGUE_NAMES[leagueId].useDH ? 'DHあり' : 'DHなし'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {TEAM_MASTERS.filter((t) => t.leagueId === leagueId).map((team) => {
                        const active = team.id === selectedTeamId;
                        return (
                          <button
                            key={team.id}
                            type="button"
                            onClick={() => setSelectedTeamId(team.id)}
                            className={`flex min-h-[56px] flex-col items-start rounded-xl border p-3 text-left transition ${
                              active
                                ? 'border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400/50'
                                : 'border-slate-800 bg-slate-950/60 hover:border-slate-600'
                            }`}
                          >
                            <TeamChip
                              shortName={team.shortName}
                              color={team.primaryColor}
                              name={team.name}
                            />
                            <div className="mt-1.5 flex w-full justify-between text-[11px] text-slate-400 tabular-nums">
                              <span>資金 {formatMoney(team.initialFunds)}</span>
                              <span>ファン {team.initialFans}万人</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* 選択中球団の詳細カード */}
              <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900/90 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <TeamChip
                    shortName={selectedMaster.shortName}
                    color={selectedMaster.primaryColor}
                    name={selectedMaster.name}
                  />
                  <span className="text-xs text-slate-400">
                    本拠地：{selectedMaster.stadiumName}（収容{' '}
                    {selectedMaster.stadiumCapacity.toLocaleString()}人 ／ HR係数{' '}
                    {selectedMaster.parkFactorHR.toFixed(2)}）
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-300">{selectedMaster.traitDescription}</p>
              </div>
            </div>

            {/* Step 2: ルール設定 */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                <h3 className="text-sm font-black text-white">2. シーズン試合数</h3>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {[
                    { val: 143 as const, label: '143試合', desc: 'NPB準拠フル' },
                    { val: 60 as const, label: '60試合', desc: 'テンポ短縮版' },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setGamesPerSeason(opt.val)}
                      className={`rounded-xl border p-3 text-left transition ${
                        gamesPerSeason === opt.val
                          ? 'border-emerald-400 bg-emerald-500/15 text-white'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400'
                      }`}
                    >
                      <div className="text-sm font-black">{opt.label}</div>
                      <div className="text-[11px] opacity-80">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                <h3 className="flex items-center gap-1.5 text-sm font-black text-white">
                  <ShieldAlert className="h-4 w-4 text-amber-400" />
                  3. 赤字ペナルティ設定
                </h3>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {[
                    {
                      val: 'penalty' as const,
                      label: '継続モード',
                      desc: '制限付きで継続可',
                    },
                    {
                      val: 'gameover' as const,
                      label: 'ハードモード',
                      desc: '債務超過で破綻',
                    },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setBankruptcyMode(opt.val)}
                      className={`rounded-xl border p-3 text-left transition ${
                        bankruptcyMode === opt.val
                          ? 'border-emerald-400 bg-emerald-500/15 text-white'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400'
                      }`}
                    >
                      <div className="text-sm font-black">{opt.label}</div>
                      <div className="text-[11px] opacity-80">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                <h3 className="text-sm font-black text-white">4. 1軍・2軍管理</h3>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {[
                    { val: false, label: '手動管理', desc: '自分で起用決定' },
                    { val: true, label: 'AIおまかせ', desc: '週次で自動最適' },
                  ].map((opt) => (
                    <button
                      key={String(opt.val)}
                      type="button"
                      onClick={() => setAutoRosterForUser(opt.val)}
                      className={`rounded-xl border p-3 text-left transition ${
                        autoRosterForUser === opt.val
                          ? 'border-emerald-400 bg-emerald-500/15 text-white'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400'
                      }`}
                    >
                      <div className="text-sm font-black">{opt.label}</div>
                      <div className="text-[11px] opacity-80">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={isSimulating}
                onClick={handleCreate}
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-8 py-3 text-base font-black text-slate-950 shadow-xl shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-50 sm:w-auto"
              >
                <Play className="h-5 w-5 fill-current" />
                {isSimulating ? '球団・日程を生成中...' : `${selectedMaster.name}で開幕する`}
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
