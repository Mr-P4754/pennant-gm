import { useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  Crown,
  Download,
  Medal,
  Settings,
  Smartphone,
  Trophy,
  Upload,
  UserCheck,
} from 'lucide-react';
import {
  FanTrendChart,
  FinanceTrendChart,
  RankTrendChart,
  type HistoryChartPoint,
} from '../components/archive/TrendCharts';
import { TeamChip } from '../components/common/RankBadge';
import { PlayerNamePlate, PowerproRankLetter } from '../components/player/PowerproVisuals';
import { LEAGUE_NAMES } from '../data/teams';
import { getTeamPlayers } from '../engine/aiManager';
import { COACH_ROLE_LABELS } from '../engine/growth';
import {
  calcPlayerOverall,
  formatMoney,
  getShortPlayerName,
  isOutfieldPosition,
  POSITION_LABELS,
} from '../engine/rank';
import {
  computeSeasonAwards,
  getCareerBatterRankings,
  getCareerPitcherRankings,
  getHallOfFameProgress,
  getHallOfFameThresholds,
  type CareerBatterMetric,
  type CareerPitcherMetric,
} from '../engine/records';
import { computeLeagueStandings } from '../engine/standings';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';
import type { AwardWinner, LeagueAwards } from '../types/game';
import type { CoachRole, LeagueId } from '../types/team';

type ArchiveTab = 'HISTORY' | 'AWARDS' | 'CAREER' | 'HOF' | 'SETTINGS';

export function ArchivePage() {
  const { game, toggleAutoRosterForUser, getBackupJson, importBackupJson, retirePlayer } =
    useGameStore();
  const deferredInstallPrompt = useUIStore((s) => s.deferredInstallPrompt);
  const setDeferredInstallPrompt = useUIStore((s) => s.setDeferredInstallPrompt);
  const openPlayerModal = useUIStore((s) => s.openPlayerModal);
  const showToast = useUIStore((s) => s.showToast);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<ArchiveTab>('HISTORY');
  const [selectedAwardYear, setSelectedAwardYear] = useState<number | 'CURRENT'>('CURRENT');
  const [awardLeague, setAwardLeague] = useState<LeagueId>('CU');

  const [careerKind, setCareerKind] = useState<'BATTER' | 'PITCHER'>('BATTER');
  const [careerBatterMetric, setCareerBatterMetric] = useState<CareerBatterMetric>('HITS');
  const [careerPitcherMetric, setCareerPitcherMetric] = useState<CareerPitcherMetric>('WINS');
  const [careerActiveOnly, setCareerActiveOnly] = useState(false);
  const [careerUserTeamOnly, setCareerUserTeamOnly] = useState(false);

  const [coachRoleMap, setCoachRoleMap] = useState<Record<string, CoachRole>>({});

  // 今季暫定タイトル（シーズン中に見ても楽しいリアルタイム予測）
  const liveProjectedAwards = useMemo(
    () => (game ? computeSeasonAwards(game) : null),
    [game],
  );

  if (!game) return null;

  const userTeam = game.teams[game.userTeamId];
  const currentStandings = computeLeagueStandings(game, userTeam.leagueId);
  const currentRow = currentStandings.find((r) => r.teamId === userTeam.id);

  // グラフ用データ点（過去完了シーズン ＋ 進行中の今季暫定）
  const chartPoints: HistoryChartPoint[] = [
    ...game.history.map((h) => ({
      year: h.year,
      label: `${h.year}`,
      rank: h.userTeamRank,
      wins: h.userTeamWins,
      losses: h.userTeamLosses,
      isChampion:
        (userTeam.leagueId === 'CU' ? h.cuChampionId : h.pfChampionId) === userTeam.id,
      isJapanSeriesChampion: h.japanSeriesChampionId === userTeam.id,
      funds: h.userTeamEndFunds,
      netIncome: h.userTeamNetIncome,
      fanCount: h.userTeamFanCount ?? userTeam.finance.fanCount,
    })),
  ];

  // 今季がまだ history に刻まれていない場合、暫定ポイントを追加して初回シーズンからグラフ表示
  if (!game.history.some((h) => h.year === game.year) && currentRow) {
    const fin = userTeam.finance;
    const estIncome =
      fin.yearlyIncome.tickets +
      fin.yearlyIncome.merchandise +
      fin.yearlyIncome.sponsors +
      fin.yearlyIncome.broadcasting;
    const estExpense =
      fin.yearlyExpense.playerSalaries +
      fin.yearlyExpense.staff +
      fin.yearlyExpense.maintenance +
      fin.yearlyExpense.facilityInvestment +
      fin.yearlyExpense.acquisitions;
    chartPoints.push({
      year: game.year,
      label: `${game.year}(今)`,
      rank: currentRow.rank,
      wins: currentRow.wins,
      losses: currentRow.losses,
      isChampion: false,
      isJapanSeriesChampion: false,
      funds: fin.funds,
      netIncome: estIncome - estExpense,
      fanCount: fin.fanCount,
    });
  }

  // 球団通算実績サマリー
  const jsTitles = game.history.filter((h) => h.japanSeriesChampionId === userTeam.id).length;
  const leagueTitles = game.history.filter(
    (h) => (userTeam.leagueId === 'CU' ? h.cuChampionId : h.pfChampionId) === userTeam.id,
  ).length;
  const aClassCount = game.history.filter((h) => h.userTeamRank <= 3).length;
  const totalHistWins = game.history.reduce((s, h) => s + h.userTeamWins, 0) + (currentRow?.wins ?? 0);
  const totalHistLosses =
    game.history.reduce((s, h) => s + h.userTeamLosses, 0) + (currentRow?.losses ?? 0);

  // 年間タイトル表示対象
  const awardHistories = game.history.filter((h) => Boolean(h.awards)).reverse();
  const activeAwards =
    selectedAwardYear === 'CURRENT'
      ? (awardHistories[0]?.year === game.year ? awardHistories[0].awards : liveProjectedAwards)
      : awardHistories.find((h) => h.year === selectedAwardYear)?.awards ?? liveProjectedAwards;
  const activeLeagueAwards: LeagueAwards | null = activeAwards
    ? awardLeague === 'CU'
      ? activeAwards.cu
      : activeAwards.pf
    : null;

  // 通算記録ランキング
  const careerRows =
    careerKind === 'BATTER'
      ? getCareerBatterRankings(game, careerBatterMetric, {
          activeOnly: careerActiveOnly,
          userTeamOnly: careerUserTeamOnly,
          limit: 20,
        })
      : getCareerPitcherRankings(game, careerPitcherMetric, {
          activeOnly: careerActiveOnly,
          userTeamOnly: careerUserTeamOnly,
          limit: 20,
        });

  // 殿堂入り＆現役レジェンド進捗＆自球団ベテラン（引退・コーチ転身対象）
  const hallOfFame = game.hallOfFame ?? [];
  const hofThresholds = getHallOfFameThresholds(game.config.gamesPerSeason);
  const activeHofChasers = Object.values(game.players)
    .filter((p) => !p.isRetired)
    .map((p) => ({
      player: p,
      progress: getHallOfFameProgress(p, game.config.gamesPerSeason),
    }))
    .filter((x) => x.progress.pct >= 15)
    .sort((a, b) => b.progress.pct - a.progress.pct)
    .slice(0, 12);

  const userVeterans = getTeamPlayers(userTeam.id, game.players)
    .filter((p) => p.age >= 30)
    .sort((a, b) => b.age - a.age || calcPlayerOverall(b) - calcPlayerOverall(a));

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

  const renderWinnerCard = (title: string, winner: AwardWinner | null, highlight = false) => {
    const team = winner ? game.teams[winner.teamId] : null;
    const player = winner ? game.players[winner.playerId] : null;
    return (
      <div
        className={`rounded-xl border p-2.5 text-xs ${
          highlight
            ? 'border-amber-400/60 bg-gradient-to-br from-amber-500/15 via-slate-900 to-slate-950'
            : 'border-slate-800 bg-slate-900/90'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span
            className={`text-[10px] font-black ${highlight ? 'text-amber-300' : 'text-sky-300'}`}
          >
            {title}
          </span>
          {team && (
            <span
              className="rounded px-1.5 py-0.5 text-[9px] font-black text-white"
              style={{ backgroundColor: team.primaryColor }}
            >
              {team.shortName}
            </span>
          )}
        </div>
        {winner ? (
          <div className="mt-1.5 flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => player && openPlayerModal(player.id)}
              className="min-w-0 text-left font-black text-white hover:text-emerald-300"
            >
              {player ? (
                <PlayerNamePlate player={player} label={winner.playerName} className="px-1.5 py-0.5 text-xs" />
              ) : (
                <span className="truncate">{winner.playerName}</span>
              )}
            </button>
            <span className="shrink-0 text-[11px] font-black tabular-nums text-emerald-300">
              {winner.statLabel}
            </span>
          </div>
        ) : (
          <div className="mt-1.5 text-[11px] text-slate-500">該当なし</div>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
      {/* ヘッダー＆5タブ（1行固定） */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5">
        <h1 className="text-sm font-black text-white sm:text-base">記録・設定</h1>

        <div className="flex flex-wrap gap-0.5 rounded-lg border border-slate-800 bg-slate-900 p-0.5">
          {[
            { id: 'HISTORY' as const, label: '球団史', icon: BarChart3 },
            { id: 'AWARDS' as const, label: 'タイトル', icon: Trophy },
            { id: 'CAREER' as const, label: '通算', icon: Medal },
            { id: 'HOF' as const, label: `殿堂(${hallOfFame.length})`, icon: Crown },
            { id: 'SETTINGS' as const, label: '設定', icon: Settings },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-black transition ${
                  tab === t.id
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* コンテンツ単一スクロール領域 */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">

      {/* ========================================================================
          タブ1: 経営＆順位推移グラフ・歴代球団史
         ======================================================================== */}
      {tab === 'HISTORY' && (
        <div className="space-y-4">
          {/* 球団通算KPI */}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <div className="rounded-2xl border border-amber-500/35 bg-slate-900/90 p-3.5">
              <div className="text-[11px] text-amber-300 font-bold">日本一回数</div>
              <div className="mt-1 text-xl font-black tabular-nums text-white">{jsTitles}回</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5">
              <div className="text-[11px] text-slate-400 font-bold">リーグ優勝 / Aクラス</div>
              <div className="mt-1 text-xl font-black tabular-nums text-emerald-300">
                {leagueTitles}回{' '}
                <span className="text-xs font-bold text-slate-400">/ {aClassCount}回</span>
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5">
              <div className="text-[11px] text-slate-400 font-bold">球団通算成績</div>
              <div className="mt-1 text-lg font-black tabular-nums text-white">
                {totalHistWins}勝 {totalHistLosses}敗
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5">
              <div className="text-[11px] text-slate-400 font-bold">現在保有資金</div>
              <div
                className={`mt-1 text-lg font-black tabular-nums ${
                  userTeam.finance.funds < 0 ? 'text-red-400' : 'text-emerald-300'
                }`}
              >
                {formatMoney(userTeam.finance.funds)}
              </div>
            </div>
          </div>

          {/* 3種SVG推移グラフ */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <RankTrendChart points={chartPoints} />
            <FinanceTrendChart points={chartPoints} />
          </div>
          <FanTrendChart points={chartPoints} />

          {/* 年度別球団史テーブル */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-sm font-black text-amber-300">
              <Trophy className="h-4 w-4" />
              歴代シーズンアーカイブ
            </h2>

            {game.history.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                まだ完了したシーズンがありません。1シーズン終了すると確定記録が刻まれます（グラフには今季暫定値を表示中）。
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-xs tabular-nums">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2">年度</th>
                      <th className="px-2 py-2">日本一</th>
                      <th className="px-2 py-2">セ優勝</th>
                      <th className="px-2 py-2">パ優勝</th>
                      <th className="px-2 py-2">自球団成績</th>
                      <th className="px-2 py-2 text-right">単年収支</th>
                      <th className="px-2 py-2 text-right">期末資金</th>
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
                          <td className="px-2 py-2.5 text-slate-300">{cu?.shortName}</td>
                          <td className="px-2 py-2.5 text-slate-300">{pf?.shortName}</td>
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
                          <td className="px-2 py-2.5 text-right font-bold text-amber-200">
                            {formatMoney(h.userTeamEndFunds)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ========================================================================
          タブ2: 年間タイトル表彰（MVP・新人王・沢村賞・打撃5冠・投手5冠・ベストナイン）
         ======================================================================== */}
      {tab === 'AWARDS' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-400">表示年度:</span>
              <select
                aria-label="表彰年度選択"
                value={selectedAwardYear}
                onChange={(e) =>
                  setSelectedAwardYear(
                    e.target.value === 'CURRENT' ? 'CURRENT' : Number(e.target.value),
                  )
                }
                className="h-8 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs font-bold text-white"
              >
                <option value="CURRENT">
                  {awardHistories[0]?.year === game.year
                    ? `${game.year}年（確定）`
                    : `${game.year}年（今季暫定予想）`}
                </option>
                {awardHistories
                  .filter((h) => h.year !== game.year)
                  .map((h) => (
                    <option key={h.year} value={h.year}>
                      {h.year}年（確定）
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex gap-1 rounded-lg bg-slate-950 p-0.5 ring-1 ring-slate-800">
              {(['CU', 'PF'] as const).map((lg) => (
                <button
                  key={lg}
                  type="button"
                  onClick={() => setAwardLeague(lg)}
                  className={`rounded-md px-3 py-1 text-xs font-black ${
                    awardLeague === lg ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
                  }`}
                >
                  {LEAGUE_NAMES[lg].shortName}
                </button>
              ))}
            </div>
          </div>

          {activeAwards && activeLeagueAwards && (
            <div className="space-y-4">
              {/* 主要3賞（MVP・新人王・沢村賞） */}
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                {renderWinnerCard('最優秀選手（MVP）', activeLeagueAwards.mvp, true)}
                {renderWinnerCard('最優秀新人（新人王）', activeLeagueAwards.rookie, true)}
                {renderWinnerCard('沢村賞（12球団最優秀先発）', activeAwards.sawamura, true)}
              </div>

              {/* 打撃5冠 ＆ 投手5冠 */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <section className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/75 p-3.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-black text-sky-300">
                    <Award className="h-4 w-4" />
                    打撃個人タイトル（{LEAGUE_NAMES[awardLeague].shortName}）
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {renderWinnerCard('首位打者', activeLeagueAwards.battingAvg)}
                    {renderWinnerCard('本塁打王', activeLeagueAwards.homeRuns)}
                    {renderWinnerCard('打点王', activeLeagueAwards.rbi)}
                    {renderWinnerCard('最多安打', activeLeagueAwards.hits)}
                    {renderWinnerCard('盗塁王', activeLeagueAwards.stolenBases)}
                  </div>
                </section>

                <section className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/75 p-3.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-black text-rose-300">
                    <Award className="h-4 w-4" />
                    投手個人タイトル（{LEAGUE_NAMES[awardLeague].shortName}）
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {renderWinnerCard('最優秀防御率', activeLeagueAwards.era)}
                    {renderWinnerCard('最多勝', activeLeagueAwards.wins)}
                    {renderWinnerCard('最多奪三振', activeLeagueAwards.strikeouts)}
                    {renderWinnerCard('最多セーブ', activeLeagueAwards.saves)}
                    {renderWinnerCard('最優秀中継ぎ', activeLeagueAwards.holds)}
                  </div>
                </section>
              </div>

              {/* ベストナイン */}
              <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-3.5">
                <h3 className="mb-2 text-xs font-black text-amber-300">
                  ベストナイン（{LEAGUE_NAMES[awardLeague].shortName}）
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {activeLeagueAwards.bestNine.map((b9, idx) => (
                    <div key={`${b9.positionLabel}_${idx}`}>
                      {renderWinnerCard(b9.positionLabel, b9.winner)}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================
          タブ3: 歴代通算記録ランキング
         ======================================================================== */}
      {tab === 'CAREER' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex rounded-lg bg-slate-950 p-0.5 ring-1 ring-slate-800">
                <button
                  type="button"
                  onClick={() => setCareerKind('BATTER')}
                  className={`rounded-md px-3 py-1 text-xs font-black ${
                    careerKind === 'BATTER' ? 'bg-blue-600 text-white' : 'text-slate-400'
                  }`}
                >
                  打撃通算
                </button>
                <button
                  type="button"
                  onClick={() => setCareerKind('PITCHER')}
                  className={`rounded-md px-3 py-1 text-xs font-black ${
                    careerKind === 'PITCHER' ? 'bg-rose-600 text-white' : 'text-slate-400'
                  }`}
                >
                  投手通算
                </button>
              </div>

              <div className="flex flex-wrap gap-1">
                {careerKind === 'BATTER'
                  ? (
                      [
                        ['HITS', '安打'],
                        ['HR', '本塁打'],
                        ['RBI', '打点'],
                        ['SB', '盗塁'],
                        ['AVG', '打率'],
                      ] as const
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCareerBatterMetric(m)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                          careerBatterMetric === m
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))
                  : (
                      [
                        ['WINS', '勝利'],
                        ['SO', '奪三振'],
                        ['SAVES', 'セーブ'],
                        ['HOLDS', 'ホールド'],
                        ['ERA', '防御率'],
                      ] as const
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCareerPitcherMetric(m)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                          careerPitcherMetric === m
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              <label className="inline-flex cursor-pointer items-center gap-1 text-slate-300">
                <input
                  type="checkbox"
                  checked={careerUserTeamOnly}
                  onChange={(e) => setCareerUserTeamOnly(e.target.checked)}
                  className="accent-emerald-500"
                />
                自球団のみ
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1 text-slate-300">
                <input
                  type="checkbox"
                  checked={careerActiveOnly}
                  onChange={(e) => setCareerActiveOnly(e.target.checked)}
                  className="accent-emerald-500"
                />
                現役のみ
              </label>
            </div>
          </div>

          <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/90">
            {careerRows.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">
                該当する通算記録がまだありません。試合を進めるとランキングが集計されます。
              </p>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {careerRows.map((row, idx) => {
                  const p = row.player;
                  const team = p.teamId ? game.teams[p.teamId] : null;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => openPlayerModal(p.id)}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition hover:bg-slate-800/60"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`w-6 text-center text-xs font-black tabular-nums ${
                            idx === 0
                              ? 'text-amber-300'
                              : idx <= 2
                                ? 'text-sky-300'
                                : 'text-slate-500'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <PlayerNamePlate player={p} label={p.name} className="px-1.5 py-0.5 text-xs" />
                        {team ? (
                          <span
                            className="hidden rounded px-1.5 py-0.5 text-[9px] font-black text-white sm:inline"
                            style={{ backgroundColor: team.primaryColor }}
                          >
                            {team.shortName}
                          </span>
                        ) : null}
                        {p.isRetired && (
                          <span className="rounded bg-slate-700 px-1.5 py-0.5 text-[9px] font-bold text-slate-300">
                            OB
                          </span>
                        )}
                        <span className="hidden truncate text-[11px] text-slate-400 md:inline">
                          {row.subLabel}
                        </span>
                      </div>
                      <span className="shrink-0 text-sm font-black tabular-nums text-emerald-300">
                        {row.displayValue}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ========================================================================
          タブ4: 野球殿堂（殿堂入りレジェンド ＋ 現役名球会カウントダウン ＋ 引退コーチ転身）
         ======================================================================== */}
      {tab === 'HOF' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100">
            <strong className="text-amber-300">殿堂入り基準（{game.config.gamesPerSeason}試合制）：</strong>
            野手は通算 {hofThresholds.hits}安打 / {hofThresholds.hr}本塁打 / {hofThresholds.rbi}打点、
            投手は通算 {hofThresholds.wins}勝 / {hofThresholds.saves}S / {hofThresholds.holds}H / {hofThresholds.so}奪三振、
            またはタイトル獲得 {hofThresholds.awards}回以上を達成して引退すると野球殿堂入り！
          </div>

          {/* 殿堂入りレジェンド一覧 */}
          <section className="space-y-2.5">
            <h2 className="flex items-center gap-1.5 text-sm font-black text-amber-300">
              <Crown className="h-4 w-4" />
              野球殿堂入りレジェンド（{hallOfFame.length}名）
            </h2>
            {hallOfFame.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center text-xs text-slate-400">
                まだ殿堂入り選手は誕生していません。偉大な記録を残した選手が引退するとここに永遠に刻まれます！
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {hallOfFame.map((entry) => {
                  const lastTeam = entry.lastTeamId ? game.teams[entry.lastTeamId] : null;
                  return (
                    <div
                      key={entry.playerId}
                      className="rounded-2xl border-2 border-amber-400/55 bg-gradient-to-br from-amber-500/15 via-slate-900 to-slate-950 p-3.5 text-xs shadow-lg"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Crown className="h-4 w-4 text-amber-300" />
                          <span className="text-sm font-black text-white">{entry.playerName}</span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                            {isOutfieldPosition(entry.primaryPosition)
                              ? '外'
                              : POSITION_LABELS[entry.primaryPosition]}
                          </span>
                        </div>
                        <span className="text-[10px] font-bold text-amber-300 tabular-nums">
                          {entry.inductedYear}年 殿堂入り（{entry.retiredAge}歳引退）
                        </span>
                      </div>
                      <div className="mt-1.5 font-bold text-emerald-300">{entry.reason}</div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-300">
                        <span>{entry.careerSummary}</span>
                        {lastTeam && <span className="text-slate-400">最終：{lastTeam.shortName}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 現役レジェンド：殿堂入りカウントダウン */}
          <section className="space-y-2.5">
            <h2 className="text-sm font-black text-white">現役レジェンド・殿堂入り進捗</h2>
            {activeHofChasers.length === 0 ? (
              <p className="text-xs text-slate-500">
                シーズンが進み通算成績が積み上がると、殿堂入り候補選手の進捗がここに表示されます。
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {activeHofChasers.map(({ player: p, progress }) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => openPlayerModal(p.id)}
                    className="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5 text-left text-xs hover:border-amber-400/60"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <PlayerNamePlate
                        player={p}
                        label={getShortPlayerName(p.name, p.isForeign)}
                        className="px-1.5 py-0.5 text-xs"
                      />
                      <span className="text-[11px] font-black tabular-nums text-amber-300">
                        {progress.pct}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${
                          progress.pct >= 100 ? 'bg-amber-400' : 'bg-emerald-500'
                        }`}
                        style={{ width: `${progress.pct}%` }}
                      />
                    </div>
                    <div className="mt-1 flex justify-between text-[10px] text-slate-400 tabular-nums">
                      <span>{progress.label}</span>
                      <span>{p.age}歳・{p.proYears}年目</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* パワプロ名物：自球団ベテランの「引退 ＆ コーチ転身」 */}
          <section className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-black text-sky-300">
                <UserCheck className="h-4 w-4" />
                自球団ベテランの引退・コーチ転身（32歳以上）
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-400">
                実績を残したレジェンド選手を引退させてコーチへ転身させると、通算実績に応じた高ランク（A/S）＆現役時の青特を引き継ぐ自前コーチが誕生します！
              </p>
            </div>
            {userVeterans.length === 0 ? (
              <p className="text-xs text-slate-500">現在30歳以上の自球団選手はいません。</p>
            ) : (
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {userVeterans.map((p) => {
                  const defaultRole: CoachRole =
                    p.primaryPosition === 'P' ? 'PITCHING' : 'BATTING';
                  const chosenRole = coachRoleMap[p.id] ?? defaultRole;
                  const prog = getHallOfFameProgress(p, game.config.gamesPerSeason);
                  return (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <PowerproRankLetter value={calcPlayerOverall(p)} />
                          <PlayerNamePlate player={p} label={p.name} className="px-1.5 py-0.5 text-xs" />
                          <span className="text-[10px] text-slate-400">{p.age}歳</span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          殿堂進捗 {prog.pct}%（{prog.label}）
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`${p.name}の転身先コーチ`}
                          value={chosenRole}
                          onChange={(e) =>
                            setCoachRoleMap((prev) => ({
                              ...prev,
                              [p.id]: e.target.value as CoachRole,
                            }))
                          }
                          className="h-7 rounded border border-slate-700 bg-slate-900 px-1.5 text-[10px] font-bold text-slate-200"
                        >
                          {(['MANAGER', 'PITCHING', 'BATTING', 'FIELDING', 'FARM'] as const).map((r) => (
                            <option key={r} value={r}>
                              {COACH_ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await retirePlayer(p.id, chosenRole);
                            showToast(res.message);
                          }}
                          className="h-7 rounded-lg bg-amber-400 px-2.5 text-[10px] font-black text-slate-950 hover:bg-amber-300"
                        >
                          引退＆コーチ就任
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ========================================================================
          タブ5: ゲーム設定・バックアップ・PWA
         ======================================================================== */}
      {tab === 'SETTINGS' && (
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
      )}
      </div>
    </div>
  );
}
