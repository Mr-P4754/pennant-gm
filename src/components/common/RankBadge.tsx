import { getRankBadgeClass, toRank } from '../../engine/rank';

interface RankBadgeProps {
  value: number;
  showNumber?: boolean;
  size?: 'sm' | 'md';
}

/** パワプロ風の能力ランク(S〜G)カラーバッジ */
export function RankBadge({ value, showNumber = true, size = 'sm' }: RankBadgeProps) {
  const rank = toRank(value);
  const cls = getRankBadgeClass(rank);
  const sizeCls = size === 'md' ? 'text-xs px-2 py-0.5 gap-1.5' : 'text-[11px] px-1.5 py-0.5 gap-1';

  return (
    <span
      className={`inline-flex items-center justify-center rounded border font-bold tabular-nums ${cls} ${sizeCls}`}
    >
      <span>{rank}</span>
      {showNumber && <span className="opacity-80 font-medium">{Math.round(value)}</span>}
    </span>
  );
}

/** 調子(-2〜+2)の視覚バッジ */
export function ConditionBadge({ condition }: { condition: -2 | -1 | 0 | 1 | 2 }) {
  const config = {
    2: { label: '絶好調', cls: 'text-pink-300 bg-pink-500/20 border-pink-400/40', icon: '▲▲' },
    1: { label: '好調', cls: 'text-amber-300 bg-amber-500/20 border-amber-400/40', icon: '▲' },
    0: { label: '普通', cls: 'text-emerald-300 bg-emerald-500/15 border-emerald-400/30', icon: '●' },
    [-1]: { label: '不調', cls: 'text-sky-300 bg-sky-500/20 border-sky-400/40', icon: '▼' },
    [-2]: { label: '絶不調', cls: 'text-indigo-300 bg-indigo-500/20 border-indigo-400/40', icon: '▼▼' },
  }[condition];

  return (
    <span
      title={config.label}
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${config.cls}`}
    >
      <span>{config.icon}</span>
      <span className="hidden sm:inline">{config.label}</span>
    </span>
  );
}

/** 球団カラー付き略称バッジ */
export function TeamChip({
  shortName,
  color,
  name,
}: {
  shortName: string;
  color: string;
  name?: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-black text-white shadow-sm ring-1 ring-white/15"
        style={{ backgroundColor: color }}
      >
        {shortName}
      </span>
      {name && <span className="truncate font-semibold">{name}</span>}
    </span>
  );
}
