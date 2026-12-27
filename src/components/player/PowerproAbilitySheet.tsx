import { useState } from 'react';
import { ArrowDownUp, Sparkles } from 'lucide-react';
import {
  getSpecialAbilityClass,
  SPECIAL_ABILITY_MAP,
  type SpecialAbilityDef,
} from '../../data/abilities';
import { TRAINING_FOCUS_LABELS } from '../../engine/growth';
import {
  calcPlayerOverall,
  formatAvg,
  formatEra,
  formatInnings,
  formatMoney,
  POSITION_LABELS,
} from '../../engine/rank';
import type { Player, TrainingFocus } from '../../types/player';
import type { Team } from '../../types/team';
import { TeamChip } from '../common/RankBadge';
import {
  ConditionFaceIcon,
  getPositionPlateStyle,
  PitchArsenalChart,
  PowerproRankValue,
  TrajectoryArrow,
} from './PowerproVisuals';

const BATTER_FOCUSES: TrainingFocus[] = ['BALANCED', 'CONTACT', 'POWER', 'SPEED', 'FIELDING'];
const PITCHER_FOCUSES: TrainingFocus[] = ['BALANCED', 'VELOCITY', 'CONTROL', 'STAMINA', 'BREAKING'];
const GROWTH_LABELS: Record<string, string> = {
  EARLY: '早熟',
  NORMAL: '普通',
  LATE: '晩成',
  SUPER_LATE: '超晩成',
};

type SheetTab = 'MAIN' | 'SUB' | 'PROFILE';

interface PowerproAbilitySheetProps {
  player: Player;
  team: Team | null;
  isUserTeam: boolean;
  onToggleRoster?: (playerId: string) => void;
  onChangeTrainingFocus?: (playerId: string, focus: TrainingFocus) => void;
}

/**
 * パワプロ2024-2025 スタイルの選手能力シート
 * - 投手能力（球速・コントロール・スタミナ・6方向変化球チャート・特能ボード）
 * - 野手能力（弾道矢印・ミパ走肩守捕のランク＆数値・特能ボード）
 * - 守備適性・プロフィール・今季＆通算成績・練習方針
 */
export function PowerproAbilitySheet({
  player,
  team,
  isUserTeam,
  onToggleRoster,
  onChangeTrainingFocus,
}: PowerproAbilitySheetProps) {
  const isPitcher = player.primaryPosition === 'P' && Boolean(player.pitcher);
  const [tab, setTab] = useState<SheetTab>('MAIN');
  const [selectedAbility, setSelectedAbility] = useState<SpecialAbilityDef | null>(null);

  const posStyle = getPositionPlateStyle(player.primaryPosition);
  const ovr = calcPlayerOverall(player);
  // パワプロ風の★スコア（総合力×5.5前後で200〜540程度に表現）
  const starRating = Math.round(ovr * 5.2 + player.specialAbilities.length * 14);
  const sb = player.seasonStats.batting;
  const sp = player.seasonStats.pitching;
  const cb = player.careerStats.batting;
  const cp = player.careerStats.pitching;

  const handLabel = `${player.throwHand === 'R' ? '右投' : '左投'}${
    player.batHand === 'R' ? '右打' : player.batHand === 'L' ? '左打' : '両打'
  }`;

  // 表示中の能力モード（投手ならMAIN=投手/SUB=野手、野手ならMAIN=野手/SUB=守備・成績）
  const showPitcherView = isPitcher && tab === 'MAIN';
  const showBatterView = (!isPitcher && tab === 'MAIN') || (isPitcher && tab === 'SUB');

  // 特殊能力をパワプロ風4列ボード（最低12スロット）に配置
  const abilityDefs = player.specialAbilities
    .map((id) => SPECIAL_ABILITY_MAP[id])
    .filter((d): d is SpecialAbilityDef => Boolean(d));
  const totalSlots = Math.max(12, Math.ceil(abilityDefs.length / 4) * 4);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-700/90 bg-slate-900 shadow-xl">
      {/* 上部タブ（パワプロ L1/R1 タブ風） */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/90 px-3 pt-2.5">
        <div className="flex gap-1">
          {(isPitcher
            ? [
                { id: 'MAIN' as const, label: '投手能力', activeCls: 'bg-rose-600 text-white' },
                { id: 'SUB' as const, label: '野手能力', activeCls: 'bg-sky-600 text-white' },
                { id: 'PROFILE' as const, label: '成績・育成', activeCls: 'bg-emerald-600 text-white' },
              ]
            : [
                { id: 'MAIN' as const, label: '野手能力', activeCls: 'bg-sky-600 text-white' },
                { id: 'PROFILE' as const, label: '守備・成績・育成', activeCls: 'bg-emerald-600 text-white' },
              ]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-t-lg px-3 py-1.5 text-xs font-black transition ${
                tab === t.id
                  ? t.activeCls
                  : 'bg-slate-800/80 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="pb-1.5 text-[11px] font-black tabular-nums text-amber-300">
          ★{starRating}
        </div>
      </div>

      {/* 選手ヘッダー帯（ポジション色名プレート＋背番号＋成績サマリー＋投打） */}
      <div className="border-b border-slate-800 bg-slate-900/95 p-3.5">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          {/* 左：名プレート・背番号・調子 */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 shadow-inner ${posStyle.bg} ${posStyle.border}`}
            >
              <span
                className={`inline-flex h-5 w-5 items-center justify-center rounded text-[11px] font-black ${posStyle.badgeBg}`}
              >
                {POSITION_LABELS[player.primaryPosition]}
              </span>
              <span className={`text-base font-black tracking-tight ${posStyle.text}`}>
                {player.name}
              </span>
              {player.isForeign && (
                <span className="rounded bg-slate-950/60 px-1 text-[10px] font-bold text-amber-300">
                  助
                </span>
              )}
            </div>

            <span className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-sm font-black tabular-nums text-white">
              #{player.uniformNumber}
            </span>

            <ConditionFaceIcon condition={player.condition} size={24} />

            <span
              className={`rounded-md px-2 py-0.5 text-[11px] font-black ${
                player.rosterStatus === 'ICHI_GUN'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {player.rosterStatus === 'ICHI_GUN' ? '1軍' : '2軍'}
            </span>

            {player.awakened && (
              <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-black text-amber-300">
                <Sparkles className="h-3 w-3" /> 覚醒
              </span>
            )}
            {player.injuryDays > 0 && (
              <span className="rounded-md bg-red-500/25 px-1.5 py-0.5 text-[11px] font-black text-red-300">
                負傷 残{player.injuryDays}日
              </span>
            )}
          </div>

          {/* 右：今季成績サマリー & 投打 */}
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1 text-slate-200">
              {isPitcher ? (
                <>
                  <span className="mr-1.5 text-[10px] text-slate-400">成績</span>
                  防 <strong className="text-emerald-300">{formatEra(sp.earnedRuns, sp.outsPitched)}</strong>{' '}
                  <strong>{sp.wins}</strong>勝<strong>{sp.losses}</strong>敗{' '}
                  {sp.holds}H {sp.saves}S
                </>
              ) : (
                <>
                  <span className="mr-1.5 text-[10px] text-slate-400">成績</span>
                  率 <strong className="text-emerald-300">{formatAvg(sb.hits, sb.ab)}</strong>{' '}
                  <strong className="text-amber-300">{sb.hr}</strong>本{' '}
                  <strong>{sb.rbi}</strong>点 {sb.sb}盗
                </>
              )}
            </div>
            <span className="rounded-lg border border-slate-800 bg-slate-950/80 px-2 py-1 text-[11px] font-bold text-slate-300">
              {handLabel} ・ {player.age}歳
            </span>
          </div>
        </div>
      </div>

      {/* 本体エリア */}
      <div className="p-3.5 sm:p-4">
        {/* 投手能力ビュー（パワプロ式2カラム：左＝球速/コ/ス/変化球チャート、右＝特能ボード） */}
        {showPitcherView && player.pitcher && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="space-y-2 md:col-span-5">
              {/* 適性バー */}
              <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5 text-xs">
                <span className="text-slate-400">起用適性</span>
                <div className="flex gap-1.5 font-black">
                  <span
                    className={
                      player.pitcher.starterFit >= 65 ? 'text-rose-400' : 'text-slate-600'
                    }
                  >
                    先
                  </span>
                  <span
                    className={
                      player.pitcher.relieverFit >= 65 ? 'text-sky-400' : 'text-slate-600'
                    }
                  >
                    中
                  </span>
                  <span
                    className={
                      player.pitcher.closerFit >= 65 ? 'text-amber-400' : 'text-slate-600'
                    }
                  >
                    抑
                  </span>
                </div>
              </div>

              {/* 球速・コントロール・スタミナ */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-2">
                  <span className="text-xs font-bold text-slate-300">球速</span>
                  <span className="text-lg font-black tabular-nums text-white">
                    {player.pitcher.velocity}
                    <span className="ml-1 text-xs font-semibold text-slate-400">km/h</span>
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-2">
                  <span className="text-xs font-bold text-slate-300">コントロール</span>
                  <PowerproRankValue value={player.pitcher.control} />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-2">
                  <span className="text-xs font-bold text-slate-300">スタミナ</span>
                  <PowerproRankValue value={player.pitcher.stamina} />
                </div>
              </div>

              {/* パワプロ風 6方向変化球チャート */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-2">
                <PitchArsenalChart
                  pitches={player.pitcher.pitches}
                  throwHand={player.throwHand}
                />
              </div>
            </div>

            {/* 右：特殊能力ボード（4列グリッド） */}
            <div className="flex flex-col justify-between gap-3 md:col-span-7">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400">
                    特殊能力（タップで説明表示）
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    疲労 {player.fatigue}%
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
                  {Array.from({ length: totalSlots }, (_, idx) => {
                    const def = abilityDefs[idx];
                    if (!def) {
                      return (
                        <div
                          key={`empty_${idx}`}
                          className="flex min-h-[34px] items-center justify-center rounded-md border border-slate-800/80 bg-slate-950/40"
                        />
                      );
                    }
                    const isSelected = selectedAbility?.id === def.id;
                    return (
                      <button
                        key={def.id}
                        type="button"
                        onClick={() => setSelectedAbility(def)}
                        className={`flex min-h-[34px] items-center justify-center rounded-md border px-1.5 py-1 text-center text-[11px] font-black transition ${getSpecialAbilityClass(
                          def.tier,
                        )} ${isSelected ? 'ring-2 ring-white' : ''}`}
                      >
                        {def.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 説明バー */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-slate-300">
                {selectedAbility ? (
                  <>
                    <strong className="mr-2 text-white">{selectedAbility.name}:</strong>
                    {selectedAbility.description}
                  </>
                ) : (
                  <span className="text-slate-500">
                    特殊能力プレートをタップすると効果の詳細が表示されます
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 野手能力ビュー（パワプロ式2カラム：左＝弾道＋ミパ走肩守捕、右＝特能ボード） */}
        {showBatterView && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="space-y-1.5 md:col-span-5">
              <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-2">
                <span className="text-xs font-bold text-slate-300">弾道</span>
                <TrajectoryArrow level={player.batter.trajectory} />
              </div>
              {[
                { label: 'ミート', value: player.batter.contact },
                { label: 'パワー', value: player.batter.power },
                { label: '走力', value: player.batter.speed },
                { label: '肩力', value: player.batter.arm },
                { label: '守備力', value: player.batter.fielding },
                { label: '捕球', value: player.batter.catching },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-1.5"
                >
                  <span className="text-xs font-bold text-slate-300">{stat.label}</span>
                  <PowerproRankValue value={stat.value} />
                </div>
              ))}
            </div>

            <div className="flex flex-col justify-between gap-3 md:col-span-7">
              <div className="space-y-3">
                {/* 守備位置適性チップ */}
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs">
                  <span className="text-slate-400 mr-1">守備適性</span>
                  {Object.entries(player.positionFit).map(([pos, fit]) => {
                    const st = getPositionPlateStyle(pos as Player['primaryPosition']);
                    return (
                      <span
                        key={pos}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-black ${st.bg} ${st.border} ${st.text}`}
                      >
                        <span>{POSITION_LABELS[pos]}</span>
                        <span className="tabular-nums opacity-90">{fit}</span>
                      </span>
                    );
                  })}
                </div>

                {/* 特殊能力4列ボード */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-400">
                      特殊能力（タップで説明表示）
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      疲労 {player.fatigue}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
                    {Array.from({ length: totalSlots }, (_, idx) => {
                      const def = abilityDefs[idx];
                      if (!def) {
                        return (
                          <div
                            key={`empty_b_${idx}`}
                            className="flex min-h-[34px] items-center justify-center rounded-md border border-slate-800/80 bg-slate-950/40"
                          />
                        );
                      }
                      const isSelected = selectedAbility?.id === def.id;
                      return (
                        <button
                          key={def.id}
                          type="button"
                          onClick={() => setSelectedAbility(def)}
                          className={`flex min-h-[34px] items-center justify-center rounded-md border px-1.5 py-1 text-center text-[11px] font-black transition ${getSpecialAbilityClass(
                            def.tier,
                          )} ${isSelected ? 'ring-2 ring-white' : ''}`}
                        >
                          {def.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-slate-300">
                {selectedAbility ? (
                  <>
                    <strong className="mr-2 text-white">{selectedAbility.name}:</strong>
                    {selectedAbility.description}
                  </>
                ) : (
                  <span className="text-slate-500">
                    特殊能力プレートをタップすると効果の詳細が表示されます
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* プロフィール・成績・育成タブ */}
        {tab === 'PROFILE' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[10px] text-slate-400">所属球団</div>
                <div className="mt-1">
                  {team ? (
                    <TeamChip shortName={team.shortName} color={team.primaryColor} name={team.name} />
                  ) : (
                    '自由契約'
                  )}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[10px] text-slate-400">年俸</div>
                <div className="mt-1 font-black tabular-nums text-amber-300">
                  {formatMoney(player.salary)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[10px] text-slate-400">年齢 / プロ年数</div>
                <div className="mt-1 font-bold text-white">
                  {player.age}歳（{player.proYears}年目）
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-[10px] text-slate-400">成長タイプ</div>
                <div className="mt-1 font-bold text-emerald-300">
                  {GROWTH_LABELS[player.growthType] ?? '普通'}
                </div>
              </div>
            </div>

            {/* 成績カード（横スクロール不要のグリッド表示） */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                { title: '今季成績', b: sb, p: sp },
                { title: '通算成績', b: cb, p: cp },
              ].map(({ title, b, p }) => (
                <div
                  key={title}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs tabular-nums"
                >
                  <div className="font-black text-emerald-400">{title}</div>
                  {isPitcher ? (
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      <div>
                        <div className="text-[10px] text-slate-400">防御率</div>
                        <div className="font-black text-emerald-300">
                          {formatEra(p.earnedRuns, p.outsPitched)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">登板 / 勝敗</div>
                        <div className="font-bold text-white">
                          {p.games} ({p.wins}勝{p.losses}敗)
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">S / H</div>
                        <div className="font-bold text-amber-300">
                          {p.saves}S / {p.holds}H
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">投球回</div>
                        <div className="font-bold text-slate-200">
                          {formatInnings(p.outsPitched)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">奪三振</div>
                        <div className="font-bold text-slate-200">{p.so}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">被安 / 四球</div>
                        <div className="font-bold text-slate-200">
                          {p.hitsAllowed} / {p.bbAllowed}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      <div>
                        <div className="text-[10px] text-slate-400">打率</div>
                        <div className="font-black text-emerald-300">
                          {formatAvg(b.hits, b.ab)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">本塁打</div>
                        <div className="font-black text-amber-300">{b.hr}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">打点</div>
                        <div className="font-bold text-white">{b.rbi}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">試合 / 安打</div>
                        <div className="font-bold text-slate-200">
                          {b.games}試 / {b.hits}安
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">盗塁</div>
                        <div className="font-bold text-slate-200">{b.sb}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">四球 / 三振</div>
                        <div className="font-bold text-slate-200">
                          {b.bb} / {b.so}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 操作フッター（自球団のみ：練習方針＋1/2軍昇降格） */}
        {isUserTeam && (onChangeTrainingFocus || onToggleRoster) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
            {onChangeTrainingFocus && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-400">個人練習:</span>
                <select
                  aria-label="個人練習方針"
                  value={player.trainingFocus}
                  onChange={(e) =>
                    onChangeTrainingFocus(player.id, e.target.value as TrainingFocus)
                  }
                  className="min-h-[38px] rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs font-bold text-emerald-300"
                >
                  {(isPitcher ? PITCHER_FOCUSES : BATTER_FOCUSES).map((f) => (
                    <option key={f} value={f}>
                      {TRAINING_FOCUS_LABELS[f]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {onToggleRoster && (
              <button
                type="button"
                onClick={() => onToggleRoster(player.id)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-white transition hover:border-emerald-400 hover:bg-slate-700"
              >
                <ArrowDownUp className="h-3.5 w-3.5 text-emerald-400" />
                {player.rosterStatus === 'ICHI_GUN' ? '2軍へ降格' : '1軍へ昇格'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
