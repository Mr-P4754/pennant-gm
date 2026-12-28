import { useState } from 'react';
import { ArrowDownUp, ArrowRight, Sparkles } from 'lucide-react';
import {
  getSpecialAbilityClass,
  SPECIAL_ABILITY_MAP,
  type SpecialAbilityDef,
} from '../../data/abilities';
import {
  ALL_PITCH_CATEGORIES,
  ALL_TRAINING_POSITIONS,
  getCoachLearnableAbilitiesForPlayer,
  getPlayerGrowthPhase,
  GROWTH_TYPE_LABELS,
  TRAINING_FOCUS_LABELS,
} from '../../engine/growth';
import {
  ABILITY_TYPE_META,
  getPotentialProgress,
  POTENTIAL_STAT_LABELS,
} from '../../engine/potential';
import { useGameStore } from '../../store/useGameStore';
import {
  calcPlayerOverall,
  formatAvg,
  formatEra,
  formatInnings,
  formatMoney,
  getConsolidatedPositionFits,
  getEffectivePositionFit,
  isOutfieldPosition,
  PITCH_LABELS,
  POSITION_LABELS,
} from '../../engine/rank';
import type {
  PitchCategory,
  Player,
  TrainingFocus,
  TrainingTargetPosition,
} from '../../types/player';
import type { Team } from '../../types/team';
import { TeamChip } from '../common/RankBadge';
import {
  AbilityTypeBadge,
  ConditionFaceIcon,
  FieldingPositionMap,
  ForeignSlotBadge,
  getPositionPlateStyle,
  GrowthPhaseBadge,
  PitchArsenalChart,
  PlayerNamePlate,
  PowerproRankLetter,
  PowerproRankValue,
  TrajectoryArrow,
} from './PowerproVisuals';

const BATTER_FOCUSES: TrainingFocus[] = [
  'AUTO_WEAKNESS',
  'AUTO_STRENGTH',
  'AUTO_AVERAGE',
  'BALANCED',
  'CONTACT',
  'POWER',
  'SPEED',
  'FIELDING',
  'SUB_POSITION',
  'COACH_ABILITY',
];
const PITCHER_FOCUSES: TrainingFocus[] = [
  'AUTO_WEAKNESS',
  'AUTO_STRENGTH',
  'AUTO_AVERAGE',
  'BALANCED',
  'VELOCITY',
  'CONTROL',
  'STAMINA',
  'BREAKING',
  'PITCH_LEARN',
  'COACH_ABILITY',
];

type SheetTab = 'MAIN' | 'SUB' | 'POTENTIAL' | 'GROWTH' | 'PROFILE';

interface PowerproAbilitySheetProps {
  player: Player;
  team: Team | null;
  isUserTeam: boolean;
  onToggleRoster?: (playerId: string) => void;
  onChangeTrainingFocus?: (
    playerId: string,
    focus: TrainingFocus,
    target?: { position?: TrainingTargetPosition; pitch?: PitchCategory; abilityId?: string },
  ) => void;
  onConvertPosition?: (playerId: string, target: TrainingTargetPosition) => void;
}

/**
 * パワプロアプリ（スマホ縦最適）＋パワプロ据置（PC 2カラム）対応の選手能力シート
 */
export function PowerproAbilitySheet({
  player,
  team,
  isUserTeam,
  onToggleRoster,
  onChangeTrainingFocus,
  onConvertPosition,
}: PowerproAbilitySheetProps) {
  const isPitcher = player.primaryPosition === 'P' && Boolean(player.pitcher);
  const gamesPerSeason = useGameStore((s) => s.game?.config.gamesPerSeason ?? 143);
  const [tab, setTab] = useState<SheetTab>('MAIN');
  const [potFilter, setPotFilter] = useState<'ALL' | 'LOCKED' | 'UNLOCKED' | 'FAILED'>('ALL');
  const [selectedAbility, setSelectedAbility] = useState<SpecialAbilityDef | null>(null);

  const posStyle = getPositionPlateStyle(player.primaryPosition);
  const ovr = calcPlayerOverall(player);
  const starRating = Math.round(ovr * 5.2 + player.specialAbilities.length * 14);
  const sb = player.seasonStats.batting;
  const sp = player.seasonStats.pitching;
  const cb = player.careerStats.batting;
  const cp = player.careerStats.pitching;

  const handLabel = `${player.throwHand === 'R' ? '右投' : '左投'}${
    player.batHand === 'R' ? '右打' : player.batHand === 'L' ? '左打' : '両打'
  }`;

  const showPitcherView = isPitcher && tab === 'MAIN';
  const showBatterView = (!isPitcher && tab === 'MAIN') || (isPitcher && tab === 'SUB');

  const abilityDefs = player.specialAbilities
    .map((id) => SPECIAL_ABILITY_MAP[id])
    .filter((d): d is SpecialAbilityDef => Boolean(d));
  const totalSlots = Math.max(9, Math.ceil(abilityDefs.length / 3) * 3);

  const batterStats = [
    { label: 'ミート', short: 'ミート', value: player.batter.contact },
    { label: 'パワー', short: 'パワー', value: player.batter.power },
    { label: '走力', short: '走力', value: player.batter.speed },
    { label: '肩力', short: '肩力', value: player.batter.arm },
    { label: '守備力', short: '守備', value: player.batter.fielding },
    { label: '捕球', short: '捕球', value: player.batter.catching },
  ];

  return (
    <div className="overflow-hidden rounded-2xl border-2 border-sky-500/50 bg-slate-900 shadow-2xl">
      {/* 上部タブ */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/90 px-3 pt-2">
        <div className="flex flex-wrap gap-1">
          {(isPitcher
            ? [
                { id: 'MAIN' as const, label: '投手', activeCls: 'bg-rose-600 text-white' },
                { id: 'SUB' as const, label: '野手', activeCls: 'bg-sky-600 text-white' },
                {
                  id: 'POTENTIAL' as const,
                  label: `潜在(${player.potentials?.filter((x) => x.status === 'LOCKED').length ?? 0}/${player.potentials?.length ?? 0})`,
                  activeCls: 'bg-amber-500 text-slate-950',
                },
                { id: 'GROWTH' as const, label: '成長表', activeCls: 'bg-violet-600 text-white' },
                { id: 'PROFILE' as const, label: '成績', activeCls: 'bg-emerald-600 text-white' },
              ]
            : [
                { id: 'MAIN' as const, label: '野手', activeCls: 'bg-sky-600 text-white' },
                {
                  id: 'POTENTIAL' as const,
                  label: `潜在(${player.potentials?.filter((x) => x.status === 'LOCKED').length ?? 0}/${player.potentials?.length ?? 0})`,
                  activeCls: 'bg-amber-500 text-slate-950',
                },
                { id: 'GROWTH' as const, label: '成長表', activeCls: 'bg-violet-600 text-white' },
                { id: 'PROFILE' as const, label: '成績', activeCls: 'bg-emerald-600 text-white' },
              ]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-t-lg px-2.5 py-1.5 text-[11px] font-black transition sm:px-3 sm:text-xs ${
                tab === t.id
                  ? t.activeCls
                  : 'bg-slate-800/80 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="pr-8 pb-1 text-xs font-black tabular-nums text-amber-300">
          ★{starRating}
        </div>
      </div>

      {/* 選手ヘッダー帯（詳細画面なのでフルネーム＋最大3色ネームプレート表示） */}
      <div className="border-b border-slate-800 bg-slate-900/95 px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <PlayerNamePlate
              player={player}
              label={player.name}
              className="rounded-lg px-2.5 py-1 text-sm sm:text-base"
              leading={
                <span
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-black ${posStyle.badgeBg}`}
                >
                  {isOutfieldPosition(player.primaryPosition)
                    ? '外'
                    : POSITION_LABELS[player.primaryPosition]}
                </span>
              }
            />
            <span className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-xs font-black tabular-nums text-white">
              #{player.uniformNumber}
            </span>
            <ConditionFaceIcon condition={player.condition} size={22} />
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
              {handLabel}・{player.age}歳
            </span>
            {player.isForeign && <ForeignSlotBadge />}
            <AbilityTypeBadge player={player} />
            <GrowthPhaseBadge player={player} showType showArrows />
            {player.winterLeagueDone && (
              <span className="rounded border border-cyan-500/50 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-black text-cyan-200">
                WL済
              </span>
            )}
            {player.awakened && (
              <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
                <Sparkles className="h-3 w-3" /> 覚醒
              </span>
            )}
            {player.injuryDays > 0 && (
              <span className="rounded bg-red-500/25 px-1.5 py-0.5 text-[10px] font-black text-red-300">
                負傷 残{player.injuryDays}日
              </span>
            )}
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1 text-[11px] tabular-nums text-slate-200">
            {isPitcher ? (
              <>
                防 <strong className="text-emerald-300">{formatEra(sp.earnedRuns, sp.outsPitched)}</strong>{' '}
                <strong>{sp.wins}</strong>勝<strong>{sp.losses}</strong>敗 {sp.holds}H {sp.saves}S
              </>
            ) : (
              <>
                率 <strong className="text-emerald-300">{formatAvg(sb.hits, sb.ab)}</strong>{' '}
                <strong className="text-amber-300">{sb.hr}</strong>本 <strong>{sb.rbi}</strong>点{' '}
                {sb.sb}盗
              </>
            )}
          </div>
        </div>
      </div>

      {/* 本体エリア */}
      <div className="p-3">
        {/* ================= 投手能力ビュー ================= */}
        {showPitcherView && player.pitcher && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            {/* 左（スマホは上）：球速/コ/ス 3カード＋6方向変化球チャート */}
            <div className="space-y-2 md:col-span-5">
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded-xl border border-slate-800 bg-slate-950/85 py-2">
                  <div className="text-[10px] font-bold text-slate-400">球速</div>
                  <div className="mt-0.5 text-base font-black tabular-nums text-white">
                    {player.pitcher.velocity}
                    <span className="text-[10px] font-normal text-slate-400">km</span>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/85 py-2">
                  <div className="text-[10px] font-bold text-slate-400">コントロール</div>
                  <div className="mt-0.5">
                    <PowerproRankValue value={player.pitcher.control} compact />
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/85 py-2">
                  <div className="text-[10px] font-bold text-slate-400">スタミナ</div>
                  <div className="mt-0.5">
                    <PowerproRankValue value={player.pitcher.stamina} compact />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/85 p-1.5">
                <PitchArsenalChart
                  pitches={player.pitcher.pitches}
                  throwHand={player.throwHand}
                  compact
                />
              </div>
            </div>

            {/* 右（スマホは下）：パワプロアプリ式3列特能ボード */}
            <div className="flex flex-col justify-between gap-2 md:col-span-7">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-bold">特殊能力（タップで説明）</span>
                  <span className="tabular-nums">
                    適性:{' '}
                    <strong className={player.pitcher.starterFit >= 65 ? 'text-rose-400' : 'text-slate-600'}>
                      先
                    </strong>{' '}
                    <strong className={player.pitcher.relieverFit >= 65 ? 'text-sky-400' : 'text-slate-600'}>
                      中
                    </strong>{' '}
                    <strong className={player.pitcher.closerFit >= 65 ? 'text-amber-400' : 'text-slate-600'}>
                      抑
                    </strong>{' '}
                    ・ 疲{player.fatigue}%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {Array.from({ length: totalSlots }, (_, idx) => {
                    const def = abilityDefs[idx];
                    if (!def) {
                      return (
                        <div
                          key={`empty_p_${idx}`}
                          className="min-h-[30px] rounded-md border border-slate-800/80 bg-slate-950/40"
                        />
                      );
                    }
                    const isSel = selectedAbility?.id === def.id;
                    return (
                      <button
                        key={def.id}
                        type="button"
                        onClick={() => setSelectedAbility(def)}
                        className={`flex min-h-[30px] items-center justify-center rounded-md border px-1 py-0.5 text-center text-[11px] font-black transition ${getSpecialAbilityClass(
                          def.tier,
                        )} ${isSel ? 'ring-2 ring-white' : ''}`}
                      >
                        {def.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1.5 text-[11px] text-slate-300">
                {selectedAbility ? (
                  <>
                    <strong className="mr-1.5 text-white">{selectedAbility.name}:</strong>
                    {selectedAbility.description}
                  </>
                ) : (
                  <span className="text-slate-500">特殊能力タップで効果を表示</span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= 野手能力ビュー（パワプロアプリ画像3枚目準拠！） ================= */}
        {showBatterView && (
          <div className="space-y-3">
            {/* 7列横並び能力カード（弾道・ミート・パワー・走力・肩力・守備力・捕球） */}
            <div className="grid grid-cols-7 gap-1 text-center sm:gap-1.5">
              <div className="flex flex-col items-center justify-between rounded-xl border border-slate-700/80 bg-slate-950/90 px-0.5 py-2">
                <span className="text-[9px] font-bold text-slate-400 sm:text-[10px]">弾道</span>
                <div className="my-1">
                  <TrajectoryArrow level={player.batter.trajectory} />
                </div>
                <span className="text-[10px] font-black text-slate-300 tabular-nums">
                  Lv{player.batter.trajectory}
                </span>
              </div>
              {batterStats.map((st) => (
                <div
                  key={st.label}
                  className="flex flex-col items-center justify-between rounded-xl border border-slate-700/80 bg-slate-950/90 px-0.5 py-2"
                >
                  <span className="text-[9px] font-bold text-slate-400 sm:text-[10px]">
                    {st.short}
                  </span>
                  <div className="my-1 scale-110">
                    <PowerproRankLetter value={st.value} />
                  </div>
                  <span className="text-[11px] font-black text-white tabular-nums">
                    {Math.round(st.value)}
                  </span>
                </div>
              ))}
            </div>

            {/* 守備位置適性（パワプロ風 球場マップSVG＋適性チップ） */}
            <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/75 p-2.5">
              <FieldingPositionMap player={player} size="md" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-sky-300">守備適性マップ</span>
                  <span className="text-slate-400 tabular-nums">疲労 {player.fatigue}%</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {getConsolidatedPositionFits(player).map((item) => {
                    const st = getPositionPlateStyle(
                      item.key === 'OF' ? 'CF' : (item.key as Player['primaryPosition']),
                    );
                    return (
                      <span
                        key={item.key}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-black ${st.bg} ${st.border} ${st.text}`}
                      >
                        {item.label} {item.fit}
                      </span>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-500">
                  外野は「外」共通適性・金枠がメイン守備位置
                </p>
              </div>
            </div>

            {/* パワプロアプリ式 3列特殊能力ボード */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                {Array.from({ length: totalSlots }, (_, idx) => {
                  const def = abilityDefs[idx];
                  if (!def) {
                    return (
                      <div
                        key={`empty_b_${idx}`}
                        className="min-h-[30px] rounded-md border border-slate-800/80 bg-slate-950/40"
                      />
                    );
                  }
                  const isSel = selectedAbility?.id === def.id;
                  return (
                    <button
                      key={def.id}
                      type="button"
                      onClick={() => setSelectedAbility(def)}
                      className={`flex min-h-[30px] items-center justify-center rounded-md border px-1 py-0.5 text-center text-[11px] font-black transition ${getSpecialAbilityClass(
                        def.tier,
                      )} ${isSel ? 'ring-2 ring-white' : ''}`}
                    >
                      {def.name}
                    </button>
                  );
                })}
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1.5 text-[11px] text-slate-300">
                {selectedAbility ? (
                  <>
                    <strong className="mr-1.5 text-white">{selectedAbility.name}:</strong>
                    {selectedAbility.description}
                  </>
                ) : (
                  <span className="text-slate-500">特殊能力タップで効果を表示</span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= 潜在能力タブ（④ 独立タブ：最大18個をフィルタ＆一覧表示） ================= */}
        {tab === 'POTENTIAL' && (() => {
          const allPots = player.potentials ?? [];
          const lockedCnt = allPots.filter((x) => x.status === 'LOCKED').length;
          const unlockedCnt = allPots.filter((x) => x.status === 'UNLOCKED').length;
          const failedCnt = allPots.filter((x) => x.status === 'FAILED').length;
          const filteredPots = allPots.filter((x) =>
            potFilter === 'ALL' ? true : x.status === potFilter,
          );

          return (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-800 bg-slate-950/80 px-2.5 py-2 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <AbilityTypeBadge player={player} />
                  <span className="font-black text-amber-300 tabular-nums">
                    全{allPots.length}個（開花{unlockedCnt} / 残{lockedCnt}）
                  </span>
                </div>
                <div className="flex gap-1">
                  {(
                    [
                      ['ALL', `全(${allPots.length})`],
                      ['LOCKED', `未(${lockedCnt})`],
                      ['UNLOCKED', `済(${unlockedCnt})`],
                      ['FAILED', `失(${failedCnt})`],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setPotFilter(val)}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-black ${
                        potFilter === val
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredPots.length > 0 ? (
                <div className="grid max-h-[340px] grid-cols-1 gap-1.5 overflow-y-auto overscroll-contain pr-0.5 sm:grid-cols-2">
                  {filteredPots.map((pot) => {
                    const prog = getPotentialProgress(player, pot, gamesPerSeason);
                    const pct = Math.min(
                      100,
                      Math.round((prog.current / Math.max(1, prog.target)) * 100),
                    );
                    const statLabel = POTENTIAL_STAT_LABELS[pot.rewardStat];
                    const deadlineParts: string[] = [];
                    if (pot.maxAge) deadlineParts.push(`${pot.maxAge}歳迄`);
                    if (pot.maxProYears) deadlineParts.push(`${pot.maxProYears}年目迄`);

                    return (
                      <div
                        key={pot.id}
                        className={`rounded-lg border p-2 text-[11px] ${
                          pot.status === 'UNLOCKED'
                            ? 'border-emerald-400/60 bg-emerald-500/15'
                            : pot.status === 'FAILED'
                              ? 'border-slate-800 bg-slate-900/50 opacity-60'
                              : 'border-amber-500/40 bg-slate-950/85'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex min-w-0 items-center gap-1">
                            <span className="shrink-0 rounded bg-sky-500/20 px-1 py-0.5 text-[9px] font-black text-sky-200">
                              {statLabel}
                            </span>
                            <span className="truncate font-black text-white">{pot.label}</span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {pot.hasHiddenChain && (
                              <span
                                title="隠れ潜在（重ねアイテム）：開花時に追加上昇"
                                className="rounded border border-fuchsia-400/60 bg-fuchsia-500/20 px-1 py-0 text-[9px] font-black text-fuchsia-200"
                              >
                                ✨隠れ
                              </span>
                            )}
                            {pot.status === 'LOCKED' && (
                              <span className="rounded bg-slate-800 px-1 py-0 text-[9px] font-black text-amber-300">
                                +?
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-300">
                          <span>{pot.conditionLabel}</span>
                          {deadlineParts.length > 0 && (
                            <span className="text-slate-400">{deadlineParts.join('/')}</span>
                          )}
                        </div>

                        {pot.status === 'UNLOCKED' ? (
                          <div className="mt-1 font-black text-emerald-300">
                            ✓ {pot.unlockedSummary ?? `${statLabel}UP`}
                          </div>
                        ) : pot.status === 'FAILED' ? (
                          <div className="mt-1 font-bold text-rose-400">× 期限切れ</div>
                        ) : (
                          <div className="mt-1 flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                              <div
                                className="h-full rounded-full bg-amber-400"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="shrink-0 text-[9px] font-bold tabular-nums text-slate-400">
                              {prog.current}/{prog.target}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-slate-500">
                  該当する潜在能力はありません
                </div>
              )}
            </div>
          );
        })()}

        {/* ================= 成長表タブ（パワプロ式：開始時 ➔ 現在の比較） ================= */}
        {tab === 'GROWTH' && (() => {
          const init = player.initialAbilities ?? {
            recordedYear: 2026,
            batter: player.batter,
            pitcher: player.pitcher
              ? {
                  velocity: player.pitcher.velocity,
                  control: player.pitcher.control,
                  stamina: player.pitcher.stamina,
                  pitches: player.pitcher.pitches,
                }
              : undefined,
          };

          const renderDelta = (before: number, after: number) => {
            const diff = Math.round(after) - Math.round(before);
            if (diff > 0) {
              return (
                <span className="inline-flex items-center font-black text-sky-400">
                  ▲<span className="ml-0.5 text-[10px]">+{diff}</span>
                </span>
              );
            }
            if (diff < 0) {
              return (
                <span className="inline-flex items-center font-black text-rose-400">
                  ▼<span className="ml-0.5 text-[10px]">{diff}</span>
                </span>
              );
            }
            return <span className="text-[10px] text-slate-600">-</span>;
          };

          const growthInfo = getPlayerGrowthPhase(player);

          return (
            <div className="space-y-2.5">
              {/* 成長ステータス＆練習効率バナー */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <AbilityTypeBadge player={player} />
                    <GrowthPhaseBadge player={player} showType showArrows />
                    <span className="text-[11px] font-bold text-slate-300 tabular-nums">
                      全盛期: <strong className="text-amber-300">{growthInfo.peakRangeLabel}</strong>
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {init.recordedYear}年 ➔ 現在
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {player.abilityType ? ABILITY_TYPE_META[player.abilityType].summary : growthInfo.advice}
                </p>
              </div>

              {isPitcher && player.pitcher && init.pitcher ? (
                <div className="space-y-1.5 tabular-nums">
                  {/* 球速 */}
                  <div className="grid grid-cols-[1fr_24px_1.15fr] items-center gap-1.5">
                    <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-2.5 py-1.5 text-xs">
                      <span className="text-slate-400">球速</span>
                      <span className="font-black text-slate-200">{init.pitcher.velocity}km</span>
                    </div>
                    <ArrowRight className="mx-auto h-4 w-4 text-sky-400" />
                    <div className="flex items-center justify-between rounded-lg border border-sky-500/35 bg-slate-950/90 px-2.5 py-1.5 text-xs">
                      <span className="text-slate-400">球速</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-black text-white">{player.pitcher.velocity}km</span>
                        {renderDelta(init.pitcher.velocity, player.pitcher.velocity)}
                      </div>
                    </div>
                  </div>

                  {/* コントロール・スタミナ */}
                  {[
                    { label: 'コントロール', before: init.pitcher.control, after: player.pitcher.control },
                    { label: 'スタミナ', before: init.pitcher.stamina, after: player.pitcher.stamina },
                  ].map((row) => (
                    <div key={row.label} className="grid grid-cols-[1fr_24px_1.15fr] items-center gap-1.5">
                      <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-2.5 py-1.5 text-xs">
                        <span className="text-slate-400">{row.label}</span>
                        <PowerproRankValue value={row.before} compact />
                      </div>
                      <ArrowRight className="mx-auto h-4 w-4 text-sky-400" />
                      <div className="flex items-center justify-between rounded-lg border border-sky-500/35 bg-slate-950/90 px-2.5 py-1.5 text-xs">
                        <span className="text-slate-400">{row.label}</span>
                        <div className="flex items-center gap-1.5">
                          <PowerproRankValue value={row.after} compact />
                          {renderDelta(row.before, row.after)}
                        </div>
                      </div>
                    </div>
                  ))}

                  {/* 変化球総変化量 & 球種別比較 */}
                  {(() => {
                    const beforeSum = init.pitcher.pitches.reduce((s, x) => s + x.level, 0);
                    const afterSum = player.pitcher.pitches.reduce((s, x) => s + x.level, 0);
                    const allTypes = Array.from(
                      new Set([
                        ...init.pitcher.pitches.map((p) => p.type),
                        ...player.pitcher.pitches.map((p) => p.type),
                      ]),
                    );
                    return (
                      <>
                        <div className="grid grid-cols-[1fr_24px_1.15fr] items-center gap-1.5">
                          <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-2.5 py-1.5 text-xs">
                            <span className="text-slate-400">総変化量</span>
                            <span className="font-black text-slate-200">{beforeSum}</span>
                          </div>
                          <ArrowRight className="mx-auto h-4 w-4 text-sky-400" />
                          <div className="flex items-center justify-between rounded-lg border border-sky-500/35 bg-slate-950/90 px-2.5 py-1.5 text-xs">
                            <span className="text-slate-400">総変化量</span>
                            <div className="flex items-center gap-1.5">
                              <span className="font-black text-white">{afterSum}</span>
                              {renderDelta(beforeSum, afterSum)}
                            </div>
                          </div>
                        </div>

                        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                          <div className="mb-1.5 text-[10px] font-bold text-slate-400">球種別変化</div>
                          <div className="flex flex-wrap gap-1.5">
                            {allTypes.map((type) => {
                              const bLv = init.pitcher!.pitches.find((x) => x.type === type)?.level ?? 0;
                              const aLv = player.pitcher!.pitches.find((x) => x.type === type)?.level ?? 0;
                              return (
                                <span
                                  key={type}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-slate-200"
                                >
                                  <span>{PITCH_LABELS[type]}</span>
                                  <span className="text-slate-400">{bLv === 0 ? '未' : `Lv${bLv}`}</span>
                                  <span className="text-sky-400">→</span>
                                  <span className={aLv > bLv ? 'text-sky-300 font-black' : 'text-white'}>
                                    Lv{aLv}
                                  </span>
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : (
                <div className="space-y-1.5 tabular-nums">
                  {/* 弾道 */}
                  <div className="grid grid-cols-[1fr_24px_1.15fr] items-center gap-1.5">
                    <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-2.5 py-1 text-xs">
                      <span className="text-slate-400">弾道</span>
                      <TrajectoryArrow level={init.batter.trajectory} />
                    </div>
                    <ArrowRight className="mx-auto h-4 w-4 text-sky-400" />
                    <div className="flex items-center justify-between rounded-lg border border-sky-500/35 bg-slate-950/90 px-2.5 py-1 text-xs">
                      <span className="text-slate-400">弾道</span>
                      <div className="flex items-center gap-1.5">
                        <TrajectoryArrow level={player.batter.trajectory} />
                        {renderDelta(init.batter.trajectory, player.batter.trajectory)}
                      </div>
                    </div>
                  </div>

                  {/* ミ・パ・走・肩・守・捕 */}
                  {[
                    { label: 'ミート', before: init.batter.contact, after: player.batter.contact },
                    { label: 'パワー', before: init.batter.power, after: player.batter.power },
                    { label: '走力', before: init.batter.speed, after: player.batter.speed },
                    { label: '肩力', before: init.batter.arm, after: player.batter.arm },
                    { label: '守備力', before: init.batter.fielding, after: player.batter.fielding },
                    { label: '捕球', before: init.batter.catching, after: player.batter.catching },
                  ].map((row) => (
                    <div key={row.label} className="grid grid-cols-[1fr_24px_1.15fr] items-center gap-1.5">
                      <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-2.5 py-1.5 text-xs">
                        <span className="text-slate-400">{row.label}</span>
                        <PowerproRankValue value={row.before} compact />
                      </div>
                      <ArrowRight className="mx-auto h-4 w-4 text-sky-400" />
                      <div className="flex items-center justify-between rounded-lg border border-sky-500/35 bg-slate-950/90 px-2.5 py-1.5 text-xs">
                        <span className="text-slate-400">{row.label}</span>
                        <div className="flex items-center gap-1.5">
                          <PowerproRankValue value={row.after} compact />
                          {renderDelta(row.before, row.after)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* ================= 成績・育成タブ ================= */}
        {tab === 'PROFILE' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="text-[10px] text-slate-400">所属球団</div>
                <div className="mt-0.5">
                  {team ? (
                    <TeamChip shortName={team.shortName} color={team.primaryColor} name={team.name} />
                  ) : (
                    '自由契約'
                  )}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="text-[10px] text-slate-400">年俸</div>
                <div className="mt-0.5 font-black tabular-nums text-amber-300">
                  {formatMoney(player.salary)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="text-[10px] text-slate-400">プロ年数</div>
                <div className="mt-0.5 font-bold text-white">{player.proYears}年目</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="text-[10px] text-slate-400">成長タイプ / 時期</div>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <span className="font-bold text-emerald-300">
                    {GROWTH_TYPE_LABELS[player.growthType] ?? '普通'}
                  </span>
                  <GrowthPhaseBadge player={player} showType={false} compact />
                </div>
                <div className="mt-0.5 text-[10px] text-slate-400 tabular-nums">
                  全盛期目安 {getPlayerGrowthPhase(player).peakRangeLabel}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {[
                { title: '今季成績', b: sb, p: sp },
                { title: '通算成績', b: cb, p: cp },
              ].map(({ title, b, p }) => (
                <div
                  key={title}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs tabular-nums"
                >
                  <div className="font-black text-emerald-400">{title}</div>
                  {isPitcher ? (
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      <div>
                        <div className="text-[10px] text-slate-400">防御率</div>
                        <div className="font-black text-emerald-300">
                          {formatEra(p.earnedRuns, p.outsPitched)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">勝敗</div>
                        <div className="font-bold text-white">
                          {p.wins}勝{p.losses}敗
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
                        <div className="font-bold text-slate-200">{formatInnings(p.outsPitched)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">奪三振</div>
                        <div className="font-bold text-slate-200">{p.so}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">登板</div>
                        <div className="font-bold text-slate-200">{p.games}</div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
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
                        <div className="text-[10px] text-slate-400">安打</div>
                        <div className="font-bold text-slate-200">{b.hits}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">盗塁</div>
                        <div className="font-bold text-slate-200">{b.sb}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">四球/三振</div>
                        <div className="font-bold text-slate-200">
                          {b.bb}/{b.so}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* 獲得タイトル履歴（Phase 4） */}
            {player.awardsHistory && player.awardsHistory.length > 0 && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3">
                <div className="text-[11px] font-black text-amber-300">
                  獲得タイトル歴（計 {player.awardsHistory.length}回）
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {player.awardsHistory.map((aw, idx) => (
                    <span
                      key={`${aw.year}_${aw.title}_${idx}`}
                      className="rounded-md border border-amber-400/50 bg-slate-950/75 px-2 py-0.5 text-[10px] font-black text-amber-200 tabular-nums"
                    >
                      {aw.year}年 {aw.title}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 操作フッター（個人練習・対象指定・コンバート・1/2軍） */}
        {isUserTeam && (onChangeTrainingFocus || onToggleRoster) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2.5">
            {onChangeTrainingFocus && (
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="個人練習方針"
                  value={player.trainingFocus}
                  onChange={(e) =>
                    onChangeTrainingFocus(player.id, e.target.value as TrainingFocus)
                  }
                  className="h-9 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs font-bold text-emerald-300"
                >
                  {(isPitcher ? PITCHER_FOCUSES : BATTER_FOCUSES).map((f) => (
                    <option key={f} value={f}>
                      練習: {TRAINING_FOCUS_LABELS[f]}
                    </option>
                  ))}
                </select>

                {/* 野手：守備適性・コンバート対象選択 */}
                {!isPitcher && player.trainingFocus === 'SUB_POSITION' && (
                  <>
                    <select
                      aria-label="練習対象ポジション"
                      value={player.trainingTargetPosition ?? 'OF'}
                      onChange={(e) =>
                        onChangeTrainingFocus(player.id, 'SUB_POSITION', {
                          position: e.target.value as TrainingTargetPosition,
                        })
                      }
                      className="h-9 rounded-lg border border-amber-500/50 bg-slate-950 px-2 text-xs font-bold text-amber-200"
                    >
                      {ALL_TRAINING_POSITIONS.map((pos) => {
                        const fit =
                          pos.id === 'OF'
                            ? getEffectivePositionFit(player, 'CF')
                            : getEffectivePositionFit(player, pos.id);
                        return (
                          <option key={pos.id} value={pos.id}>
                            対象: {pos.label} ({fit > 0 ? fit : '未'})
                          </option>
                        );
                      })}
                    </select>
                    {onConvertPosition &&
                      (() => {
                        const targetPos = player.trainingTargetPosition ?? 'OF';
                        const fit =
                          targetPos === 'OF'
                            ? getEffectivePositionFit(player, 'CF')
                            : getEffectivePositionFit(player, targetPos);
                        const alreadyMain =
                          targetPos === 'OF'
                            ? isOutfieldPosition(player.primaryPosition)
                            : player.primaryPosition === targetPos;
                        return (
                          <button
                            type="button"
                            disabled={fit < 65 || alreadyMain}
                            onClick={() => onConvertPosition(player.id, targetPos)}
                            title={
                              alreadyMain
                                ? '既にメインポジションです'
                                : fit < 65
                                  ? '適性65以上でコンバート可能'
                                  : 'メインポジションへコンバート'
                            }
                            className="h-9 rounded-lg bg-amber-500 px-2.5 text-xs font-black text-slate-950 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500"
                          >
                            {alreadyMain ? 'メイン済' : 'コンバート'}
                          </button>
                        );
                      })()}
                  </>
                )}

                {/* 投手：指定変化球の習得・強化対象選択 */}
                {isPitcher && player.trainingFocus === 'PITCH_LEARN' && player.pitcher && (
                  <select
                    aria-label="習得・強化する変化球"
                    value={player.trainingTargetPitch ?? 'FORK'}
                    onChange={(e) =>
                      onChangeTrainingFocus(player.id, 'PITCH_LEARN', {
                        pitch: e.target.value as PitchCategory,
                      })
                    }
                    className="h-9 rounded-lg border border-sky-500/50 bg-slate-950 px-2 text-xs font-bold text-sky-200"
                  >
                    {ALL_PITCH_CATEGORIES.map((cat) => {
                      const owned = player.pitcher!.pitches.find((pt) => pt.type === cat);
                      return (
                        <option key={cat} value={cat}>
                          球種: {PITCH_LABELS[cat]} ({owned ? `Lv.${owned.level}` : '新規'})
                        </option>
                      );
                    })}
                  </select>
                )}

                {/* コーチ特能練習：自球団コーチ陣が教えられる青特を選択 */}
                {player.trainingFocus === 'COACH_ABILITY' && (() => {
                  const learnable = getCoachLearnableAbilitiesForPlayer(team ?? undefined, player);
                  if (learnable.length === 0) {
                    return (
                      <span className="text-[11px] font-bold text-slate-400">
                        （コーチ指導可能な未習得特能なし）
                      </span>
                    );
                  }
                  const selectedId =
                    learnable.find((x) => x.ability.id === player.trainingTargetAbilityId)?.ability.id ??
                    learnable[0].ability.id;
                  return (
                    <select
                      aria-label="習得を目指すコーチ特能"
                      value={selectedId}
                      onChange={(e) =>
                        onChangeTrainingFocus(player.id, 'COACH_ABILITY', {
                          abilityId: e.target.value,
                        })
                      }
                      className="h-9 rounded-lg border border-cyan-500/50 bg-slate-950 px-2 text-xs font-bold text-cyan-200"
                    >
                      {learnable.map((item) => (
                        <option key={item.ability.id} value={item.ability.id}>
                          特能: {item.ability.name}（{item.coachRoleLabel}）
                        </option>
                      ))}
                    </select>
                  );
                })()}
              </div>
            )}

            {onToggleRoster && (
              <button
                type="button"
                onClick={() => onToggleRoster(player.id)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 text-xs font-bold text-white transition hover:border-emerald-400"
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
