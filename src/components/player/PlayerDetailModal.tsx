import { ArrowDownUp, Sparkles, X } from 'lucide-react';
import { TRAINING_FOCUS_LABELS } from '../../engine/growth';
import {
  calcPlayerOverall,
  formatAvg,
  formatEra,
  formatInnings,
  formatMoney,
  PITCH_LABELS,
  POSITION_LABELS,
} from '../../engine/rank';
import { useGameStore } from '../../store/useGameStore';
import { useUIStore } from '../../store/useUIStore';
import type { TrainingFocus } from '../../types/player';
import { ConditionBadge, RankBadge, TeamChip } from '../common/RankBadge';
import { SpecialAbilityBadges } from '../common/SpecialAbilityBadges';

const BATTER_FOCUSES: TrainingFocus[] = ['BALANCED', 'CONTACT', 'POWER', 'SPEED', 'FIELDING'];
const PITCHER_FOCUSES: TrainingFocus[] = ['BALANCED', 'VELOCITY', 'CONTROL', 'STAMINA', 'BREAKING'];
const GROWTH_LABELS: Record<string, string> = {
  EARLY: '早熟',
  NORMAL: '普通',
  LATE: '晩成',
  SUPER_LATE: '超晩成',
};

/** 選手の能力・成績詳細モーダル */
export function PlayerDetailModal() {
  const playerId = useUIStore((s) => s.selectedPlayerId);
  const closePlayerModal = useUIStore((s) => s.closePlayerModal);
  const game = useGameStore((s) => s.game);
  const togglePlayerRosterStatus = useGameStore((s) => s.togglePlayerRosterStatus);
  const setPlayerTrainingFocus = useGameStore((s) => s.setPlayerTrainingFocus);

  if (!playerId || !game) return null;
  const player = game.players[playerId];
  if (!player) return null;

  const team = player.teamId ? game.teams[player.teamId] : null;
  const isUserTeam = player.teamId === game.userTeamId;
  const ovr = calcPlayerOverall(player);
  const sb = player.seasonStats.batting;
  const sp = player.seasonStats.pitching;
  const cb = player.careerStats.batting;
  const cp = player.careerStats.pitching;

  const handLabel = `${player.throwHand === 'R' ? '右投' : '左投'}${
    player.batHand === 'R' ? '右打' : player.batHand === 'L' ? '左打' : '両打'
  }`;

  const batterRows = [
    { label: 'ミート', value: player.batter.contact },
    { label: 'パワー', value: player.batter.power },
    { label: '走力', value: player.batter.speed },
    { label: '肩力', value: player.batter.arm },
    { label: '守備力', value: player.batter.fielding },
    { label: '捕球', value: player.batter.catching },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={closePlayerModal}
    >
      <div
        className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-slate-700/80 bg-slate-900 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー */}
        <div
          className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-800 px-5 py-4 backdrop-blur"
          style={{
            background: team
              ? `linear-gradient(135deg, ${team.primaryColor}33 0%, rgba(15,23,42,0.96) 65%)`
              : 'rgba(15,23,42,0.96)',
          }}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-black text-slate-200 tabular-nums">
                #{player.uniformNumber}
              </span>
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-xs font-bold text-emerald-300">
                {POSITION_LABELS[player.primaryPosition]}
              </span>
              <span
                className={`rounded px-2 py-0.5 text-xs font-bold ${
                  player.rosterStatus === 'ICHI_GUN'
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'bg-slate-700 text-slate-300'
                }`}
              >
                {player.rosterStatus === 'ICHI_GUN' ? '1軍' : '2軍'}
              </span>
              <ConditionBadge condition={player.condition} />
              {player.awakened && (
                <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-black text-amber-300">
                  <Sparkles className="h-3 w-3" /> 覚醒
                </span>
              )}
              {player.injuryDays > 0 && (
                <span className="rounded bg-red-500/20 px-2 py-0.5 text-[11px] font-black text-red-300">
                  負傷 残{player.injuryDays}日
                </span>
              )}
            </div>
            <h2 className="mt-1.5 text-xl font-black tracking-tight text-white">
              {player.name}
              {player.isForeign && (
                <span className="ml-2 text-xs font-semibold text-amber-300">助っ人</span>
              )}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
              {team && <TeamChip shortName={team.shortName} color={team.primaryColor} name={team.name} />}
              <span>{player.age}歳（プロ{player.proYears}年目）</span>
              <span>{handLabel}</span>
              <span className="font-semibold text-amber-300">年俸 {formatMoney(player.salary)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">総合力</div>
              <RankBadge value={ovr} size="md" />
            </div>
            <button
              type="button"
              aria-label="閉じる"
              onClick={closePlayerModal}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="space-y-5 p-5 pb-safe">
          {/* 疲労バー & 1/2軍操作 */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="min-w-[180px] flex-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-400">疲労度</span>
                <span className="font-bold tabular-nums text-slate-200">{player.fatigue}%</span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all ${
                    player.fatigue >= 75
                      ? 'bg-red-500'
                      : player.fatigue >= 45
                        ? 'bg-amber-400'
                        : 'bg-emerald-500'
                  }`}
                  style={{ width: `${player.fatigue}%` }}
                />
              </div>
            </div>
            {isUserTeam && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="個人練習方針"
                  value={player.trainingFocus}
                  onChange={(e) =>
                    setPlayerTrainingFocus(player.id, e.target.value as TrainingFocus)
                  }
                  className="min-h-[40px] rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-bold text-emerald-300"
                >
                  {(player.primaryPosition === 'P' ? PITCHER_FOCUSES : BATTER_FOCUSES).map(
                    (f) => (
                      <option key={f} value={f}>
                        練習: {TRAINING_FOCUS_LABELS[f]}
                      </option>
                    ),
                  )}
                </select>
                <button
                  type="button"
                  onClick={() => togglePlayerRosterStatus(player.id)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-white transition hover:border-emerald-400 hover:bg-slate-700"
                >
                  <ArrowDownUp className="h-3.5 w-3.5 text-emerald-400" />
                  {player.rosterStatus === 'ICHI_GUN' ? '2軍へ降格' : '1軍へ昇格'}
                </button>
              </div>
            )}
          </div>

          {/* 特殊能力＆成長タイプ */}
          <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                特殊能力・育成プロファイル
              </h3>
              <span className="text-[11px] text-slate-400">
                成長タイプ: <strong className="text-slate-200">{GROWTH_LABELS[player.growthType] ?? '普通'}</strong>
              </span>
            </div>
            <div className="mt-2.5">
              {player.specialAbilities.length > 0 ? (
                <SpecialAbilityBadges ids={player.specialAbilities} />
              ) : (
                <p className="text-xs text-slate-500">保有する特殊能力はありません</p>
              )}
            </div>
          </section>

          {/* 投手能力 */}
          {player.pitcher && (
            <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                投手能力
              </h3>
              <div className="mt-3 grid grid-cols-3 gap-3">
                <div className="rounded-lg bg-slate-900 p-2.5 text-center">
                  <div className="text-[11px] text-slate-400">球速</div>
                  <div className="mt-1 text-lg font-black tabular-nums text-white">
                    {player.pitcher.velocity}
                    <span className="ml-0.5 text-xs font-normal text-slate-400">km/h</span>
                  </div>
                </div>
                <div className="rounded-lg bg-slate-900 p-2.5 text-center">
                  <div className="text-[11px] text-slate-400">コントロール</div>
                  <div className="mt-1">
                    <RankBadge value={player.pitcher.control} size="md" />
                  </div>
                </div>
                <div className="rounded-lg bg-slate-900 p-2.5 text-center">
                  <div className="text-[11px] text-slate-400">スタミナ</div>
                  <div className="mt-1">
                    <RankBadge value={player.pitcher.stamina} size="md" />
                  </div>
                </div>
              </div>

              <div className="mt-3">
                <div className="text-xs text-slate-400">変化球</div>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {player.pitcher.pitches.map((pt, i) => (
                    <span
                      key={`${pt.type}_${i}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-200"
                    >
                      <span>{PITCH_LABELS[pt.type]}</span>
                      <span className="font-black text-sky-400">Lv.{pt.level}</span>
                    </span>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* 野手能力 */}
          <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                野手能力
              </h3>
              <span className="text-xs text-slate-300">
                弾道 <strong className="text-amber-300">{player.batter.trajectory}</strong>
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {batterRows.map((row) => (
                <div key={row.label} className="rounded-lg bg-slate-900 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-400">{row.label}</span>
                    <RankBadge value={row.value} />
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-400"
                      style={{ width: `${row.value}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* 守備適性 */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-400 mr-1">守備適性:</span>
              {Object.entries(player.positionFit).map(([pos, fit]) => (
                <span
                  key={pos}
                  className="rounded bg-slate-800 px-2 py-0.5 text-xs font-semibold text-slate-200"
                >
                  {POSITION_LABELS[pos]} {fit}
                </span>
              ))}
            </div>
          </section>

          {/* 成績（今季・通算） */}
          <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              {player.primaryPosition === 'P' ? '投手成績' : '打撃成績'}
            </h3>
            <div className="mt-3 overflow-x-auto">
              {player.primaryPosition === 'P' ? (
                <table className="w-full text-right text-xs tabular-nums">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-1.5 text-left">区分</th>
                      <th className="px-2 py-1.5">登板</th>
                      <th className="px-2 py-1.5">防御率</th>
                      <th className="px-2 py-1.5">勝</th>
                      <th className="px-2 py-1.5">敗</th>
                      <th className="px-2 py-1.5">S</th>
                      <th className="px-2 py-1.5">H</th>
                      <th className="px-2 py-1.5">投球回</th>
                      <th className="px-2 py-1.5">奪三振</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-slate-200">
                    {[
                      { label: '今季', st: sp },
                      { label: '通算', st: cp },
                    ].map(({ label, st }) => (
                      <tr key={label}>
                        <td className="py-2 text-left font-bold text-slate-300">{label}</td>
                        <td className="px-2 py-2">{st.games}</td>
                        <td className="px-2 py-2 font-bold text-emerald-300">
                          {formatEra(st.earnedRuns, st.outsPitched)}
                        </td>
                        <td className="px-2 py-2">{st.wins}</td>
                        <td className="px-2 py-2">{st.losses}</td>
                        <td className="px-2 py-2">{st.saves}</td>
                        <td className="px-2 py-2">{st.holds}</td>
                        <td className="px-2 py-2">{formatInnings(st.outsPitched)}</td>
                        <td className="px-2 py-2">{st.so}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-right text-xs tabular-nums">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-1.5 text-left">区分</th>
                      <th className="px-2 py-1.5">試合</th>
                      <th className="px-2 py-1.5">打率</th>
                      <th className="px-2 py-1.5">安打</th>
                      <th className="px-2 py-1.5">本塁打</th>
                      <th className="px-2 py-1.5">打点</th>
                      <th className="px-2 py-1.5">盗塁</th>
                      <th className="px-2 py-1.5">四球</th>
                      <th className="px-2 py-1.5">三振</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-slate-200">
                    {[
                      { label: '今季', st: sb },
                      { label: '通算', st: cb },
                    ].map(({ label, st }) => (
                      <tr key={label}>
                        <td className="py-2 text-left font-bold text-slate-300">{label}</td>
                        <td className="px-2 py-2">{st.games}</td>
                        <td className="px-2 py-2 font-bold text-emerald-300">
                          {formatAvg(st.hits, st.ab)}
                        </td>
                        <td className="px-2 py-2">{st.hits}</td>
                        <td className="px-2 py-2 font-bold text-amber-300">{st.hr}</td>
                        <td className="px-2 py-2">{st.rbi}</td>
                        <td className="px-2 py-2">{st.sb}</td>
                        <td className="px-2 py-2">{st.bb}</td>
                        <td className="px-2 py-2">{st.so}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
