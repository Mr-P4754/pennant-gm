import {
  Activity,
  ArrowLeftRight,
  CalendarDays,
  ChevronRight,
  FastForward,
  Newspaper,
  Play,
  SkipForward,
  Sparkles,
  Trophy,
  Tv,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { LEAGUE_NAMES } from '../data/teams';
import { getTeamPlayers } from '../engine/aiManager';
import { isInDeficitPenalty } from '../engine/finance';
import { getAcquisitionDeadlineStatus, OFFSEASON_STAGE_META } from '../engine/offseason';
import { formatMoney } from '../engine/rank';
import { getCurrentDateLabel } from '../engine/seasonRunner';
import { computeLeagueStandings } from '../engine/standings';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';
import { TeamChip } from '../components/common/RankBadge';

export function HomePage() {
  const { game, isSimulating, simulate, proceedToNextSeason } = useGameStore();
  const openBoxScoreModal = useUIStore((s) => s.openBoxScoreModal);

  if (!game) return null;

  const userTeam = game.teams[game.userTeamId];
  const myLeagueStandings = computeLeagueStandings(game, userTeam.leagueId);
  const myRow = myLeagueStandings.find((r) => r.teamId === userTeam.id)!;

  // 次の自球団試合
  const nextUserGame = game.schedule.find(
    (g) => !g.played && (g.homeTeamId === userTeam.id || g.awayTeamId === userTeam.id),
  );

  // 直近の自球団試合結果（新しい順8件）
  const recentUserGames = game.schedule
    .filter((g) => g.played && (g.homeTeamId === userTeam.id || g.awayTeamId === userTeam.id))
    .slice(-8)
    .reverse();

  const totalRegular = game.config.gamesPerSeason;
  const progressPct = Math.min(100, Math.round((myRow.games / totalRegular) * 100));
  const inDeficit = isInDeficitPenalty(userTeam);

  // 自球団に本日観戦可能な試合があるか
  const hasWatchableGameToday =
    (game.phase === 'REGULAR_SEASON' &&
      game.schedule.some(
        (g) =>
          g.dateIndex === game.currentDateIndex &&
          !g.played &&
          (g.homeTeamId === userTeam.id || g.awayTeamId === userTeam.id),
      )) ||
    ((game.phase === 'CLIMAX_FIRST' ||
      game.phase === 'CLIMAX_FINAL' ||
      game.phase === 'JAPAN_SERIES') &&
      game.postseason.some(
        (s) =>
          s.stage === game.phase &&
          !s.finished &&
          (s.higherSeedTeamId === userTeam.id || s.lowerSeedTeamId === userTeam.id),
      ));

  const injuredPlayers = getTeamPlayers(userTeam.id, game.players).filter((p) => p.injuryDays > 0);
  const deadlineStatus = getAcquisitionDeadlineStatus(game);

  return (
    <div className="space-y-5">
      {/* 赤字ペナルティ警告 */}
      {inDeficit && game.phase !== 'GAME_OVER' && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          <strong className="font-black text-red-300">赤字経営ペナルティ発動中：</strong>
          保有資金がマイナス（{formatMoney(userTeam.finance.funds)}）のため、新規投資・大型補強が制限されています。
        </div>
      )}

      {/* ケガ離脱アラート */}
      {injuredPlayers.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-100">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <strong className="font-bold text-amber-300">負傷離脱中（{injuredPlayers.length}名）:</strong>{' '}
              {injuredPlayers.map((p) => `${p.name}(残${p.injuryDays}日)`).join(' / ')}
            </span>
          </div>
          <Link to="/roster" className="font-bold text-amber-300 underline">
            編成を確認
          </Link>
        </div>
      )}

      {/* 上段：シーズン進行ヒーローパネル */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 p-4 shadow-xl sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-300">
                <CalendarDays className="h-3.5 w-3.5" />
                {getCurrentDateLabel(game)}
              </span>
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-slate-300">
                {LEAGUE_NAMES[userTeam.leagueId].shortName} ・ {totalRegular}試合制
              </span>
              {game.phase === 'REGULAR_SEASON' && (
                <Link
                  to="/offseason"
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-black transition ${
                    deadlineStatus.allowed
                      ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  {deadlineStatus.allowed
                    ? `補強可（${deadlineStatus.deadlineLabel}）`
                    : deadlineStatus.deadlineLabel}
                </Link>
              )}
            </div>

            <h1 className="mt-2 text-xl font-black text-white sm:text-2xl">
              {game.phase === 'OFF_SEASON'
                ? `${game.year}年シーズン終了`
                : game.phase === 'GAME_OVER'
                  ? '球団経営破綻（ゲームオーバー）'
                  : `${userTeam.name} ${myRow.rank}位（${myRow.wins}勝 ${myRow.losses}敗 ${myRow.draws}分）`}
            </h1>

            {game.phase === 'REGULAR_SEASON' && (
              <div className="mt-2.5 max-w-md">
                <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>公式戦消化: {myRow.games} / {totalRegular}試合</span>
                  <span>{progressPct}%</span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* 進行ボタン群（タップ領域 44px以上確保） */}
          <div className="flex flex-wrap gap-2">
            {game.phase === 'OFF_SEASON' ? (
              <>
                <Link
                  to="/offseason"
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-black text-slate-950 shadow-lg shadow-amber-400/20 hover:bg-amber-300 sm:w-auto"
                >
                  <Trophy className="h-4 w-4" />
                  ストーブリーグへ（現在：
                  {OFFSEASON_STAGE_META[game.offseason?.stage ?? 'DRAFT'].shortLabel}）
                </Link>
                {game.offseason?.stage === 'SPRING_CAMP' && (
                  <button
                    type="button"
                    disabled={isSimulating}
                    onClick={proceedToNextSeason}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 disabled:opacity-50 sm:w-auto"
                  >
                    <Sparkles className="h-4 w-4" />
                    {game.year + 1}年シーズン開幕！
                  </button>
                )}
              </>
            ) : game.phase === 'GAME_OVER' ? (
              <Link
                to="/"
                className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-red-500 px-6 py-3 text-sm font-black text-white hover:bg-red-400"
              >
                タイトル画面へ戻る
              </Link>
            ) : (
              <>
                {hasWatchableGameToday && (
                  <Link
                    to="/match"
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-black text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 sm:w-auto"
                  >
                    <Tv className="h-4 w-4" />
                    試合観戦・采配
                  </Link>
                )}
                <button
                  type="button"
                  disabled={isSimulating}
                  onClick={() => simulate(1)}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-black text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50 sm:flex-none"
                >
                  <Play className="h-4 w-4 fill-current" />
                  1日進む
                </button>
                <button
                  type="button"
                  disabled={isSimulating}
                  onClick={() => simulate(7)}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-white transition hover:border-emerald-400 hover:bg-slate-700 disabled:opacity-50 sm:flex-none"
                >
                  <FastForward className="h-3.5 w-3.5 text-emerald-400" />
                  1週間
                </button>
                <button
                  type="button"
                  disabled={isSimulating}
                  onClick={() => simulate(30)}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-white transition hover:border-emerald-400 hover:bg-slate-700 disabled:opacity-50 sm:flex-none"
                >
                  <FastForward className="h-3.5 w-3.5 text-sky-400" />
                  1ヶ月
                </button>
                <button
                  type="button"
                  disabled={isSimulating}
                  onClick={() =>
                    simulate(
                      game.phase === 'REGULAR_SEASON' ? 'END_OF_REGULAR' : 'END_OF_SEASON',
                    )
                  }
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-bold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50 sm:w-auto"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  {isSimulating
                    ? '高速進行中...'
                    : game.phase === 'REGULAR_SEASON'
                      ? 'ペナント終了まで'
                      : '日本一決定まで'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* 次戦プレビュー */}
        {nextUserGame && game.phase === 'REGULAR_SEASON' && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-slate-950/60 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-slate-800 px-2 py-0.5 font-bold text-slate-300">
                次戦 {nextUserGame.dateLabel}
              </span>
              {nextUserGame.gameType === 'INTERLEAGUE' && (
                <span className="rounded bg-amber-500/20 px-2 py-0.5 font-bold text-amber-300">
                  交流戦
                </span>
              )}
              <span className="text-slate-400">
                {game.teams[nextUserGame.homeTeamId].stadiumName}
              </span>
            </div>
            <div className="flex items-center gap-2 font-bold">
              <TeamChip
                shortName={game.teams[nextUserGame.awayTeamId].shortName}
                color={game.teams[nextUserGame.awayTeamId].primaryColor}
                name={game.teams[nextUserGame.awayTeamId].name}
              />
              <span className="text-slate-500">vs</span>
              <TeamChip
                shortName={game.teams[nextUserGame.homeTeamId].shortName}
                color={game.teams[nextUserGame.homeTeamId].primaryColor}
                name={game.teams[nextUserGame.homeTeamId].name}
              />
            </div>
          </div>
        )}
      </section>

      {/* ポストシーズン進行状況 */}
      {game.postseason.length > 0 && (
        <section className="rounded-2xl border border-amber-500/30 bg-slate-900/90 p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-sm font-black text-amber-300">
            <Trophy className="h-4 w-4" />
            {game.year}年 ポストシーズン
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {game.postseason.map((series) => {
              const high = game.teams[series.higherSeedTeamId];
              const low = game.teams[series.lowerSeedTeamId];
              const label =
                series.stage === 'JAPAN_SERIES'
                  ? '日本シリーズ'
                  : series.stage === 'CLIMAX_FINAL'
                    ? `${series.leagueId === 'CU' ? 'セ' : 'パ'} CSファイナル`
                    : `${series.leagueId === 'CU' ? 'セ' : 'パ'} CSファースト`;
              return (
                <div
                  key={series.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-3"
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-bold text-slate-200">{label}</span>
                    <span>{series.winsNeeded}勝先勝</span>
                  </div>
                  <div className="mt-2 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <TeamChip
                        shortName={high.shortName}
                        color={high.primaryColor}
                        name={high.name}
                      />
                      <span className="text-sm font-black tabular-nums text-white">
                        {series.higherSeedWins}勝
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <TeamChip
                        shortName={low.shortName}
                        color={low.primaryColor}
                        name={low.name}
                      />
                      <span className="text-sm font-black tabular-nums text-white">
                        {series.lowerSeedWins}勝
                      </span>
                    </div>
                  </div>
                  {series.winnerTeamId && (
                    <div className="mt-2 border-t border-slate-800 pt-1.5 text-[11px] font-bold text-emerald-300">
                      勝者：{game.teams[series.winnerTeamId].name}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 下段：3カラムダッシュボード (PC) / 2カラム (Tablet) / 1カラム (Mobile) */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {/* 自リーグミニ順位表 */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-white">
              {LEAGUE_NAMES[userTeam.leagueId].shortName} 順位表
            </h2>
            <Link
              to="/standings"
              className="inline-flex items-center text-xs font-semibold text-emerald-400 hover:text-emerald-300"
            >
              詳細 <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-right text-xs tabular-nums">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-1.5 text-left">順</th>
                  <th className="py-1.5 text-left">球団</th>
                  <th className="px-1.5 py-1.5">勝</th>
                  <th className="px-1.5 py-1.5">敗</th>
                  <th className="px-1.5 py-1.5">差</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {myLeagueStandings.map((row) => (
                  <tr
                    key={row.teamId}
                    className={row.teamId === userTeam.id ? 'bg-emerald-500/10' : ''}
                  >
                    <td className="py-2 text-left font-black text-slate-300">{row.rank}</td>
                    <td className="py-2 text-left">
                      <TeamChip
                        shortName={row.shortName}
                        color={row.primaryColor}
                        name={row.teamName}
                      />
                    </td>
                    <td className="px-1.5 py-2 font-bold text-white">{row.wins}</td>
                    <td className="px-1.5 py-2 text-slate-300">{row.losses}</td>
                    <td className="px-1.5 py-2 text-slate-400">
                      {row.rank === 1 ? '-' : row.gamesBehind.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 直近の試合結果（クリックでボックススコア表示） */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-white">直近の試合結果</h2>
            <span className="text-[11px] text-slate-400">タップで詳細スコア</span>
          </div>
          <div className="mt-3 space-y-2">
            {recentUserGames.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                「1日進む」からシーズンを開始してください
              </p>
            ) : (
              recentUserGames.map((g) => {
                const isHome = g.homeTeamId === userTeam.id;
                const myScore = isHome ? g.homeScore : g.awayScore;
                const oppScore = isHome ? g.awayScore : g.homeScore;
                const opp = game.teams[isHome ? g.awayTeamId : g.homeTeamId];
                const outcome =
                  myScore > oppScore ? 'W' : myScore < oppScore ? 'L' : 'D';
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => openBoxScoreModal(g.id)}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-left text-xs transition hover:border-emerald-400/60 hover:bg-slate-800/70"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-black ${
                          outcome === 'W'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : outcome === 'L'
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-slate-700 text-slate-300'
                        }`}
                      >
                        {outcome === 'W' ? '勝' : outcome === 'L' ? '敗' : '分'}
                      </span>
                      <span className="w-11 shrink-0 text-[11px] text-slate-400 tabular-nums">
                        {g.dateLabel}
                      </span>
                      <span className="truncate font-semibold text-slate-200">
                        {isHome ? 'vs' : '@'} {opp.name}
                      </span>
                    </div>
                    <span className="shrink-0 font-black tabular-nums text-white">
                      {myScore} - {oppScore}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* リーグニュース */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 md:col-span-2 lg:col-span-1">
          <h2 className="flex items-center gap-1.5 text-sm font-black text-white">
            <Newspaper className="h-4 w-4 text-emerald-400" />
            球団・リーグ速報
          </h2>
          <div className="mt-3 max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
            {game.news.slice(0, 15).map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3 text-xs"
              >
                <div className="flex items-center gap-2 text-[10px] text-slate-400">
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-semibold text-slate-300">
                    {item.dateLabel}
                  </span>
                </div>
                <p className="mt-1 font-bold text-slate-100">{item.title}</p>
                {item.detail && <p className="mt-0.5 text-[11px] text-slate-400">{item.detail}</p>}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
