import { formatMoney } from '../../engine/rank';

export interface HistoryChartPoint {
  year: number;
  label: string;
  rank: number;
  wins: number;
  losses: number;
  isChampion: boolean;
  isJapanSeriesChampion: boolean;
  funds: number;
  netIncome: number;
  fanCount: number;
}

/** 1. 球団順位推移 SVG折れ線チャート（1位が上・Aクラス帯ハイライト・日本一星付き） */
export function RankTrendChart({ points }: { points: HistoryChartPoint[] }) {
  if (points.length === 0) return null;

  const w = 520;
  const h = 190;
  const padL = 34;
  const padR = 22;
  const padT = 22;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const xAt = (idx: number) =>
    points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
  const yAt = (rank: number) => padT + ((rank - 1) / 5) * plotH;

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(pt.rank).toFixed(1)}`)
    .join(' ');

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-black text-white">順位推移（1〜6位）</span>
        <span className="text-[10px] text-slate-400">緑帯＝Aクラス / ★＝日本一</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full select-none">
        {/* Aクラス（1〜3位）ハイライト帯 */}
        <rect
          x={padL}
          y={yAt(1) - 6}
          width={plotW}
          height={yAt(3) - yAt(1) + 12}
          fill="#10b981"
          fillOpacity="0.09"
          rx="4"
        />

        {/* 水平グリッド（1〜6位） */}
        {[1, 2, 3, 4, 5, 6].map((r) => (
          <g key={r}>
            <line
              x1={padL}
              y1={yAt(r)}
              x2={w - padR}
              y2={yAt(r)}
              stroke={r === 3 ? '#10b98166' : '#1e293b'}
              strokeDasharray={r === 3 ? '4 3' : undefined}
              strokeWidth="1"
            />
            <text
              x={padL - 8}
              y={yAt(r) + 3.5}
              textAnchor="end"
              className="fill-slate-400 text-[10px] font-bold"
            >
              {r}位
            </text>
          </g>
        ))}

        {/* 折れ線 */}
        {points.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* ノード＆年度ラベル */}
        {points.map((pt, i) => {
          const cx = xAt(i);
          const cy = yAt(pt.rank);
          const fill = pt.isJapanSeriesChampion
            ? '#facc15'
            : pt.rank === 1
              ? '#f59e0b'
              : pt.rank <= 3
                ? '#10b981'
                : '#f43f5e';
          return (
            <g key={`${pt.year}_${i}`}>
              <circle cx={cx} cy={cy} r="5.5" fill={fill} stroke="#0f172a" strokeWidth="2" />
              {pt.isJapanSeriesChampion && (
                <text x={cx} y={cy - 9} textAnchor="middle" className="fill-amber-300 text-[11px] font-black">
                  ★
                </text>
              )}
              <text
                x={cx}
                y={cy + (pt.rank >= 5 ? -9 : 15)}
                textAnchor="middle"
                className="fill-slate-200 text-[9px] font-black"
              >
                {pt.rank}位({pt.wins}勝)
              </text>
              <text
                x={cx}
                y={h - 8}
                textAnchor="middle"
                className="fill-slate-400 text-[9.5px] font-bold"
              >
                {pt.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** 2. 経営推移（期末保有資金：折れ線 ＋ 単年収支：棒グラフ） */
export function FinanceTrendChart({ points }: { points: HistoryChartPoint[] }) {
  if (points.length === 0) return null;

  const w = 520;
  const h = 200;
  const padL = 56;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const allVals = points.flatMap((p) => [p.funds, p.netIncome, 0]);
  const rawMax = Math.max(...allVals, 100000);
  const rawMin = Math.min(...allVals, -20000);
  const span = Math.max(10000, rawMax - rawMin);

  const xAt = (idx: number) =>
    points.length === 1 ? padL + plotW / 2 : padL + ((idx + 0.5) / points.length) * plotW;
  const yAt = (val: number) => padT + ((rawMax - val) / span) * plotH;
  const zeroY = yAt(0);
  const barW = Math.min(28, Math.max(10, (plotW / Math.max(1, points.length)) * 0.42));

  const fundPath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(pt.funds).toFixed(1)}`)
    .join(' ');

  const ticks = [rawMax, (rawMax + rawMin) / 2, rawMin];

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-black text-white">経営推移（資金 ＆ 単年収支）</span>
        <span className="text-[10px] text-slate-400">黄線＝保有資金 / 棒＝単年収支</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full select-none">
        {ticks.map((val, idx) => (
          <g key={idx}>
            <line x1={padL} y1={yAt(val)} x2={w - padR} y2={yAt(val)} stroke="#1e293b" strokeWidth="1" />
            <text
              x={padL - 6}
              y={yAt(val) + 3}
              textAnchor="end"
              className="fill-slate-400 text-[9px] font-bold"
            >
              {formatMoney(Math.round(val))}
            </text>
          </g>
        ))}

        {/* ゼロライン */}
        <line x1={padL} y1={zeroY} x2={w - padR} y2={zeroY} stroke="#475569" strokeDasharray="3 3" strokeWidth="1.2" />

        {/* 単年収支バー */}
        {points.map((pt, i) => {
          const cx = xAt(i);
          const yVal = yAt(pt.netIncome);
          const top = Math.min(zeroY, yVal);
          const barH = Math.max(2, Math.abs(zeroY - yVal));
          return (
            <rect
              key={`bar_${pt.year}_${i}`}
              x={cx - barW / 2}
              y={top}
              width={barW}
              height={barH}
              rx="3"
              fill={pt.netIncome >= 0 ? '#10b981' : '#f43f5e'}
              fillOpacity="0.55"
            />
          );
        })}

        {/* 保有資金折れ線 */}
        {points.length > 1 && (
          <path
            d={fundPath}
            fill="none"
            stroke="#fbbf24"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {points.map((pt, i) => {
          const cx = xAt(i);
          const cy = yAt(pt.funds);
          return (
            <g key={`pt_${pt.year}_${i}`}>
              <circle cx={cx} cy={cy} r="4.5" fill="#fbbf24" stroke="#0f172a" strokeWidth="1.8" />
              <text
                x={cx}
                y={Math.max(12, cy - 7)}
                textAnchor="middle"
                className="fill-amber-200 text-[8.5px] font-black"
              >
                {formatMoney(pt.funds)}
              </text>
              <text
                x={cx}
                y={h - 8}
                textAnchor="middle"
                className="fill-slate-400 text-[9.5px] font-bold"
              >
                {pt.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** 3. ファン数推移（万人）エリアチャート */
export function FanTrendChart({ points }: { points: HistoryChartPoint[] }) {
  if (points.length === 0) return null;

  const w = 520;
  const h = 150;
  const padL = 42;
  const padR = 20;
  const padT = 18;
  const padB = 30;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxFan = Math.max(...points.map((p) => p.fanCount), 60);
  const minFan = Math.max(0, Math.min(...points.map((p) => p.fanCount)) - 10);
  const span = Math.max(20, maxFan - minFan);

  const xAt = (idx: number) =>
    points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
  const yAt = (val: number) => padT + ((maxFan - val) / span) * plotH;

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(pt.fanCount).toFixed(1)}`)
    .join(' ');
  const areaPath =
    points.length > 1
      ? `${linePath} L ${xAt(points.length - 1).toFixed(1)} ${padT + plotH} L ${xAt(0).toFixed(1)} ${padT + plotH} Z`
      : '';

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5">
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="font-black text-white">球団ファン数推移（万人）</span>
        <span className="text-[10px] text-slate-400">50万人超でプエルトリコWL解放</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full select-none">
        {[maxFan, Math.round((maxFan + minFan) / 2), minFan].map((v, idx) => (
          <g key={idx}>
            <line x1={padL} y1={yAt(v)} x2={w - padR} y2={yAt(v)} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 6} y={yAt(v) + 3} textAnchor="end" className="fill-slate-400 text-[9px] font-bold">
              {v}万
            </text>
          </g>
        ))}

        {areaPath && <path d={areaPath} fill="#38bdf8" fillOpacity="0.14" />}
        {points.length > 1 && (
          <path d={linePath} fill="none" stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" />
        )}

        {points.map((pt, i) => {
          const cx = xAt(i);
          const cy = yAt(pt.fanCount);
          return (
            <g key={`fan_${pt.year}_${i}`}>
              <circle cx={cx} cy={cy} r="4" fill="#38bdf8" stroke="#0f172a" strokeWidth="1.5" />
              <text x={cx} y={cy - 7} textAnchor="middle" className="fill-sky-200 text-[9px] font-black">
                {pt.fanCount}万
              </text>
              <text x={cx} y={h - 6} textAnchor="middle" className="fill-slate-400 text-[9px] font-bold">
                {pt.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
