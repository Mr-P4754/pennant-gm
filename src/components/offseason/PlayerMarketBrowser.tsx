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
  FieldingPositionMap,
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
  /** 左端のコンパクトバッジ（例：評価S / FA-A / 自由 / 助っ人 / 済） */
  leftBadge: ReactNode;
  /** 一覧右端のコンパクト表示（費用・指名球団など） */
  rightLabel: ReactNode;
  /** 契約済・指名済などの完了フラグ */
  isCompleted?: boolean;
  /** ソート用スコア（評価順や費用順などに利用） */
  primarySortScore?: number;
  /** 費用（ソート用・万円） */
  costValue?: number;
  /** 上部プレビューに出す補助テキスト（例：出身・二つ名・スカウト評・元球団） */
  subtitle?: ReactNode;
  /** 成長タイプ開示フラグ（ドラフト等でスカウト網Lv制御用） */
  showGrowthType?: boolean;
  /** 能力タイプ開示フラグ */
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
  'grid grid-cols-[26px_64px_20px_28px_18px_18px_14px_14px_16px_14px_14px_minmax(56px,1fr)] gap-0.5 px-1.5 sm:grid-cols-[36px_96px_26px_34px_26px_26px_20px_20px_22px_20px_20px_minmax(88px,1fr)] sm:gap-1 sm:px-2';

const BATTER_MARKET_GRID =
  'grid grid-cols-[26px_64px_20px_14px_18px_18px_18px_18px_18px_18px_minmax(56px,1fr)] gap-0.5 px-1.5 sm:grid-cols-[36px_96px_26px_22px_26px_26px_26px_26px_26px_26px_minmax(88px,1fr)] sm:gap-1 sm:px-2';

interface PlayerMarketBrowserProps {
  items: MarketRowItem[];
  /** 右端列ヘッダー名（例：契約金 / 費用 / 年俸 / 状態） */
  rightColumnHeader: string;
  /** 選択中アイテムの上部アクション領域（獲得・交渉・指名ボタン等） */
  renderSelectedAction: (item: MarketRowItem) => ReactNode;
  /** フィルタバー右端に追加するボタン（例：現地視察更新・選択終了など） */
  headerExtra?: ReactNode;
  /** 詳細モーダルを開くハンドラ（実在選手IDが GameState にある場合のみ） */
  onOpenDetail?: (playerId: string) => void;
  /** 未契約のみ表示トグルを出すか */
  showAvailableOnlyToggle?: boolean;
  /** 一覧の最大高さクラス */
  listHeightClass?: string;
  /** 空一覧メッセージ */
  emptyMessage?: string;
  /** デフォルトカテゴリ（投手がいなければ自動で野手表示） */
  defaultCategory?: CategoryTab;
}

/**
 * 練習画面（RosterPage 能力一覧）をモデルにした統一一覧表型マーケットUI
 * ドラフト・FA交渉・自由契約獲得・外国人選手獲得のすべてで共通利用する。
 */
export function PlayerMarketBrowser({
  items,
  rightColumnHeader,
  renderSelectedAction,
  headerExtra,
  onOpenDetail,
  showAvailableOnlyToggle = true,
  listHeightClass = 'max-h-[420px]',
  emptyMessage = '該当する候補選手はいません',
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
    <div className="space-y-2">
      {/* 上部：選択中選手のパワプロ能力プレビュー＋獲得・指名アクション（常時見やすい固定領域） */}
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
          <section className="rounded-xl border-2 border-sky-500/55 bg-slate-900/95 p-2.5 shadow-lg">
            {/* ヘッダー行 */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-1.5">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {activeItem.leftBadge}
                <PlayerNamePlate
                  player={p}
                  label={p.name}
                  className="rounded-md px-2 py-0.5 text-xs sm:text-sm"
                  leading={
                    <span className="rounded bg-slate-950/55 px-1 text-[10px] font-black text-white">
                      {isOutfieldPosition(p.primaryPosition)
                        ? '外'
                        : POSITION_LABELS[p.primaryPosition]}
                    </span>
                  }
                />
                {p.isForeign && <ForeignSlotBadge compact />}
                <span className="text-[11px] font-bold text-slate-300 tabular-nums">
                  {p.age}歳・{p.throwHand === 'R' ? '右' : '左'}
                  {p.batHand === 'R' ? '右' : p.batHand === 'L' ? '左' : '両'}
                </span>
                {showType && <AbilityTypeBadge player={p} compact />}
                {showGrowth && <GrowthPhaseBadge player={p} showType compact />}
                {potCount > 0 && (
                  <span
                    title="潜在能力アイテム保有数"
                    className="inline-flex items-center gap-0.5 rounded border border-amber-400/50 bg-amber-500/15 px-1.5 py-0 text-[9px] font-black text-amber-200"
                  >
                    <Sparkles className="h-2.5 w-2.5" />
                    潜在{potCount}
                    {hasHidden ? '+隠' : ''}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {onOpenDetail && (
                  <button
                    type="button"
                    onClick={() => onOpenDetail(p.id)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-sky-500 px-2.5 text-[11px] font-black text-slate-950 hover:bg-sky-400"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    詳細
                  </button>
                )}
              </div>
            </div>

            {activeItem.subtitle && (
              <div className="mt-1 text-[11px] text-amber-200/95">{activeItem.subtitle}</div>
            )}

            {/* 能力カード本体（練習画面と同一の見やすい表示） */}
            <div className="mt-1.5">
              {isP ? (
                <PitcherAbilitySummaryCard player={p} tileBg="bg-slate-950/80" />
              ) : (
                <div className="flex items-center gap-2">
                  <div className="grid flex-1 grid-cols-7 gap-1 text-center">
                    <div className="rounded bg-slate-950/80 px-0.5 py-0.5">
                      <div className="text-[9px] text-slate-400">弾道</div>
                      <div className="flex justify-center">
                        <TrajectoryArrow level={p.batter.trajectory} />
                      </div>
                    </div>
                    {[
                      { label: 'ミート', val: p.batter.contact },
                      { label: 'パワー', val: p.batter.power },
                      { label: '走力', val: p.batter.speed },
                      { label: '肩力', val: p.batter.arm },
                      { label: '守備', val: p.batter.fielding },
                      { label: '捕球', val: p.batter.catching },
                    ].map((s) => (
                      <div key={s.label} className="rounded bg-slate-950/80 px-0.5 py-0.5">
                        <div className="text-[9px] text-slate-400">{s.label}</div>
                        <PowerproRankValue value={s.val} compact />
                      </div>
                    ))}
                  </div>
                  <div className="hidden sm:block">
                    <FieldingPositionMap player={p} size="sm" />
                  </div>
                </div>
              )}
            </div>

            {/* 特殊能力チップ（コンパクト1行） */}
            {abilityDefs.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {abilityDefs.slice(0, 6).map((def) => (
                  <span
                    key={def.id}
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-black ${getSpecialAbilityClass(def.tier)}`}
                  >
                    {def.name}
                  </span>
                ))}
              </div>
            )}

            {/* アクション領域（交渉・獲得・指名ボタン） */}
            <div className="mt-2 border-t border-slate-800 pt-2">
              {renderSelectedAction(activeItem)}
            </div>
          </section>
        );
      })()}

      {/* フィルタ・ソートバー */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap gap-1">
          {[
            { id: 'P' as const, label: `投手(${countFor('P')})`, activeCls: 'bg-rose-600 text-white' },
            {
              id: 'BATTER_ALL' as const,
              label: `野手(${countFor('BATTER_ALL')})`,
              activeCls: 'bg-blue-600 text-white',
            },
            { id: 'C' as const, label: `捕(${countFor('C')})`, activeCls: 'bg-sky-500 text-slate-950' },
            { id: 'IF' as const, label: `内(${countFor('IF')})`, activeCls: 'bg-amber-500 text-slate-950' },
            { id: 'OF' as const, label: `外(${countFor('OF')})`, activeCls: 'bg-emerald-500 text-slate-950' },
          ].map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => handleSwitchCategory(c.id)}
              className={`min-h-[28px] rounded-t-lg px-2 py-0.5 text-[11px] font-black transition ${
                category === c.id
                  ? c.activeCls
                  : 'bg-slate-900 text-slate-400 ring-1 ring-slate-800 hover:text-white'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {showAvailableOnlyToggle && (
            <button
              type="button"
              onClick={() => setOnlyAvailable((v) => !v)}
              className={`h-7 rounded-lg border px-2 text-[10px] font-black ${
                onlyAvailable
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              {onlyAvailable ? '✓ 未獲得のみ' : '済も表示'}
            </button>
          )}

          <div className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-1.5">
            <ArrowUpDown className="h-3 w-3 text-slate-400" />
            <select
              aria-label="並び替え"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="bg-transparent text-[11px] font-bold text-slate-200 focus:outline-none"
            >
              <option value="DEFAULT" className="bg-slate-900">
                おすすめ順
              </option>
              <option value="OVR" className="bg-slate-900">
                総合順
              </option>
              {isPitcherTable ? (
                <>
                  <option value="VELOCITY" className="bg-slate-900">
                    球速順
                  </option>
                  <option value="CONTROL" className="bg-slate-900">
                    制球順
                  </option>
                  <option value="STAMINA" className="bg-slate-900">
                    スタミナ順
                  </option>
                </>
              ) : (
                <>
                  <option value="CONTACT" className="bg-slate-900">
                    ミート順
                  </option>
                  <option value="POWER" className="bg-slate-900">
                    パワー順
                  </option>
                  <option value="SPEED" className="bg-slate-900">
                    走力順
                  </option>
                  <option value="FIELDING" className="bg-slate-900">
                    守備順
                  </option>
                </>
              )}
              <option value="AGE" className="bg-slate-900">
                若い順
              </option>
              <option value="COST" className="bg-slate-900">
                費用安い順
              </option>
            </select>
          </div>
          {headerExtra}
        </div>
      </div>

      {/* 下部：練習画面モデルのコンパクト一覧テーブル（横スクロール無し） */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/95">
        <div className={`${listHeightClass} overflow-y-auto overscroll-contain`}>
          {/* Sticky 列ヘッダー */}
          <div
            className={`sticky top-0 z-10 border-b border-slate-700 bg-slate-950/95 py-1.5 text-[10px] font-bold text-slate-400 ${
              isPitcherTable ? PITCHER_MARKET_GRID : BATTER_MARKET_GRID
            }`}
          >
            <div className="text-center">評価</div>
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

          {/* データ行 */}
          <div className="divide-y divide-slate-800/70">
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
                  className={`cursor-pointer items-center py-1.5 text-xs tabular-nums transition ${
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
    </div>
  );
}
