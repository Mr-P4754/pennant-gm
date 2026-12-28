import { useMemo, useState, type ReactNode } from 'react';
import { ArrowUpDown, Eye, Sparkles } from 'lucide-react';
import { getSpecialAbilityClass, SPECIAL_ABILITY_MAP, type SpecialAbilityDef } from '../../data/abilities';
import {
  calcPlayerOverall,
  getShortPlayerName,
  isOutfieldPosition,
  POSITION_LABELS,
} from '../../engine/rank';
import type { Player, Position } from '../../types/player';
import {
  AbilityTypeBadge,
  ForeignSlotBadge,
  getDirectionalPitchLevels,
  GrowthPhaseBadge,
  PitcherAbilitySummaryCard,
  PlayerNamePlate,
  PowerproRankLetter,
  PowerproRankValue,
  TrajectoryArrow,
} from '../player/PowerproVisuals';

export interface MarketRowItem {
  id: string;
  player: Player;
  leftBadge: ReactNode;
  rightLabel: ReactNode;
  isCompleted?: boolean;
  primarySortScore?: number;
  costValue?: number;
  subtitle?: ReactNode;
  showGrowthType?: boolean;
  showAbilityType?: boolean;
}

type CategoryTab = 'P' | 'BATTER_ALL' | 'C' | 'IF' | 'OF';
type SortKey =
  | 'DEFAULT'
  | 'OVR'
  | 'VELOCITY'
  | 'CONTROL'
  | 'STAMINA'
  | 'CONTACT'
  | 'POWER'
  | 'SPEED'
  | 'FIELDING'
  | 'AGE'
  | 'COST';

function matchesCategory(pos: Position, cat: CategoryTab): boolean {
  if (cat === 'P') return pos === 'P';
  if (cat === 'BATTER_ALL') return pos !== 'P';
  if (cat === 'C') return pos === 'C';
  if (cat === 'IF') return pos === '1B' || pos === '2B' || pos === '3B' || pos === 'SS';
  return pos === 'LF' || pos === 'CF' || pos === 'RF';
}

/** 練習画面モデル：横スクロール無しの投手・野手一覧グリッド定義 */
const PITCHER_MARKET_GRID =
  'grid grid-cols-[26px_64px_20px_28px_18px_18px_14px_14px_16px_14px_14px_minmax(54px,1fr)] gap-0.5 px-1.5 sm:grid-cols-[36px_96px_26px_34px_26px_26px_20px_20px_22px_20px_20px_minmax(88px,1fr)] sm:gap-1 sm:px-2';

const BATTER_MARKET_GRID =
  'grid grid-cols-[26px_64px_20px_14px_18px_18px_18px_18px_18px_18px_minmax(54px,1fr)] gap-0.5 px-1.5 sm:grid-cols-[36px_96px_26px_22px_26px_26px_26px_26px_26px_26px_minmax(88px,1fr)] sm:gap-1 sm:px-2';

interface PlayerMarketBrowserProps {
  items: MarketRowItem[];
  rightColumnHeader: string;
  renderSelectedAction: (item: MarketRowItem) => ReactNode;
  headerExtra?: ReactNode;
  onOpenDetail?: (playerId: string) => void;
  showAvailableOnlyToggle?: boolean;
  emptyMessage?: string;
  defaultCategory?: CategoryTab;
}

/**
 * 1画面完結・単一スクロール（表内のみスクロール）の統一一覧表型マーケットUI
 * ドラフト・FA交渉・自由契約獲得・外国人獲得で共通利用。
 */
export function PlayerMarketBrowser({
  items,
  rightColumnHeader,
  renderSelectedAction,
  headerExtra,
  onOpenDetail,
  showAvailableOnlyToggle = true,
  emptyMessage = '該当選手なし',
  defaultCategory = 'P',
}: PlayerMarketBrowserProps) {
  const hasPitchers = items.some((it) => it.player.primaryPosition === 'P');
  const [category, setCategory] = useState<CategoryTab>(
    defaultCategory === 'P' && !hasPitchers ? 'BATTER_ALL' : defaultCategory,
  );
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('DEFAULT');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const base = items.filter((it) => {
      if (!matchesCategory(it.player.primaryPosition, category)) return false;
      if (onlyAvailable && it.isCompleted) return false;
      return true;
    });

    return [...base].sort((a, b) => {
      const pa = a.player;
      const pb = b.player;
      switch (sortKey) {
        case 'DEFAULT':
          return (
            (a.primarySortScore ?? 0) - (b.primarySortScore ?? 0) ||
            calcPlayerOverall(pb) - calcPlayerOverall(pa)
          );
        case 'OVR':
          return calcPlayerOverall(pb) - calcPlayerOverall(pa);
        case 'VELOCITY':
          return (pb.pitcher?.velocity ?? 0) - (pa.pitcher?.velocity ?? 0);
        case 'CONTROL':
          return (pb.pitcher?.control ?? 0) - (pa.pitcher?.control ?? 0);
        case 'STAMINA':
          return (pb.pitcher?.stamina ?? 0) - (pa.pitcher?.stamina ?? 0);
        case 'CONTACT':
          return pb.batter.contact - pa.batter.contact;
        case 'POWER':
          return pb.batter.power - pa.batter.power;
        case 'SPEED':
          return pb.batter.speed - pa.batter.speed;
        case 'FIELDING':
          return pb.batter.fielding - pa.batter.fielding;
        case 'AGE':
          return pa.age - pb.age || calcPlayerOverall(pb) - calcPlayerOverall(pa);
        case 'COST':
          return (a.costValue ?? 0) - (b.costValue ?? 0);
        default:
          return 0;
      }
    });
  }, [items, category, onlyAvailable, sortKey]);

  const activeItem =
    filteredItems.find((it) => it.id === selectedId) ?? filteredItems[0] ?? items[0] ?? null;

  const isPitcherTable = category === 'P';

  const handleSwitchCategory = (next: CategoryTab) => {
    setCategory(next);
    if (next === 'P' && ['CONTACT', 'POWER', 'SPEED', 'FIELDING'].includes(sortKey)) {
      setSortKey('DEFAULT');
    } else if (next !== 'P' && ['VELOCITY', 'CONTROL', 'STAMINA'].includes(sortKey)) {
      setSortKey('DEFAULT');
    }
  };

  const countFor = (cat: CategoryTab) =>
    items.filter(
      (it) =>
        matchesCategory(it.player.primaryPosition, cat) && (!onlyAvailable || !it.isCompleted),
    ).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
      {/* 上部固定：コンパクトな選択選手能力カード＋操作ボタン */}
      {activeItem && (() => {
        const p = activeItem.player;
        const isP = p.primaryPosition === 'P' && Boolean(p.pitcher);
        const showGrowth = activeItem.showGrowthType !== false;
        const showType = activeItem.showAbilityType !== false;
        const abilityDefs = p.specialAbilities
          .map((id) => SPECIAL_ABILITY_MAP[id])
          .filter((d): d is SpecialAbilityDef => Boolean(d));
        const potCount = p.potentials?.length ?? 0;
        const hasHidden = Boolean(p.potentials?.some((pt) => pt.hasHiddenChain));

        return (
          <section className="shrink-0 rounded-xl border-2 border-sky-500/50 bg-slate-900/95 p-2 shadow-lg">
            {/* 1行目：選手名・基本情報・詳細 */}
            <div className="flex items-center justify-between gap-1 border-b border-slate-800 pb-1">
              <div className="flex min-w-0 flex-wrap items-center gap-1">
                {activeItem.leftBadge}
                <PlayerNamePlate
                  player={p}
                  label={p.name}
                  className="rounded px-1.5 py-0.5 text-xs"
                  leading={
                    <span className="rounded bg-slate-950/55 px-1 text-[9px] font-black text-white">
                      {isOutfieldPosition(p.primaryPosition)
                        ? '外'
                        : POSITION_LABELS[p.primaryPosition]}
                    </span>
                  }
                />
                {p.isForeign && <ForeignSlotBadge compact />}
                <span className="text-[10px] font-bold text-slate-300 tabular-nums">
                  {p.age}歳 {p.throwHand === 'R' ? '右' : '左'}
                  {p.batHand === 'R' ? '右' : p.batHand === 'L' ? '左' : '両'}
                </span>
                {showType && <AbilityTypeBadge player={p} compact />}
                {showGrowth && <GrowthPhaseBadge player={p} showType compact />}
                {potCount > 0 && (
                  <span className="inline-flex items-center gap-0.5 rounded border border-amber-400/50 bg-amber-500/15 px-1 py-0 text-[9px] font-black text-amber-200">
                    <Sparkles className="h-2.5 w-2.5" />
                    潜{potCount}
                    {hasHidden ? '+' : ''}
                  </span>
                )}
              </div>

              {onOpenDetail && (
                <button
                  type="button"
                  onClick={() => onOpenDetail(p.id)}
                  className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded bg-sky-500 px-2 text-[10px] font-black text-slate-950 hover:bg-sky-400"
                >
                  <Eye className="h-3 w-3" />
                  詳細
                </button>
              )}
            </div>

            {activeItem.subtitle && (
              <div className="mt-0.5 truncate text-[10px] text-amber-200/90">
                {activeItem.subtitle}
              </div>
            )}

            {/* 能力本体 */}
            <div className="mt-1">
              {isP ? (
                <PitcherAbilitySummaryCard player={p} tileBg="bg-slate-950/80" />
              ) : (
                <div className="grid grid-cols-7 gap-1 text-center">
                  <div className="rounded bg-slate-950/80 px-0.5 py-0.5">
                    <div className="text-[8px] text-slate-400">弾</div>
                    <div className="flex justify-center">
                      <TrajectoryArrow level={p.batter.trajectory} />
                    </div>
                  </div>
                  {[
                    { label: 'ミ', val: p.batter.contact },
                    { label: 'パ', val: p.batter.power },
                    { label: '走', val: p.batter.speed },
                    { label: '肩', val: p.batter.arm },
                    { label: '守', val: p.batter.fielding },
                    { label: '捕', val: p.batter.catching },
                  ].map((s) => (
                    <div key={s.label} className="rounded bg-slate-950/80 px-0.5 py-0.5">
                      <div className="text-[8px] text-slate-400">{s.label}</div>
                      <PowerproRankValue value={s.val} compact />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {abilityDefs.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {abilityDefs.slice(0, 5).map((def) => (
                  <span
                    key={def.id}
                    className={`rounded border px-1 py-0 text-[9px] font-black ${getSpecialAbilityClass(def.tier)}`}
                  >
                    {def.name}
                  </span>
                ))}
              </div>
            )}

            {/* 操作行 */}
            <div className="mt-1.5 border-t border-slate-800 pt-1.5">
              {renderSelectedAction(activeItem)}
            </div>
          </section>
        );
      })()}

      {/* フィルタ・ソートバー（1行） */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1">
        <div className="flex gap-0.5">
          {[
            { id: 'P' as const, label: `投${countFor('P')}`, activeCls: 'bg-rose-600 text-white' },
            {
              id: 'BATTER_ALL' as const,
              label: `野${countFor('BATTER_ALL')}`,
              activeCls: 'bg-blue-600 text-white',
            },
            { id: 'C' as const, label: `捕${countFor('C')}`, activeCls: 'bg-sky-500 text-slate-950' },
            { id: 'IF' as const, label: `内${countFor('IF')}`, activeCls: 'bg-amber-500 text-slate-950' },
            { id: 'OF' as const, label: `外${countFor('OF')}`, activeCls: 'bg-emerald-500 text-slate-950' },
          ].map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => handleSwitchCategory(c.id)}
              className={`h-6 rounded-t-md px-2 text-[10px] font-black transition ${
                category === c.id
                  ? c.activeCls
                  : 'bg-slate-900 text-slate-400 ring-1 ring-slate-800 hover:text-white'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          {showAvailableOnlyToggle && (
            <button
              type="button"
              onClick={() => setOnlyAvailable((v) => !v)}
              className={`h-6 rounded border px-1.5 text-[10px] font-black ${
                onlyAvailable
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              {onlyAvailable ? '未のみ' : '全て'}
            </button>
          )}

          <div className="inline-flex h-6 items-center gap-0.5 rounded border border-slate-800 bg-slate-900 px-1">
            <ArrowUpDown className="h-2.5 w-2.5 text-slate-400" />
            <select
              aria-label="並び替え"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="bg-transparent text-[10px] font-bold text-slate-200 focus:outline-none"
            >
              <option value="DEFAULT" className="bg-slate-900">
                標準順
              </option>
              <option value="OVR" className="bg-slate-900">
                総合
              </option>
              {isPitcherTable ? (
                <>
                  <option value="VELOCITY" className="bg-slate-900">
                    球速
                  </option>
                  <option value="CONTROL" className="bg-slate-900">
                    制球
                  </option>
                  <option value="STAMINA" className="bg-slate-900">
                    スタ
                  </option>
                </>
              ) : (
                <>
                  <option value="CONTACT" className="bg-slate-900">
                    ミート
                  </option>
                  <option value="POWER" className="bg-slate-900">
                    パワー
                  </option>
                  <option value="SPEED" className="bg-slate-900">
                    走力
                  </option>
                  <option value="FIELDING" className="bg-slate-900">
                    守備
                  </option>
                </>
              )}
              <option value="AGE" className="bg-slate-900">
                年齢
              </option>
              <option value="COST" className="bg-slate-900">
                費用
              </option>
            </select>
          </div>
          {headerExtra}
        </div>
      </div>

      {/* 下部：残り画面高さをすべて使う単一スクロール一覧表 */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/95">
        <div
          className={`shrink-0 border-b border-slate-700 bg-slate-950/95 py-1 text-[10px] font-bold text-slate-400 ${
            isPitcherTable ? PITCHER_MARKET_GRID : BATTER_MARKET_GRID
          }`}
        >
          <div className="text-center">評</div>
          <div>名前</div>
          <div className="text-center">齢</div>
          {isPitcherTable ? (
            <>
              <div className="text-center">球速</div>
              <div className="text-center">コ</div>
              <div className="text-center">ス</div>
              <div className="text-center text-sky-400">←</div>
              <div className="text-center text-sky-400">↙</div>
              <div className="text-center text-sky-400">↓</div>
              <div className="text-center text-sky-400">↘</div>
              <div className="text-center text-sky-400">→</div>
            </>
          ) : (
            <>
              <div className="text-center">弾</div>
              <div className="text-center">ミ</div>
              <div className="text-center">パ</div>
              <div className="text-center">走</div>
              <div className="text-center">肩</div>
              <div className="text-center">守</div>
              <div className="text-center">捕</div>
            </>
          )}
          <div className="text-right">{rightColumnHeader}</div>
        </div>

        <div className="min-h-0 flex-1 divide-y divide-slate-800/70 overflow-y-auto overscroll-contain">
          {filteredItems.map((it) => {
            const p = it.player;
            const isSelected = activeItem?.id === it.id;
            const shortName = getShortPlayerName(p.name, p.isForeign);
            const dirs =
              isPitcherTable && p.pitcher
                ? getDirectionalPitchLevels(p.pitcher.pitches, p.throwHand)
                : null;
            const fmtDir = (arr: number[]) => (arr.length > 0 ? arr.join('') : '');

            return (
              <div
                key={it.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedId(it.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedId(it.id);
                  }
                }}
                className={`cursor-pointer items-center py-1 text-xs tabular-nums transition ${
                  isPitcherTable ? PITCHER_MARKET_GRID : BATTER_MARKET_GRID
                } ${
                  isSelected
                    ? 'bg-sky-500/20 ring-1 ring-inset ring-amber-400/80'
                    : it.isCompleted
                      ? 'bg-slate-950/50 opacity-55 hover:bg-slate-900/60'
                      : 'hover:bg-slate-800/60'
                }`}
              >
                <div className="flex justify-center">{it.leftBadge}</div>
                <div className="min-w-0">
                  <PlayerNamePlate
                    player={p}
                    label={shortName}
                    className="w-full px-1 py-0.5 text-[11px] leading-tight sm:px-1.5 sm:text-xs"
                  />
                </div>
                <div className="text-center text-[10px] font-bold text-slate-400">{p.age}</div>

                {isPitcherTable && p.pitcher && dirs ? (
                  <>
                    <div className="text-center text-[11px] font-black text-white">
                      {p.pitcher.velocity}
                    </div>
                    <div className="flex justify-center">
                      <PowerproRankLetter value={p.pitcher.control} />
                    </div>
                    <div className="flex justify-center">
                      <PowerproRankLetter value={p.pitcher.stamina} />
                    </div>
                    <div className="text-center text-[10px] font-black text-sky-300">
                      {fmtDir(dirs.left)}
                    </div>
                    <div className="text-center text-[10px] font-black text-sky-300">
                      {fmtDir(dirs.downLeft)}
                    </div>
                    <div className="text-center text-[10px] font-black text-sky-300">
                      {fmtDir(dirs.down)}
                    </div>
                    <div className="text-center text-[10px] font-black text-sky-300">
                      {fmtDir(dirs.downRight)}
                    </div>
                    <div className="text-center text-[10px] font-black text-sky-300">
                      {fmtDir(dirs.right)}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-center text-[11px] font-black text-amber-300">
                      {p.batter.trajectory}
                    </div>
                    <div className="flex justify-center">
                      <PowerproRankLetter value={p.batter.contact} />
                    </div>
                    <div className="flex justify-center">
                      <PowerproRankLetter value={p.batter.power} />
                    </div>
                    <div className="flex justify-center">
                      <PowerproRankLetter value={p.batter.speed} />
                    </div>
                    <div className="flex justify-center">
                      <PowerproRankLetter value={p.batter.arm} />
                    </div>
                    <div className="flex justify-center">
                      <PowerproRankLetter value={p.batter.fielding} />
                    </div>
                    <div className="flex justify-center">
                      <PowerproRankLetter value={p.batter.catching} />
                    </div>
                  </>
                )}

                <div className="flex justify-end text-right">{it.rightLabel}</div>
              </div>
            );
          })}

          {filteredItems.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-500">{emptyMessage}</div>
          )}
        </div>
      </div>
    </div>
  );
}
