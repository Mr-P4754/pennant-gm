import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { loadBoxScoreFromDB } from '../../db/database';
import { formatInnings, POSITION_LABELS } from '../../engine/rank';
import { useGameStore } from '../../store/useGameStore';
import { useUIStore } from '../../store/useUIStore';
import type { GameBoxScore } from '../../types/match';
import { TeamChip } from '../common/RankBadge';

/** 試合の詳細ボックススコアモーダル（IndexedDB gameLogs から遅延ロード） */
export function BoxScoreModal() {
  const gameId = useUIStore((s) => s.selectedBoxScoreGameId);
  const closeBoxScoreModal = useUIStore((s) => s.closeBoxScoreModal);
  const openPlayerModal = useUIStore((s) => s.openPlayerModal);
  const game = useGameStore((s) => s.game);

  const [box, setBox] = useState<GameBoxScore | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!gameId || !game) {
      setBox(null);
      return;
    }
    let active = true;
    setLoading(true);
    loadBoxScoreFromDB(game.saveId, gameId).then((res) => {
      if (active) {
        setBox(res);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [gameId, game]);

  if (!gameId || !game) return null;

  const homeTeam = box ? game.teams[box.homeTeamId] : null;
  const awayTeam = box ? game.teams[box.awayTeamId] : null;
  const maxInnings = box ? Math.max(9, box.homeInnings.length, box.awayInnings.length) : 9;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={closeBoxScoreModal}
    >
      <div
        className="max-h-[92dvh] w-full max-w-4xl overflow-y-auto rounded-t-2xl border border-slate-700 bg-slate-900 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-slate-900/95 px-5 py-3.5 backdrop-blur">
          <div>
            <h2 className="text-base font-black text-white">試合ボックススコア</h2>
            {box && (
              <p className="text-xs text-slate-400">
                {box.year}年 {box.dateLabel} ・ {box.stadiumName}（観衆{' '}
                {box.attendance.toLocaleString()}人）
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="閉じる"
            onClick={closeBoxScoreModal}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-5 pb-safe">
          {loading && <p className="py-12 text-center text-sm text-slate-400">読込中...</p>}
          {!loading && !box && (
            <p className="py-12 text-center text-sm text-slate-400">
              この試合の詳細ログが見つかりません。
            </p>
          )}

          {box && homeTeam && awayTeam && (
            <>
              {/* ラインスコア */}
              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <table className="w-full min-w-[460px] text-center text-xs tabular-nums">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-1.5 text-left pl-2">チーム</th>
                      {Array.from({ length: maxInnings }, (_, i) => (
                        <th key={i} className="w-7 py-1.5">
                          {i + 1}
                        </th>
                      ))}
                      <th className="w-9 border-l border-slate-800 py-1.5 font-black text-white">R</th>
                      <th className="w-9 py-1.5">H</th>
                      <th className="w-9 py-1.5">E</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {[
                      { team: awayTeam, innings: box.awayInnings, r: box.awayScore, h: box.awayHits, e: box.awayErrors },
                      { team: homeTeam, innings: box.homeInnings, r: box.homeScore, h: box.homeHits, e: box.homeErrors },
                    ].map((row) => (
                      <tr key={row.team.id}>
                        <td className="py-2 pl-2 text-left">
                          <TeamChip
                            shortName={row.team.shortName}
                            color={row.team.primaryColor}
                            name={row.team.name}
                          />
                        </td>
                        {Array.from({ length: maxInnings }, (_, i) => (
                          <td key={i} className="py-2 text-slate-300">
                            {row.innings[i] !== undefined ? row.innings[i] : '-'}
                          </td>
                        ))}
                        <td className="border-l border-slate-800 py-2 text-sm font-black text-emerald-300">
                          {row.r}
                        </td>
                        <td className="py-2 text-slate-200">{row.h}</td>
                        <td className="py-2 text-slate-400">{row.e}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* ハイライト */}
              {box.highlights.length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5">
                  <div className="text-[11px] font-bold text-amber-300">ハイライト</div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-amber-100">
                    {box.highlights.map((h, i) => (
                      <span key={i}>・{h}</span>
                    ))}
                  </div>
                </div>
              )}

              {/* 打撃・投手ボックススコア（2カラム on Desktop） */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {[
                  { team: awayTeam, batters: box.awayBatters, pitchers: box.awayPitchers },
                  { team: homeTeam, batters: box.homeBatters, pitchers: box.homePitchers },
                ].map(({ team, batters, pitchers }) => (
                  <div
                    key={team.id}
                    className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"
                  >
                    <TeamChip shortName={team.shortName} color={team.primaryColor} name={team.name} />

                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-xs tabular-nums">
                        <thead className="border-b border-slate-800 text-slate-400">
                          <tr>
                            <th className="py-1 text-left">打者</th>
                            <th className="px-1.5 py-1">打数</th>
                            <th className="px-1.5 py-1">安打</th>
                            <th className="px-1.5 py-1">本</th>
                            <th className="px-1.5 py-1">打点</th>
                            <th className="px-1.5 py-1">四球</th>
                            <th className="px-1.5 py-1">三振</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/50">
                          {batters.map((b) => (
                            <tr key={`${b.order}_${b.playerId}`} className="hover:bg-slate-800/40">
                              <td className="py-1.5 text-left">
                                <button
                                  type="button"
                                  onClick={() => openPlayerModal(b.playerId)}
                                  className="inline-flex items-center gap-1.5 text-left hover:text-emerald-300"
                                >
                                  <span className="w-4 text-[10px] text-slate-500">
                                    {POSITION_LABELS[b.position]}
                                  </span>
                                  <span className="font-medium text-slate-200">{b.playerName}</span>
                                </button>
                              </td>
                              <td className="px-1.5 py-1.5">{b.ab}</td>
                              <td className="px-1.5 py-1.5 font-bold text-white">{b.hits}</td>
                              <td className="px-1.5 py-1.5 font-bold text-amber-300">
                                {b.hr || '-'}
                              </td>
                              <td className="px-1.5 py-1.5">{b.rbi || '-'}</td>
                              <td className="px-1.5 py-1.5 text-slate-400">{b.bb || '-'}</td>
                              <td className="px-1.5 py-1.5 text-slate-400">{b.so || '-'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="overflow-x-auto border-t border-slate-800 pt-2">
                      <table className="w-full text-right text-xs tabular-nums">
                        <thead className="border-b border-slate-800 text-slate-400">
                          <tr>
                            <th className="py-1 text-left">投手</th>
                            <th className="px-1.5 py-1">回</th>
                            <th className="px-1.5 py-1">被安</th>
                            <th className="px-1.5 py-1">失点</th>
                            <th className="px-1.5 py-1">奪三</th>
                            <th className="px-1.5 py-1">四球</th>
                            <th className="px-1.5 py-1">球数</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/50">
                          {pitchers.map((p) => (
                            <tr key={p.playerId} className="hover:bg-slate-800/40">
                              <td className="py-1.5 text-left">
                                <button
                                  type="button"
                                  onClick={() => openPlayerModal(p.playerId)}
                                  className="inline-flex items-center gap-1.5 text-left hover:text-emerald-300"
                                >
                                  {p.decision && (
                                    <span
                                      className={`rounded px-1 text-[10px] font-black ${
                                        p.decision === 'W'
                                          ? 'bg-emerald-500/20 text-emerald-300'
                                          : p.decision === 'L'
                                            ? 'bg-red-500/20 text-red-300'
                                            : 'bg-sky-500/20 text-sky-300'
                                      }`}
                                    >
                                      {p.decision}
                                    </span>
                                  )}
                                  <span className="font-medium text-slate-200">{p.playerName}</span>
                                </button>
                              </td>
                              <td className="px-1.5 py-1.5 font-semibold">
                                {formatInnings(p.outsPitched)}
                              </td>
                              <td className="px-1.5 py-1.5">{p.hitsAllowed}</td>
                              <td className="px-1.5 py-1.5 font-bold text-white">
                                {p.runsAllowed}
                              </td>
                              <td className="px-1.5 py-1.5">{p.so}</td>
                              <td className="px-1.5 py-1.5 text-slate-400">{p.bbAllowed}</td>
                              <td className="px-1.5 py-1.5 text-slate-400">{p.pitchesThrown}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
