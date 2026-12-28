import type { ReactNode } from 'react';
import type { PitchCategory, PitchEntry, Player, Position } from '../../types/player';
import {
  getPlayerGrowthPhase,
  GROWTH_TYPE_LABELS,
  type GrowthPhase,
} from '../../engine/growth';
import { ABILITY_TYPE_META } from '../../engine/potential';
import {
  calcPlayerOverall,
  getEffectivePositionFit,
  getPitcherRoleColorGroups,
  getPlayerColorGroups,
  isOutfieldPosition,
  PITCH_LABELS,
  toRank,
  type AbilityRank,
  type PitcherRoleColorGroup,
  type PositionColorGroup,
} from '../../engine/rank';

/** ポジション区分（投・捕・内・外）ごとのパワプロ風カラープレート定義 */
export function getPositionPlateStyle(pos: Position | 'DH'): {
  bg: string;
  border: string;
  text: string;
  badgeBg: string;
  group: 'P' | 'C' | 'IF' | 'OF' | 'DH';
} {
  if (pos === 'P') {
    return {
      bg: 'bg-gradient-to-r from-rose-500/35 to-pink-500/25',
      border: 'border-rose-400/60',
      text: 'text-rose-100',
      badgeBg: 'bg-rose-500 text-white',
      group: 'P',
    };
  }
  if (pos === 'C') {
    return {
      bg: 'bg-gradient-to-r from-sky-500/35 to-cyan-500/25',
      border: 'border-sky-400/60',
      text: 'text-sky-100',
      badgeBg: 'bg-sky-500 text-slate-950',
      group: 'C',
    };
  }
  if (pos === '1B' || pos === '2B' || pos === '3B' || pos === 'SS') {
    return {
      bg: 'bg-gradient-to-r from-amber-500/35 to-yellow-500/25',
      border: 'border-amber-400/60',
      text: 'text-amber-100',
      badgeBg: 'bg-amber-400 text-slate-950',
      group: 'IF',
    };
  }
  if (pos === 'DH') {
    return {
      bg: 'bg-gradient-to-r from-violet-500/35 to-purple-500/25',
      border: 'border-violet-400/60',
      text: 'text-violet-100',
      badgeBg: 'bg-violet-400 text-slate-950',
      group: 'DH',
    };
  }
  return {
    bg: 'bg-gradient-to-r from-emerald-500/35 to-green-500/25',
    border: 'border-emerald-400/60',
    text: 'text-emerald-100',
    badgeBg: 'bg-emerald-500 text-slate-950',
    group: 'OF',
  };
}

/** 区分ごとのRGBAカラー定義（最大3色マルチポジション・ネームプレート用） */
const GROUP_RGBA: Record<PositionColorGroup, { strong: string; border: string }> = {
  P: { strong: 'rgba(239, 92, 62, 0.78)', border: 'rgba(251, 146, 108, 0.85)' }, // 朱赤（先発ベース）
  C: { strong: 'rgba(14, 165, 233, 0.72)', border: 'rgba(56, 189, 248, 0.8)' }, // 水色
  IF: { strong: 'rgba(234, 179, 8, 0.72)', border: 'rgba(250, 204, 21, 0.8)' }, // 黄
  OF: { strong: 'rgba(16, 185, 129, 0.72)', border: 'rgba(52, 211, 153, 0.8)' }, // 緑
};

/** 投手の登板適性（先発・中継ぎ・抑え）カラー定義（パワプロ準拠・添付画像準拠） */
const PITCHER_ROLE_RGBA: Record<PitcherRoleColorGroup, { strong: string; border: string }> = {
  STARTER: { strong: 'rgba(239, 92, 62, 0.80)', border: 'rgba(251, 146, 108, 0.88)' }, // 先発：オレンジ寄り赤
  RELIEVER: { strong: 'rgba(236, 72, 153, 0.76)', border: 'rgba(244, 114, 182, 0.88)' }, // 中継ぎ：ピンク
  CLOSER: { strong: 'rgba(168, 85, 247, 0.78)', border: 'rgba(192, 132, 252, 0.88)' }, // 抑え：赤紫
};

/**
 * パワプロ風 最大3色マルチポジション／登板適性・ネームプレート
 * - 野手：捕(水色) / 内(黄) / 外(緑) の最大3色
 * - 投手：先発(朱赤) / 中継ぎ(ピンク) / 抑え(赤紫) の最大3色
 */
export function PlayerNamePlate({
  player,
  label,
  className = '',
  leading,
  trailing,
}: {
  player: Player;
  label: string;
  className?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const palette =
    player.primaryPosition === 'P' && player.pitcher
      ? getPitcherRoleColorGroups(player).map((g) => PITCHER_ROLE_RGBA[g])
      : getPlayerColorGroups(player).map((g) => GROUP_RGBA[g]);

  const c1 = palette[0].strong;
  const borderColor = palette[0].border;

  let backgroundImage: string;
  if (palette.length === 1) {
    backgroundImage = `linear-gradient(180deg, ${c1} 0%, ${c1.replace(/0\.\d+\)$/, '0.46)')} 100%)`;
  } else if (palette.length === 2) {
    const c2 = palette[1].strong;
    backgroundImage = `linear-gradient(102deg, ${c1} 0% 48%, ${c2} 52% 100%)`;
  } else {
    const c2 = palette[1].strong;
    const c3 = palette[2].strong;
    backgroundImage = `linear-gradient(102deg, ${c1} 0% 32%, ${c2} 34% 66%, ${c3} 68% 100%)`;
  }

  return (
    <span
      style={{ backgroundImage, borderColor }}
      className={`inline-flex min-w-0 items-center justify-between gap-1 rounded border px-1.5 py-0.5 text-white shadow-inner ${className}`}
    >
      <span className="flex min-w-0 items-center gap-1">
        {leading}
        <span className="truncate font-black drop-shadow-[0_1px_1.5px_rgba(0,0,0,0.85)]">
          {label}
        </span>
      </span>
      {trailing}
    </span>
  );
}

/** 成長フェーズごとの配色スタイル */
const GROWTH_PHASE_STYLES: Record<GrowthPhase, string> = {
  PRE_GROWTH: 'border-sky-400/60 bg-sky-500/20 text-sky-200',
  GROWTH: 'border-emerald-400/70 bg-emerald-500/25 text-emerald-200',
  PEAK: 'border-amber-400/70 bg-amber-500/25 text-amber-200',
  DECLINE_EARLY: 'border-orange-400/65 bg-orange-500/20 text-orange-200',
  DECLINE_LATE: 'border-rose-500/70 bg-rose-500/25 text-rose-200',
};

/** パワプロペナント風：成長フェーズ（成長期前・成長期・全盛期・衰退期）＆成長タイプ＆練習効率矢印 */
export function GrowthPhaseBadge({
  player,
  showType = true,
  showArrows = false,
  compact = false,
}: {
  player: Pick<Player, 'age' | 'growthType'>;
  showType?: boolean;
  showArrows?: boolean;
  compact?: boolean;
}) {
  const info = getPlayerGrowthPhase(player);
  const typeLabel = GROWTH_TYPE_LABELS[player.growthType] ?? '普通';
  const styleCls = GROWTH_PHASE_STYLES[info.phase];
  const arrowStr = '▲'.repeat(info.efficiencyLevel);

  return (
    <span
      title={`${info.label}（${typeLabel}・全盛期目安:${info.peakRangeLabel}） ${info.advice}`}
      className={`inline-flex items-center gap-1 rounded border font-black tabular-nums ${styleCls} ${
        compact ? 'px-1 py-0 text-[9px] leading-tight' : 'px-1.5 py-0.5 text-[10px]'
      }`}
    >
      <span>{info.label}</span>
      {showType && <span className="opacity-85">({typeLabel})</span>}
      {showArrows && (
        <span
          className={
            info.efficiencyLevel >= 4
              ? 'text-emerald-300'
              : info.efficiencyLevel >= 2
                ? 'text-sky-300'
                : 'text-slate-400'
          }
        >
          {arrowStr}
        </span>
      )}
    </span>
  );
}

/** パワプロペナント準拠：能力タイプバッジ（投手4種・野手6種） */
export function AbilityTypeBadge({
  player,
  compact = false,
}: {
  player: Pick<Player, 'abilityType'>;
  compact?: boolean;
}) {
  if (!player.abilityType) return null;
  const meta = ABILITY_TYPE_META[player.abilityType];
  if (!meta) return null;
  return (
    <span
      title={`${meta.label}：${meta.summary}`}
      className={`inline-flex items-center rounded border font-black ${meta.badgeClass} ${
        compact ? 'px-1 py-0 text-[9px] leading-tight' : 'px-1.5 py-0.5 text-[10px]'
      }`}
    >
      {compact ? meta.shortLabel : meta.label}
    </span>
  );
}

/** 外国人枠対象選手の識別バッジ */
export function ForeignSlotBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      title="外国人枠対象選手（1軍登録は計4名・投野各最大3名まで）"
      className={`inline-flex items-center justify-center rounded border border-amber-400/70 bg-amber-500/25 font-black text-amber-200 ${
        compact ? 'px-1 py-0 text-[8px] leading-tight' : 'px-1 py-0.5 text-[9px] leading-none'
      }`}
    >
      助
    </span>
  );
}

/** 能力一覧・練習・補強マーケット共通：見やすい3段構成の投手能力表示（4列基本＋5方向変化量＋持ち球チップ） */
export function PitcherAbilitySummaryCard({
  player,
  tileBg = 'bg-slate-950/80',
}: {
  player: Player;
  tileBg?: string;
}) {
  if (!player.pitcher) return null;
  const dirs = getDirectionalPitchLevels(player.pitcher.pitches, player.throwHand);
  const fmtDir = (arr: number[]) => (arr.length > 0 ? arr.join(' ') : '-');
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-4 gap-1 text-center">
        <div className={`rounded ${tileBg} px-1 py-0.5`}>
          <div className="text-[9px] text-slate-400">球速</div>
          <div className="text-xs font-black tabular-nums text-white sm:text-sm">
            {player.pitcher.velocity}
          </div>
        </div>
        <div className={`rounded ${tileBg} px-1 py-0.5`}>
          <div className="text-[9px] text-slate-400">コン</div>
          <PowerproRankValue value={player.pitcher.control} compact />
        </div>
        <div className={`rounded ${tileBg} px-1 py-0.5`}>
          <div className="text-[9px] text-slate-400">スタ</div>
          <PowerproRankValue value={player.pitcher.stamina} compact />
        </div>
        <div className={`rounded ${tileBg} px-1 py-0.5`}>
          <div className="text-[9px] text-slate-400">総合</div>
          <PowerproRankValue value={calcPlayerOverall(player)} compact />
        </div>
      </div>

      <div className="grid grid-cols-5 gap-1 text-center">
        {[
          ['←', dirs.left],
          ['↙', dirs.downLeft],
          ['↓', dirs.down],
          ['↘', dirs.downRight],
          ['→', dirs.right],
        ].map(([arrow, arr]) => (
          <div key={arrow as string} className={`rounded ${tileBg} px-1 py-0.5`}>
            <div className="text-[9px] text-sky-400">{arrow as string}</div>
            <div className="text-[11px] font-black tabular-nums text-sky-200">
              {fmtDir(arr as number[])}
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-1 pt-0.5">
        {player.pitcher.pitches.map((pt, idx) => (
          <span
            key={`${pt.type}_${idx}`}
            className="rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-200 tabular-nums"
          >
            {PITCH_LABELS[pt.type]} Lv.{pt.level}
          </span>
        ))}
      </div>
    </div>
  );
}

/** パワプロ風 S〜G ランク文字の色クラス */
export function getPowerproRankTextClass(rank: AbilityRank): string {
  switch (rank) {
    case 'S':
      return 'text-pink-400 drop-shadow-[0_0_6px_rgba(244,114,182,0.5)]';
    case 'A':
      return 'text-rose-400';
    case 'B':
      return 'text-red-400';
    case 'C':
      return 'text-orange-400';
    case 'D':
      return 'text-amber-300';
    case 'E':
      return 'text-emerald-400';
    case 'F':
      return 'text-sky-400';
    case 'G':
      return 'text-slate-400';
  }
}

/** パワプロ風「ランク大文字＋数値」表示 */
export function PowerproRankValue({
  value,
  compact = false,
}: {
  value: number;
  compact?: boolean;
}) {
  const rank = toRank(value);
  const color = getPowerproRankTextClass(rank);
  return (
    <span className="inline-flex items-baseline gap-1 tabular-nums">
      <span
        className={`font-black leading-none ${color} ${compact ? 'text-sm' : 'text-xl'}`}
      >
        {rank}
      </span>
      <span
        className={`font-extrabold text-slate-100 ${compact ? 'text-[11px]' : 'text-sm'}`}
      >
        {Math.round(value)}
      </span>
    </span>
  );
}

/** 一覧テーブル用：パワプロ風 ランク1文字表示（横幅を最小化） */
export function PowerproRankLetter({ value }: { value: number }) {
  const rank = toRank(value);
  const color = getPowerproRankTextClass(rank);
  return <span className={`text-sm font-black leading-none ${color}`}>{rank}</span>;
}

/** 方向別変化球レベル（←, ↙, ↓, ↘, → の5方向）を返す（一覧＆上部能力バー用） */
export function getDirectionalPitchLevels(
  pitches: PitchEntry[],
  throwHand: 'R' | 'L',
): { left: number[]; downLeft: number[]; down: number[]; downRight: number[]; right: number[] } {
  const res = {
    left: [] as number[],
    downLeft: [] as number[],
    down: [] as number[],
    downRight: [] as number[],
    right: [] as number[],
  };
  for (const entry of pitches) {
    const dir = getPitchDirection(entry.type, throwHand);
    if (dir === 'LEFT') res.left.push(entry.level);
    else if (dir === 'DOWN_LEFT') res.downLeft.push(entry.level);
    else if (dir === 'DOWN') res.down.push(entry.level);
    else if (dir === 'DOWN_RIGHT') res.downRight.push(entry.level);
    else res.right.push(entry.level);
  }
  return res;
}

/** パワプロ風の調子顔アイコン（絶好調ピンク〜絶不調紫） */
export function ConditionFaceIcon({
  condition,
  size = 20,
}: {
  condition: -2 | -1 | 0 | 1 | 2;
  size?: number;
}) {
  const styles = {
    2: { fill: '#f43f5e', stroke: '#fda4af', label: '絶好調' },
    1: { fill: '#f97316', stroke: '#fdba74', label: '好調' },
    0: { fill: '#facc15', stroke: '#fef08a', label: '普通' },
    [-1]: { fill: '#38bdf8', stroke: '#bae6fd', label: '不調' },
    [-2]: { fill: '#8b5cf6', stroke: '#c4b5fd', label: '絶不調' },
  }[condition];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="shrink-0"
      role="img"
      aria-label={styles.label}
    >
      <title>{styles.label}</title>
      <circle cx="12" cy="12" r="10.5" fill={styles.fill} stroke={styles.stroke} strokeWidth="1.5" />
      {/* 目 */}
      {condition === 2 ? (
        <>
          <path d="M7.5 10 Q9 8 10.5 10" fill="none" stroke="#1e293b" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M13.5 10 Q15 8 16.5 10" fill="none" stroke="#1e293b" strokeWidth="1.8" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="8.8" cy="10" r="1.35" fill="#1e293b" />
          <circle cx="15.2" cy="10" r="1.35" fill="#1e293b" />
        </>
      )}
      {/* 口 */}
      {condition >= 1 && (
        <path
          d={condition === 2 ? 'M7.5 13.8 Q12 18.2 16.5 13.8' : 'M8.5 14.2 Q12 17 15.5 14.2'}
          fill="none"
          stroke="#1e293b"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
      {condition === 0 && (
        <line x1="8.8" y1="15" x2="15.2" y2="15" stroke="#1e293b" strokeWidth="1.8" strokeLinecap="round" />
      )}
      {condition <= -1 && (
        <path
          d={condition === -2 ? 'M7.8 16.8 Q12 13 16.2 16.8' : 'M8.5 16.2 Q12 13.8 15.5 16.2'}
          fill="none"
          stroke="#1e293b"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

/** パワプロ風の弾道矢印アイコン（1〜4） */
export function TrajectoryArrow({ level }: { level: 1 | 2 | 3 | 4 }) {
  const cfg = {
    1: { angle: 0, color: '#38bdf8' },
    2: { angle: -22, color: '#facc15' },
    3: { angle: -44, color: '#f97316' },
    4: { angle: -66, color: '#ec4899' },
  }[level];

  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width="22" height="22" viewBox="0 0 24 24" className="shrink-0">
        <g transform={`rotate(${cfg.angle} 12 12)`}>
          <path
            d="M4 12 H15 M11 7 L18 12 L11 17"
            fill="none"
            stroke={cfg.color}
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
      <span className="text-base font-black tabular-nums text-white">{level}</span>
    </span>
  );
}

/** 球種ごとの方向マッピング（右投げ基準：左投げ時は左右反転） */
type PitchDir = 'LEFT' | 'DOWN_LEFT' | 'DOWN' | 'DOWN_RIGHT' | 'RIGHT';

function getPitchDirection(type: PitchCategory, throwHand: 'R' | 'L'): PitchDir {
  const baseRight: Record<PitchCategory, PitchDir> = {
    SLIDER: 'RIGHT',
    CUTTER: 'RIGHT',
    CURVE: 'DOWN_RIGHT',
    FORK: 'DOWN',
    CHANGEUP: 'DOWN',
    SINKER: 'DOWN_LEFT',
    SCHUT: 'LEFT',
  };
  const dir = baseRight[type];
  if (throwHand === 'R') return dir;
  // 左投げは左右反転
  if (dir === 'RIGHT') return 'LEFT';
  if (dir === 'LEFT') return 'RIGHT';
  if (dir === 'DOWN_RIGHT') return 'DOWN_LEFT';
  if (dir === 'DOWN_LEFT') return 'DOWN_RIGHT';
  return 'DOWN';
}

/** ランク文字に対応する塗り色（SVG バッジ用） */
function getRankHexColor(rank: AbilityRank): string {
  switch (rank) {
    case 'S':
      return '#ec4899';
    case 'A':
      return '#f43f5e';
    case 'B':
      return '#ef4444';
    case 'C':
      return '#f97316';
    case 'D':
      return '#eab308';
    case 'E':
      return '#22c55e';
    case 'F':
      return '#38bdf8';
    case 'G':
      return '#64748b';
  }
}

/**
 * パワプロ風の野手守備適性マップ（球場SVG上に守れるポジションのランクS〜Gを配置）
 */
export function FieldingPositionMap({
  player,
  size = 'md',
}: {
  player: Player;
  size?: 'sm' | 'md';
}) {
  const posCoords: Record<Position, { x: number; y: number }> = {
    CF: { x: 90, y: 27 },
    LF: { x: 34, y: 50 },
    RF: { x: 146, y: 50 },
    SS: { x: 64, y: 69 },
    '2B': { x: 116, y: 69 },
    '3B': { x: 46, y: 98 },
    '1B': { x: 134, y: 98 },
    P: { x: 90, y: 95 },
    C: { x: 90, y: 132 },
  };

  // 外野（LF/CF/RF）は統一された「外」適性として3ポジションすべてに同じランクを表示
  const allPositions: Position[] = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
  const entries: Array<[Position, number]> = [];
  for (const pos of allPositions) {
    const fit = getEffectivePositionFit(player, pos);
    if (fit > 0) {
      entries.push([pos, fit]);
    }
  }

  const widthCls = size === 'sm' ? 'w-[76px]' : 'w-[132px]';

  return (
    <svg
      viewBox="0 0 180 156"
      className={`${widthCls} h-auto shrink-0 select-none`}
      role="img"
      aria-label="守備適性マップ"
    >
      {/* 外野扇形（パワプロ風の明るい青ベース） */}
      <path
        d="M90,148 L12,70 A110,110 0 0,1 168,70 Z"
        fill="#bae6fd"
        fillOpacity="0.92"
        stroke="#3b82f6"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      {/* 内野ダイヤモンド */}
      <polygon
        points="90,54 140,104 90,148 40,104"
        fill="#7dd3fc"
        stroke="#2563eb"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      {/* ベースライン＆ホーム枠 */}
      <polygon points="90,64 102,76 90,88 78,76" fill="none" stroke="#2563eb" strokeWidth="2.5" />
      <rect x="76" y="128" width="28" height="16" rx="2" fill="none" stroke="#2563eb" strokeWidth="2.5" />

      {/* 各ポジションの適性ランクバッジ */}
      {entries.map(([pos, fit]) => {
        const coord = posCoords[pos];
        if (!coord) return null;
        const isPrimary =
          pos === player.primaryPosition ||
          (isOutfieldPosition(pos) && isOutfieldPosition(player.primaryPosition));
        const effectiveDefense = isPrimary
          ? player.batter.fielding
          : Math.round(player.batter.fielding * (0.45 + (fit / 100) * 0.55));
        const rank = toRank(effectiveDefense);
        const fillHex = getRankHexColor(rank);

        return (
          <g key={pos} transform={`translate(${coord.x}, ${coord.y})`}>
            <rect
              x="-14"
              y="-14"
              width="28"
              height="28"
              rx="6"
              fill="#f8fafc"
              stroke={isPrimary ? '#f59e0b' : '#cbd5e1'}
              strokeWidth={isPrimary ? '2.8' : '1.5'}
            />
            <text
              x="0"
              y="7.5"
              textAnchor="middle"
              fill={fillHex}
              fontSize="21"
              fontWeight="900"
              fontFamily="system-ui, sans-serif"
            >
              {rank}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** パワプロ風の6方向変化球チャート SVG（同一方向2球種時は2列平行バー＋2球種ラベル両方表示） */
export function PitchArsenalChart({
  pitches,
  throwHand,
  compact = false,
}: {
  pitches: PitchEntry[];
  throwHand: 'R' | 'L';
  compact?: boolean;
}) {
  const dirMap = new Map<PitchDir, Array<{ label: string; level: number }>>();
  for (const entry of pitches) {
    const dir = getPitchDirection(entry.type, throwHand);
    const list = dirMap.get(dir) ?? [];
    list.push({ label: PITCH_LABELS[entry.type], level: entry.level });
    dirMap.set(dir, list);
  }
  // 同一方向は変化量降順（最大2球種を2列表示）
  for (const [k, list] of dirMap.entries()) {
    list.sort((a, b) => b.level - a.level);
    dirMap.set(k, list.slice(0, 2));
  }

  const cx = 130;
  const cy = 52;

  const dirs: Array<{
    key: PitchDir;
    angleDeg: number;
    labelX: number;
    labelY: number;
    secondLabelX: number;
    secondLabelY: number;
    anchor: 'start' | 'middle' | 'end';
  }> = [
    // 左右方向は1球種目をバー真上、2球種目（同一方向2球種時）をバー真下へ配置
    {
      key: 'LEFT',
      angleDeg: 180,
      labelX: 12,
      labelY: 35,
      secondLabelX: 12,
      secondLabelY: 75,
      anchor: 'start',
    },
    {
      key: 'DOWN_LEFT',
      angleDeg: 135,
      labelX: 12,
      labelY: 118,
      secondLabelX: 12,
      secondLabelY: 130,
      anchor: 'start',
    },
    {
      key: 'DOWN',
      angleDeg: 90,
      labelX: cx,
      labelY: 137,
      secondLabelX: cx,
      secondLabelY: 148,
      anchor: 'middle',
    },
    {
      key: 'DOWN_RIGHT',
      angleDeg: 45,
      labelX: 248,
      labelY: 118,
      secondLabelX: 248,
      secondLabelY: 130,
      anchor: 'end',
    },
    {
      key: 'RIGHT',
      angleDeg: 0,
      labelX: 248,
      labelY: 35,
      secondLabelX: 248,
      secondLabelY: 75,
      anchor: 'end',
    },
  ];

  const renderBarRow = (
    dirKey: string,
    angleDeg: number,
    rad: number,
    lv: number,
    perpOffset: number,
    segW: number,
    segH: number,
  ) => {
    const nx = -Math.sin(rad) * perpOffset;
    const ny = Math.cos(rad) * perpOffset;
    return Array.from({ length: 7 }, (_, i) => {
      const seg = i + 1;
      const dist = 20 + i * 7.8;
      const sx = cx + Math.cos(rad) * dist + nx;
      const sy = cy + Math.sin(rad) * dist + ny;
      const active = seg <= lv;
      const segColor = !active
        ? '#1e293b'
        : seg >= 6
          ? '#f43f5e'
          : seg >= 4
            ? '#f59e0b'
            : '#38bdf8';
      return (
        <rect
          key={`${dirKey}_${perpOffset}_${seg}`}
          x={sx - segW / 2}
          y={sy - segH / 2}
          width={segW}
          height={segH}
          rx="1.3"
          transform={`rotate(${angleDeg} ${sx} ${sy})`}
          fill={segColor}
          stroke={active ? '#f8fafc' : '#334155'}
          strokeWidth={active ? '0.55' : '0.7'}
        />
      );
    });
  };

  return (
    <div className="w-full">
      <svg
        viewBox="0 0 260 154"
        className={`mx-auto w-full select-none ${compact ? 'max-w-[195px]' : 'max-w-[250px]'}`}
      >
        {/* ストレート（変化球の1メモリと同じ小さい正方形1つのみ） */}
        <text
          x={cx}
          y="16"
          textAnchor="middle"
          className="fill-slate-300 text-[10px] font-bold"
        >
          ストレート
        </text>
        <rect
          x={cx - 3.3}
          y={cy - 20 - 3.3}
          width="6.6"
          height="6.6"
          rx="1.5"
          fill="#38bdf8"
          stroke="#f8fafc"
          strokeWidth="0.6"
        />

        {/* 5方向ゲージ（同一方向2球種時はパワプロ式に2列平行バー表示） */}
        {dirs.map((d) => {
          const entries = dirMap.get(d.key) ?? [];
          const rad = (d.angleDeg * Math.PI) / 180;
          const isDual = entries.length >= 2;

          return (
            <g key={d.key}>
              {isDual ? (
                <>
                  {/* 2列平行バー：1球種目(-3.3px) / 2球種目(+3.3px) */}
                  {renderBarRow(d.key, d.angleDeg, rad, entries[0].level, -3.3, 6.2, 5.2)}
                  {renderBarRow(d.key, d.angleDeg, rad, entries[1].level, 3.3, 6.2, 5.2)}
                </>
              ) : (
                renderBarRow(d.key, d.angleDeg, rad, entries[0]?.level ?? 0, 0, 6.6, 6.6)
              )}

              {entries[0] && (
                <text
                  x={d.labelX}
                  y={d.labelY}
                  textAnchor={d.anchor}
                  className="fill-sky-200 text-[9.5px] font-bold"
                >
                  {entries[0].label} {entries[0].level}
                </text>
              )}
              {entries[1] && (
                <text
                  x={d.secondLabelX}
                  y={d.secondLabelY}
                  textAnchor={d.anchor}
                  className="fill-amber-200 text-[9.5px] font-bold"
                >
                  {entries[1].label} {entries[1].level}
                </text>
              )}
            </g>
          );
        })}

        {/* 中央の野球ボール */}
        <circle cx={cx} cy={cy} r="12" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.5" />
        <path
          d={`M${cx - 5},${cy - 8} Q${cx - 2},${cy} ${cx - 5},${cy + 8}`}
          fill="none"
          stroke="#ef4444"
          strokeWidth="1.4"
          strokeDasharray="2 2"
        />
        <path
          d={`M${cx + 5},${cy - 8} Q${cx + 2},${cy} ${cx + 5},${cy + 8}`}
          fill="none"
          stroke="#ef4444"
          strokeWidth="1.4"
          strokeDasharray="2 2"
        />
      </svg>
    </div>
  );
}
