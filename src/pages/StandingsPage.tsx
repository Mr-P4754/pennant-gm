import { useState } from 'react';
import { LEAGUE_NAMES } from '../data/teams';
import { formatAvg, formatEra, formatInnings } from '../engine/rank';
import {
  computeLeagueStandings,
  getBatterLeaders,
  getPitcherLeaders,
  type BatterLeaderMetric,
  type PitcherLeaderMetric,
} from '../engine/standings';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';
import type { LeagueId } from '../types/team';
import { TeamChip } from '../components/common/RankBadge';

type StatsTab = 'STANDINGS' | 'BATTING' | 'PITCHING' | 'GAMES';

export function StandingsPage() {
  const game = useGameStore((s) => s.game);
  const openPlayerModal = useUIStore((s) => s.openPlayerModal);
  const openBoxScoreModal = useUIStore((s) => s.openBoxScoreModal);

  const [tab, setTab] = useState<StatsTab>('STANDINGS');
  const [leagueFilter, setLeagueFilter] = useState<LeagueId | 'ALL'>('ALL');
  const [batterMetric, setBatterMetric] = useState<BatterLeaderMetric>('AVG');
  const [pitcherMetric, setPitcherMetric] = useState<PitcherLeaderMetric>('ERA');
  const [gameFilterTeam, setGameFilterTeam] = useState<string>('USER');

  if (!game) return null;

  const cuStandings = computeLeagueStandings(game, 'CU');
  const pfStandings = computeLeagueStandings(game, 'PF');
  const batterLeaders = getBatterLeaders(game, batterMetric, leagueFilter, 20);
  const pitcherLeaders = getPitcherLeaders(game, pitcherMetric, leagueFilter, 20);

  const playedGames = game.schedule
    .filter((g) => {
      if (!g.played) return false;
      if (gameFilterTeam === 'ALL') return true;
      const targetId = gameFilterTeam === 'USER' ? game.userTeamId : gameFilterTeam;
      return g.homeTeamId === targetId || g.awayTeamId === targetId;
    })
    .slice(-40)
    .reverse();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
      {/* 1行ヘッダー＆タブ */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5">
        <h1 className="text-sm font-black text-white sm:text-base">{game.year}年 順位・成績</h1>
        <div className="flex gap-1 rounded-lg border border-slate-800 bg-slate-900 p-0.5">
          {[
            { id: 'STANDINGS' as const, label: '順位表' },
            { id: 'BATTING' as const, label: '打撃' },
            { id: 'PITCHING' as const, label: '投手' },
            { id: 'GAMES' as const, label: '試合ログ' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`h-7 rounded-md px-2.5 text-[11px] font-black transition ${
                tab === t.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* コンテンツ単一スクロール領域 */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">

      {/* 順位表 */}
      {tab === 'STANDINGS' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {[
            { id: 'CU' as const, rows: cuStandings },
            { id: 'PF' as const, rows: pfStandings },
          ].map(({ id, rows }) => (
            <section
              key={id}
              className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4"
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-black text-emerald-300">{LEAGUE_NAMES[id].name}</h2>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                  {LEAGUE_NAMES[id].useDH ? 'DHあり' : 'DHなし'}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-right text-xs tabular-nums">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 text-left">順</th>
                      <th className="sticky left-0 bg-slate-900 py-2 text-left pr-2">球団</th>
                      <th className="px-1.5 py-2">試</th>
                      <th className="px-1.5 py-2">勝</th>
                      <th className="px-1.5 py-2">敗</th>
                      <th className="px-1.5 py-2">分</th>
                      <th className="px-1.5 py-2">勝率</th>
                      <th className="px-1.5 py-2">差</th>
                      <th className="px-1.5 py-2">得失差</th>
                      <th className="px-1.5 py-2">連勝敗</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {rows.map((row) => (
                      <tr
                        key={row.teamId}
                        className={`${
                          row.teamId === game.userTeamId ? 'bg-emerald-500/10' : ''
                        } ${row.rank === 3 ? 'border-b-2 border-b-amber-500/40' : ''}`}
                      >
                        <td className="py-2.5 text-left font-black text-slate-300">{row.rank}</td>
                        <td className="sticky left-0 bg-slate-900/95 py-2.5 pr-2 text-left">
                          <TeamChip
                            shortName={row.shortName}
                            color={row.primaryColor}
                            name={row.teamName}
                          />
                        </td>
                        <td className="px-1.5 py-2.5 text-slate-300">{row.games}</td>
                        <td className="px-1.5 py-2.5 font-bold text-white">{row.wins}</td>
                        <td className="px-1.5 py-2.5 text-slate-300">{row.losses}</td>
                        <td className="px-1.5 py-2.5 text-slate-400">{row.draws}</td>
                        <td className="px-1.5 py-2.5 font-bold text-emerald-300">
                          {row.winPct.toFixed(3).replace(/^0/, '')}
                        </td>
                        <td className="px-1.5 py-2.5 text-slate-400">
                          {row.rank === 1 ? '-' : row.gamesBehind.toFixed(1)}
                        </td>
                        <td
                          className={`px-1.5 py-2.5 font-semibold ${
                            row.runDiff >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {row.runDiff > 0 ? `+${row.runDiff}` : row.runDiff}
                        </td>
                        <td className="px-1.5 py-2.5 text-slate-300">{row.streak}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[10px] text-slate-500">
                ※上位3球団（黄線より上）がクライマックスシリーズ進出
              </p>
            </section>
          ))}
        </div>
      )}

      {/* 打撃ランキング */}
      {tab === 'BATTING' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['AVG', '打率'],
                  ['HR', '本塁打'],
                  ['RBI', '打点'],
                  ['HITS', '安打'],
                  ['SB', '盗塁'],
                  ['OPS', 'OPS'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setBatterMetric(m)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    batterMetric === m
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              {(
                [
                  ['ALL', '12球団'],
                  ['CU', 'セ'],
                  ['PF', 'パ'],
                ] as const
              ).map(([l, label]) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLeagueFilter(l)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                    leagueFilter === l ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[600px] text-right text-xs tabular-nums">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 text-left">順</th>
                  <th className="sticky left-0 bg-slate-900 py-2 text-left pr-3">選手名</th>
                  <th className="px-2 py-2 text-left">球団</th>
                  <th className="px-2 py-2">試合</th>
                  <th className="px-2 py-2">打率</th>
                  <th className="px-2 py-2">安打</th>
                  <th className="px-2 py-2">本塁打</th>
                  <th className="px-2 py-2">打点</th>
                  <th className="px-2 py-2">盗塁</th>
                  <th className="px-2 py-2">OPS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {batterLeaders.map((p, idx) => {
                  const b = p.seasonStats.batting;
                  const team = p.teamId ? game.teams[p.teamId] : null;
                  const obp = b.pa > 0 ? (b.hits + b.bb) / b.pa : 0;
                  const slg =
                    b.ab > 0
                      ? (b.hits + b.doubles + b.triples * 2 + b.hr * 3) / b.ab
                      : 0;
                  return (
                    <tr
                      key={p.id}
                      className={p.teamId === game.userTeamId ? 'bg-emerald-500/10' : ''}
                    >
                      <td className="py-2 text-left font-black text-slate-400">{idx + 1}</td>
                      <td className="sticky left-0 bg-slate-900/95 py-2 pr-3 text-left">
                        <button
                          type="button"
                          onClick={() => openPlayerModal(p.id)}
                          className="font-bold text-white hover:text-emerald-300"
                        >
                          {p.name}
                        </button>
                      </td>
                      <td className="px-2 py-2 text-left">
                        {team && <TeamChip shortName={team.shortName} color={team.primaryColor} />}
                      </td>
                      <td className="px-2 py-2 text-slate-300">{b.games}</td>
                      <td className="px-2 py-2 font-bold text-emerald-300">
                        {formatAvg(b.hits, b.ab)}
                      </td>
                      <td className="px-2 py-2 text-slate-200">{b.hits}</td>
                      <td className="px-2 py-2 font-bold text-amber-300">{b.hr}</td>
                      <td className="px-2 py-2 text-slate-200">{b.rbi}</td>
                      <td className="px-2 py-2 text-slate-300">{b.sb}</td>
                      <td className="px-2 py-2 text-sky-300">{(obp + slg).toFixed(3)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 投手ランキング */}
      {tab === 'PITCHING' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['ERA', '防御率'],
                  ['WINS', '勝利'],
                  ['SO', '奪三振'],
                  ['SAVES', 'セーブ'],
                  ['HOLDS', 'ホールド'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPitcherMetric(m)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    pitcherMetric === m
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              {(
                [
                  ['ALL', '12球団'],
                  ['CU', 'セ'],
                  ['PF', 'パ'],
                ] as const
              ).map(([l, label]) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLeagueFilter(l)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                    leagueFilter === l ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[600px] text-right text-xs tabular-nums">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 text-left">順</th>
                  <th className="sticky left-0 bg-slate-900 py-2 text-left pr-3">選手名</th>
                  <th className="px-2 py-2 text-left">球団</th>
                  <th className="px-2 py-2">登板</th>
                  <th className="px-2 py-2">防御率</th>
                  <th className="px-2 py-2">勝</th>
                  <th className="px-2 py-2">敗</th>
                  <th className="px-2 py-2">S</th>
                  <th className="px-2 py-2">H</th>
                  <th className="px-2 py-2">投球回</th>
                  <th className="px-2 py-2">奪三振</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {pitcherLeaders.map((p, idx) => {
                  const st = p.seasonStats.pitching;
                  const team = p.teamId ? game.teams[p.teamId] : null;
                  return (
                    <tr
                      key={p.id}
                      className={p.teamId === game.userTeamId ? 'bg-emerald-500/10' : ''}
                    >
                      <td className="py-2 text-left font-black text-slate-400">{idx + 1}</td>
                      <td className="sticky left-0 bg-slate-900/95 py-2 pr-3 text-left">
                        <button
                          type="button"
                          onClick={() => openPlayerModal(p.id)}
                          className="font-bold text-white hover:text-emerald-300"
                        >
                          {p.name}
                        </button>
                      </td>
                      <td className="px-2 py-2 text-left">
                        {team && <TeamChip shortName={team.shortName} color={team.primaryColor} />}
                      </td>
                      <td className="px-2 py-2 text-slate-300">{st.games}</td>
                      <td className="px-2 py-2 font-bold text-emerald-300">
                        {formatEra(st.earnedRuns, st.outsPitched)}
                      </td>
                      <td className="px-2 py-2 font-bold text-white">{st.wins}</td>
                      <td className="px-2 py-2 text-slate-300">{st.losses}</td>
                      <td className="px-2 py-2 text-amber-300">{st.saves}</td>
                      <td className="px-2 py-2 text-sky-300">{st.holds}</td>
                      <td className="px-2 py-2 text-slate-300">
                        {formatInnings(st.outsPitched)}
                      </td>
                      <td className="px-2 py-2 text-slate-200">{st.so}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 試合結果ログ */}
      {tab === 'GAMES' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-black text-white">消化済み試合一覧（最新40試合）</h2>
            <select
              value={gameFilterTeam}
              onChange={(e) => setGameFilterTeam(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-bold text-white"
            >
              <option value="USER">自球団の試合のみ</option>
              <option value="ALL">全12球団の試合</option>
              {Object.values(game.teams).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
            {playedGames.length === 0 ? (
              <p className="col-span-full py-10 text-center text-xs text-slate-500">
                まだ終了した試合はありません。
              </p>
            ) : (
              playedGames.map((g) => {
                const away = game.teams[g.awayTeamId];
                const home = game.teams[g.homeTeamId];
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => openBoxScoreModal(g.id)}
                    className="flex min-h-[54px] items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-left text-xs transition hover:border-emerald-400/60"
                  >
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">
                        {g.dateLabel} ・ {home.stadiumName}
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <TeamChip shortName={away.shortName} color={away.primaryColor} />
                        <span className="font-bold text-slate-200">{away.shortName}</span>
                        <span className="font-black text-white tabular-nums">
                          {g.awayScore} - {g.homeScore}
                        </span>
                        <span className="font-bold text-slate-200">{home.shortName}</span>
                        <TeamChip shortName={home.shortName} color={home.primaryColor} />
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold text-emerald-400">
                      詳細 →
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>
      )}
      </div>
    </div>
  );
}
