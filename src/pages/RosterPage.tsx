import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  Eye,
  ListChecks,
  Repeat,
  Sparkles,
  X,
} from 'lucide-react';
import { SPECIAL_ABILITY_MAP } from '../data/abilities';
import {
  getIchiGunForeignStatus,
  getTeamPlayers,
  MAX_ICHI_GUN_FOREIGN_BY_ROLE,
  MAX_ICHI_GUN_FOREIGN_TOTAL,
  type PitcherUsageRole,
} from '../engine/aiManager';
import {
  ALL_PITCH_CATEGORIES,
  ALL_TRAINING_POSITIONS,
  getCoachLearnableAbilitiesForPlayer,
  TRAINING_FOCUS_LABELS,
} from '../engine/growth';
import {
  calcPlayerOverall,
  formatAvg,
  formatEra,
  getConsolidatedPositionFits,
  getEffectivePositionFit,
  getShortPlayerName,
  isOutfieldPosition,
  PITCH_LABELS,
  POSITION_LABELS,
} from '../engine/rank';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';
import type {
  PitchCategory,
  Player,
  Position,
  TrainingFocus,
  TrainingTargetPosition,
} from '../types/player';
import {
  AbilityTypeBadge,
  ConditionFaceIcon,
  FieldingPositionMap,
  ForeignSlotBadge,
  getDirectionalPitchLevels,
  getPositionPlateStyle,
  GrowthPhaseBadge,
  PitchArsenalChart,
  PlayerNamePlate,
  PowerproRankLetter,
  PowerproRankValue,
  TrajectoryArrow,
} from '../components/player/PowerproVisuals';

type RosterTab = 'LIST' | 'LINEUP' | 'PITCHING' | 'ROSTER_1_2';
type CategoryTab = 'P' | 'BATTER_ALL' | 'C' | 'IF' | 'OF';
type SortKey =
  | 'OVR'
  | 'VELOCITY'
  | 'CONTROL'
  | 'STAMINA'
  | 'CONTACT'
  | 'POWER'
  | 'SPEED'
  | 'FIELDING'
  | 'AGE'
  | 'CONDITION';

type LineupSelection =
  | { source: 'ORDER'; orderIdx: number; playerId: string }
  | { source: 'BENCH'; playerId: string };

type PitcherSelection = {
  role: PitcherUsageRole;
  playerId: string;
};

const PITCHER_ROLE_LABELS: Record<PitcherUsageRole, string> = {
  ROTATION: '先発',
  SETUP: '勝ち継投',
  MIDDLE: '中継ぎ',
  CLOSER: '抑え',
};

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

const SHORT_FOCUS_LABELS: Record<TrainingFocus, string> = {
  BALANCED: 'バランス',
  AUTO_WEAKNESS: 'AI弱点',
  AUTO_STRENGTH: 'AI長所',
  AUTO_AVERAGE: 'AI平均',
  CONTACT: 'ミート',
  POWER: 'パワー',
  SPEED: '走力',
  FIELDING: '守・肩',
  SUB_POSITION: '適性',
  VELOCITY: '球速',
  CONTROL: '制球',
  STAMINA: 'スタ',
  BREAKING: '変化球',
  PITCH_LEARN: '球種',
  COACH_ABILITY: '特能',
};

const SHORT_PITCH_LABELS: Record<PitchCategory, string> = {
  SLIDER: 'スライダ',
  CURVE: 'カーブ',
  FORK: 'フォーク',
  CHANGEUP: 'チェンジ',
  SINKER: 'シンカー',
  CUTTER: 'カット',
  SCHUT: 'シュート',
};

/** 投手一覧・野手一覧のヘッダー＆データ行で完全同一の列定義を共有（スクロールバー有無でのズレ防止） */
const PITCHER_LIST_GRID =
  'grid grid-cols-[14px_62px_18px_28px_18px_18px_15px_15px_18px_15px_15px_minmax(60px,1fr)] gap-0.5 px-1.5 sm:grid-cols-[22px_86px_22px_32px_38px_26px_26px_22px_22px_22px_22px_22px_minmax(92px,1fr)] sm:gap-1 sm:px-2';

const BATTER_LIST_GRID =
  'grid grid-cols-[14px_62px_18px_16px_19px_19px_19px_19px_19px_19px_minmax(64px,1fr)] gap-0.5 px-1.5 sm:grid-cols-[22px_86px_22px_32px_24px_26px_26px_26px_26px_26px_26px_minmax(92px,1fr)] sm:gap-1 sm:px-2';

function getPlayerShortTrainingBadge(p: Player): string {
  if (p.trainingFocus === 'SUB_POSITION') {
    const t = p.trainingTargetPosition ?? 'OF';
    return `${t === 'OF' ? '外' : POSITION_LABELS[t]}適性`;
  }
  if (p.trainingFocus === 'PITCH_LEARN') {
    const pitch = p.trainingTargetPitch ?? 'FORK';
    return SHORT_PITCH_LABELS[pitch];
  }
  if (p.trainingFocus === 'COACH_ABILITY') {
    const name = p.trainingTargetAbilityId
      ? SPECIAL_ABILITY_MAP[p.trainingTargetAbilityId]?.name
      : undefined;
    return name ? `特:${name.slice(0, 3)}` : 'コーチ特能';
  }
  return SHORT_FOCUS_LABELS[p.trainingFocus];
}

function matchesCategory(pos: Position, cat: CategoryTab): boolean {
  if (cat === 'P') return pos === 'P';
  if (cat === 'BATTER_ALL') return pos !== 'P';
  if (cat === 'C') return pos === 'C';
  if (cat === 'IF') return pos === '1B' || pos === '2B' || pos === '3B' || pos === 'SS';
  return pos === 'LF' || pos === 'CF' || pos === 'RF';
}

/** 能力一覧・練習選択モーダル共通：見やすい3段構成の投手能力表示（4列基本＋5方向変化量＋持ち球チップ） */
function PitcherAbilitySummary({ player, tileBg = 'bg-slate-950/80' }: { player: Player; tileBg?: string }) {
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

/** スタメン画面用：横並び2カード比較の正方形寄りコンパクト野手カード */
function BatterCompareCard({
  player,
  slotLabel,
  accent,
  emptyHint,
  onOpenDetail,
}: {
  player: Player | null;
  slotLabel: string;
  accent: 'amber' | 'sky';
  emptyHint: string;
  onOpenDetail: (id: string) => void;
}) {
  const borderCls =
    accent === 'amber'
      ? 'border-amber-400/75 bg-slate-900/95'
      : 'border-sky-400/75 bg-slate-900/95';
  const badgeCls =
    accent === 'amber' ? 'bg-amber-400 text-slate-950' : 'bg-sky-400 text-slate-950';

  if (!player) {
    return (
      <div
        className={`flex h-[170px] flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed p-2 text-center ${
          accent === 'amber' ? 'border-amber-500/40 bg-slate-900/50' : 'border-sky-500/40 bg-slate-900/50'
        }`}
      >
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-black ${badgeCls}`}>
          {slotLabel}
        </span>
        <p className="mt-1.5 text-[11px] font-semibold text-slate-400">{emptyHint}</p>
      </div>
    );
  }

  const shortName = getShortPlayerName(player.name, player.isForeign);
  const sb = player.seasonStats.batting;
  const handStr = `${player.throwHand === 'R' ? '右' : '左'}${
    player.batHand === 'R' ? '右' : player.batHand === 'L' ? '左' : '両'
  }`;

  return (
    <div className={`h-[170px] overflow-hidden rounded-xl border-2 p-1.5 shadow-lg ${borderCls}`}>
      {/* ヘッダー：枠ラベル＋最大3色名前プレート＋投打＋顔＋詳細 */}
      <div className="flex items-center justify-between gap-1 border-b border-slate-800 pb-1">
        <div className="flex min-w-0 items-center gap-1">
          <span className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-black ${badgeCls}`}>
            {slotLabel}
          </span>
          <PlayerNamePlate
            player={player}
            label={shortName}
            className="px-1.5 py-[1px] text-[11px] leading-tight"
          />
          <span className="shrink-0 text-[9px] font-bold text-slate-400">{handStr}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <ConditionFaceIcon condition={player.condition} size={15} />
          <button
            type="button"
            aria-label={`${player.name}の詳細`}
            onClick={() => onOpenDetail(player.id)}
            className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-800 text-sky-300 hover:bg-slate-700"
          >
            <Eye className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* 本体：左＝基礎能力6種（極タイト） / 右＝弾道・成績・守備適性ミニ球場マップ */}
      <div className="mt-1 grid grid-cols-[minmax(0,1fr)_68px] items-center gap-1 tabular-nums">
        <div className="space-y-0.5 text-[10px]">
          {[
            { label: 'ミ', val: player.batter.contact },
            { label: 'パ', val: player.batter.power },
            { label: '走', val: player.batter.speed },
            { label: '肩', val: player.batter.arm },
            { label: '守', val: player.batter.fielding },
            { label: '捕', val: player.batter.catching },
          ].map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between rounded bg-slate-950/75 px-1.5 py-[1px]"
            >
              <span className="text-[9px] font-bold text-slate-400">{row.label}</span>
              <PowerproRankValue value={row.val} compact />
            </div>
          ))}
        </div>

        <div className="flex flex-col items-center gap-0.5">
          <div className="flex w-full items-center justify-between rounded bg-slate-950/75 px-1 py-[1px]">
            <span className="text-[9px] font-bold text-slate-400">弾</span>
            <span className="scale-90 origin-right">
              <TrajectoryArrow level={player.batter.trajectory} />
            </span>
          </div>
          <div className="w-full rounded bg-slate-950/75 px-1 py-0.5 text-[9px] leading-tight text-slate-300">
            <div className="flex justify-between">
              <span className="text-slate-500">率</span>
              <strong className="text-emerald-300">{formatAvg(sb.hits, sb.ab)}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">本/点</span>
              <strong className="text-amber-300">
                {sb.hr}/{sb.rbi}
              </strong>
            </div>
          </div>
          <div className="-mt-0.5 scale-90">
            <FieldingPositionMap player={player} size="sm" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** 投手起用画面用：横並び2カード比較の正方形寄りコンパクト投手カード */
function PitcherCompareCard({
  player,
  slotLabel,
  accent,
  emptyHint,
  onOpenDetail,
}: {
  player: Player | null;
  slotLabel: string;
  accent: 'amber' | 'sky';
  emptyHint: string;
  onOpenDetail: (id: string) => void;
}) {
  const borderCls =
    accent === 'amber'
      ? 'border-amber-400/75 bg-slate-900/95'
      : 'border-sky-400/75 bg-slate-900/95';
  const badgeCls =
    accent === 'amber' ? 'bg-amber-400 text-slate-950' : 'bg-sky-400 text-slate-950';

  if (!player || !player.pitcher) {
    return (
      <div
        className={`flex h-[196px] flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed p-2 text-center ${
          accent === 'amber' ? 'border-amber-500/40 bg-slate-900/50' : 'border-sky-500/40 bg-slate-900/50'
        }`}
      >
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-black ${badgeCls}`}>
          {slotLabel}
        </span>
        <p className="mt-1.5 text-[11px] font-semibold text-slate-400">{emptyHint}</p>
      </div>
    );
  }

  const shortName = getShortPlayerName(player.name, player.isForeign);
  const sp = player.seasonStats.pitching;

  return (
    <div className={`h-[196px] overflow-hidden rounded-xl border-2 p-1 shadow-lg ${borderCls}`}>
      <div className="flex items-center justify-between gap-1 border-b border-slate-800 pb-0.5">
        <div className="flex min-w-0 items-center gap-1">
          <span className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-black ${badgeCls}`}>
            {slotLabel}
          </span>
          <PlayerNamePlate
            player={player}
            label={shortName}
            className="px-1.5 py-[1px] text-[11px] leading-tight"
          />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <ConditionFaceIcon condition={player.condition} size={14} />
          <button
            type="button"
            aria-label={`${player.name}の詳細`}
            onClick={() => onOpenDetail(player.id)}
            className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-800 text-sky-300 hover:bg-slate-700"
          >
            <Eye className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* 球速・コン・スタ + 成績 */}
      <div className="mt-0.5 grid grid-cols-3 gap-1 text-center tabular-nums">
        <div className="rounded bg-slate-950/80 py-[1px]">
          <div className="text-[8px] leading-tight text-slate-400">球速</div>
          <div className="text-[11px] font-black leading-tight text-white">{player.pitcher.velocity}</div>
        </div>
        <div className="rounded bg-slate-950/80 py-[1px]">
          <div className="text-[8px] leading-tight text-slate-400">コン</div>
          <PowerproRankValue value={player.pitcher.control} compact />
        </div>
        <div className="rounded bg-slate-950/80 py-[1px]">
          <div className="text-[8px] leading-tight text-slate-400">スタ</div>
          <PowerproRankValue value={player.pitcher.stamina} compact />
        </div>
      </div>

      <div className="mt-0.5 flex items-center justify-between gap-1 rounded bg-slate-950/65 px-1.5 py-[1px] text-[9px] tabular-nums text-slate-300">
        <span>
          防 <strong className="text-emerald-300">{formatEra(sp.earnedRuns, sp.outsPitched)}</strong>
        </span>
        <GrowthPhaseBadge player={player} showType={false} compact />
        <span>疲{player.fatigue}%</span>
      </div>

      <div className="mt-0.5 max-h-[98px] overflow-hidden rounded-lg border border-slate-800 bg-slate-950/80 p-0.5">
        <PitchArsenalChart
          pitches={player.pitcher.pitches}
          throwHand={player.throwHand}
          compact
        />
      </div>
    </div>
  );
}

export function RosterPage() {
  const {
    game,
    swapLineupOrder,
    swapLineupPositions,
    replaceLineupPlayer,
    swapPitcherUsage,
    assignPitcherRole,
    togglePlayerRosterStatus,
    swapIchiNiGunPlayers,
    setPlayerTrainingFocus,
    bulkSetTrainingFocus,
    convertPlayerPosition,
    autoArrangeUserTeam,
  } = useGameStore();
  const openPlayerModal = useUIStore((s) => s.openPlayerModal);
  const showToast = useUIStore((s) => s.showToast);

  const [tab, setTab] = useState<RosterTab>('LIST');
  const [category, setCategory] = useState<CategoryTab>('P');
  const [gunFilter, setGunFilter] = useState<'ALL' | 'ICHI_GUN' | 'NI_GUN'>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('OVR');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  // 一覧の練習欄タップで開くクイック練習編集対象選手ID
  const [quickTrainPlayerId, setQuickTrainPlayerId] = useState<string | null>(null);
  // 一括練習指示モーダル状態
  const [bulkModalOpen, setBulkModalOpen] = useState<boolean>(false);
  const [bulkScope, setBulkScope] = useState<'ALL' | 'CURRENT' | 'ALL_P' | 'ALL_B' | 'YOUNG'>('ALL');
  const [bulkFocus, setBulkFocus] = useState<TrainingFocus | 'AUTO_SMART'>('AUTO_SMART');
  const [bulkTargetPos, setBulkTargetPos] = useState<TrainingTargetPosition>('OF');
  const [bulkTargetPitch, setBulkTargetPitch] = useState<PitchCategory>('FORK');

  const [useDHView, setUseDHView] = useState<boolean>(false);
  // スタメン2ステップ選択（A＝入替元/左カード、B＝比較先/右カード）
  const [lineupSelA, setLineupSelA] = useState<LineupSelection | null>(null);
  const [lineupSelB, setLineupSelB] = useState<LineupSelection | null>(null);

  // 投手起用2ステップ選択（A＝左カード、B＝右カード）
  const [pitchSelA, setPitchSelA] = useState<PitcherSelection | null>(null);
  const [pitchSelB, setPitchSelB] = useState<PitcherSelection | null>(null);

  // パワプロ風「1・2軍」タブ用状態（投/野切替・左1軍選択・右2軍選択）
  const [gunTabKind, setGunTabKind] = useState<'P' | 'B'>('P');
  const [rosterSelIchiId, setRosterSelIchiId] = useState<string | null>(null);
  const [rosterSelNiId, setRosterSelNiId] = useState<string | null>(null);

  const userTeam = game ? game.teams[game.userTeamId] : null;

  const allTeamPlayers = useMemo(() => {
    if (!game || !userTeam) return [];
    return getTeamPlayers(userTeam.id, game.players);
  }, [game, userTeam]);

  const listPlayers = useMemo(() => {
    const filtered = allTeamPlayers
      .filter((p) => matchesCategory(p.primaryPosition, category))
      .filter((p) => (gunFilter === 'ALL' ? true : p.rosterStatus === gunFilter));

    return [...filtered].sort((a, b) => {
      if (sortKey === 'OVR' && a.rosterStatus !== b.rosterStatus) {
        return a.rosterStatus === 'ICHI_GUN' ? -1 : 1;
      }
      switch (sortKey) {
        case 'VELOCITY':
          return (b.pitcher?.velocity ?? 0) - (a.pitcher?.velocity ?? 0);
        case 'CONTROL':
          return (b.pitcher?.control ?? 0) - (a.pitcher?.control ?? 0);
        case 'STAMINA':
          return (b.pitcher?.stamina ?? 0) - (a.pitcher?.stamina ?? 0);
        case 'CONTACT':
          return b.batter.contact - a.batter.contact;
        case 'POWER':
          return b.batter.power - a.batter.power;
        case 'SPEED':
          return b.batter.speed - a.batter.speed;
        case 'FIELDING':
          return b.batter.fielding - a.batter.fielding;
        case 'AGE':
          return a.age - b.age;
        case 'CONDITION':
          return b.condition - a.condition || calcPlayerOverall(b) - calcPlayerOverall(a);
        default:
          return calcPlayerOverall(b) - calcPlayerOverall(a);
      }
    });
  }, [allTeamPlayers, category, gunFilter, sortKey]);

  if (!game || !userTeam) return null;

  const ichiGunCount = allTeamPlayers.filter((p) => p.rosterStatus === 'ICHI_GUN').length;
  const countByPos = (pos: Position | Position[]) => {
    const arr = Array.isArray(pos) ? pos : [pos];
    return allTeamPlayers.filter((p) => arr.includes(p.primaryPosition)).length;
  };

  const activePlayer: Player | null =
    (selectedPlayerId ? listPlayers.find((p) => p.id === selectedPlayerId) ?? null : null) ??
    listPlayers[0] ??
    null;

  const isPitcherList = category === 'P';

  // スタメン関連
  const lineup = useDHView ? userTeam.lineupDH : userTeam.lineupNoDH;
  const ichiGunBatters = allTeamPlayers
    .filter((p) => p.primaryPosition !== 'P' && p.rosterStatus === 'ICHI_GUN')
    .sort((a, b) => calcPlayerOverall(b) - calcPlayerOverall(a));
  const lineupPlayerIds = new Set(lineup.map((s) => s.playerId));
  const benchBatters = ichiGunBatters.filter((p) => !lineupPlayerIds.has(p.id));

  const lineupPlayerA = lineupSelA ? game.players[lineupSelA.playerId] ?? null : null;
  const lineupPlayerB = lineupSelB ? game.players[lineupSelB.playerId] ?? null : null;

  // スタメン選択ハンドラ（即入替せず、A→Bへ比較セット）
  const handleSelectLineupTarget = (target: LineupSelection) => {
    if (!lineupSelA) {
      setLineupSelA(target);
      return;
    }
    if (lineupSelA.playerId === target.playerId) {
      setLineupSelA(null);
      setLineupSelB(null);
      return;
    }
    if (lineupSelB?.playerId === target.playerId) {
      setLineupSelB(null);
      return;
    }
    setLineupSelB(target);
  };

  // スタメン同士で「守備位置のみ」入れ替え可能か
  const canConfirmPositionSwap = Boolean(
    lineupSelA &&
      lineupSelB &&
      lineupSelA.source === 'ORDER' &&
      lineupSelB.source === 'ORDER' &&
      lineup[lineupSelA.orderIdx]?.position !== 'P' &&
      lineup[lineupSelB.orderIdx]?.position !== 'P',
  );

  const handleConfirmPositionSwap = async () => {
    if (
      !lineupSelA ||
      !lineupSelB ||
      lineupSelA.source !== 'ORDER' ||
      lineupSelB.source !== 'ORDER' ||
      !canConfirmPositionSwap
    ) {
      return;
    }
    await swapLineupPositions(useDHView, lineupSelA.orderIdx, lineupSelB.orderIdx);
    showToast('守備位置のみを入れ替えました（打順はそのまま）');
    setLineupSelA(null);
    setLineupSelB(null);
  };

  // スタメン2ステップ入れ替え確定（打順入替 または ベンチ選手交代）
  const canConfirmLineupSwap = (() => {
    if (!lineupSelA || !lineupSelB) return false;
    if (lineupSelA.source === 'BENCH' && lineupSelB.source === 'BENCH') return false;
    if (
      lineupSelA.source === 'ORDER' &&
      lineupSelB.source === 'BENCH' &&
      lineup[lineupSelA.orderIdx]?.position === 'P'
    ) {
      return false;
    }
    if (
      lineupSelB.source === 'ORDER' &&
      lineupSelA.source === 'BENCH' &&
      lineup[lineupSelB.orderIdx]?.position === 'P'
    ) {
      return false;
    }
    return true;
  })();

  const handleConfirmLineupSwap = async () => {
    if (!lineupSelA || !lineupSelB || !canConfirmLineupSwap) return;
    if (lineupSelA.source === 'ORDER' && lineupSelB.source === 'ORDER') {
      await swapLineupOrder(useDHView, lineupSelA.orderIdx, lineupSelB.orderIdx);
      showToast('打順を入れ替えました');
    } else if (lineupSelA.source === 'ORDER' && lineupSelB.source === 'BENCH') {
      await replaceLineupPlayer(useDHView, lineupSelA.orderIdx, lineupSelB.playerId);
      showToast('スタメン選手を交代しました');
    } else if (lineupSelA.source === 'BENCH' && lineupSelB.source === 'ORDER') {
      await replaceLineupPlayer(useDHView, lineupSelB.orderIdx, lineupSelA.playerId);
      showToast('スタメン選手を交代しました');
    }
    setLineupSelA(null);
    setLineupSelB(null);
  };

  // 投手起用選択ハンドラ（即入替せず、A→Bへ比較セット。先発・リリーフ全役割対応）
  const pitcherPlayerA = pitchSelA ? game.players[pitchSelA.playerId] ?? null : null;
  const pitcherPlayerB = pitchSelB ? game.players[pitchSelB.playerId] ?? null : null;

  const getPitcherCurrentRole = (playerId: string): PitcherUsageRole => {
    if (userTeam.rotation.includes(playerId)) return 'ROTATION';
    if (userTeam.relieverRoles.closerId === playerId) return 'CLOSER';
    if (userTeam.relieverRoles.setupIds.includes(playerId)) return 'SETUP';
    return 'MIDDLE';
  };

  const handleSelectPitcherTarget = (target: PitcherSelection) => {
    if (!pitchSelA) {
      setPitchSelA(target);
      return;
    }
    if (pitchSelA.playerId === target.playerId) {
      setPitchSelA(null);
      setPitchSelB(null);
      return;
    }
    if (pitchSelB?.playerId === target.playerId) {
      setPitchSelB(null);
      return;
    }
    setPitchSelB(target);
  };

  const canConfirmPitcherSwap = Boolean(
    pitcherPlayerA &&
      pitcherPlayerB &&
      pitcherPlayerA.id !== pitcherPlayerB.id &&
      pitcherPlayerA.rosterStatus === 'ICHI_GUN' &&
      pitcherPlayerB.rosterStatus === 'ICHI_GUN',
  );

  const isSameRolePitcherSwap = Boolean(
    pitchSelA && pitchSelB && pitchSelA.role === pitchSelB.role,
  );

  const handleConfirmPitcherSwap = async () => {
    if (!pitcherPlayerA || !pitcherPlayerB || !canConfirmPitcherSwap) return;
    const res = await swapPitcherUsage(pitcherPlayerA.id, pitcherPlayerB.id);
    if (res.ok) {
      const nameA = getShortPlayerName(pitcherPlayerA.name, pitcherPlayerA.isForeign);
      const nameB = getShortPlayerName(pitcherPlayerB.name, pitcherPlayerB.isForeign);
      showToast(
        pitchSelA?.role === 'ROTATION' && pitchSelB?.role === 'ROTATION'
          ? `先発ローテ順を入替（${nameA} ⇄ ${nameB}）`
          : `投手起用を入替（${nameA} ⇄ ${nameB}）`,
      );
      setPitchSelA(null);
      setPitchSelB(null);
    } else if (res.reason) {
      showToast(res.reason);
    }
  };

  const handleAssignPitcherARole = async (targetRole: PitcherUsageRole) => {
    if (!pitcherPlayerA) return;
    const res = await assignPitcherRole(pitcherPlayerA.id, targetRole);
    if (res.ok) {
      const nameA = getShortPlayerName(pitcherPlayerA.name, pitcherPlayerA.isForeign);
      showToast(`${nameA}を「${PITCHER_ROLE_LABELS[targetRole]}」へ変更しました`);
      setPitchSelA(null);
      setPitchSelB(null);
    } else if (res.reason) {
      showToast(res.reason);
    }
  };

  const handleSwitchCategory = (nextCat: CategoryTab) => {
    setCategory(nextCat);
    setSortKey('OVR');
    setSelectedPlayerId(null);
  };

  // =========================================================================
  // パワプロ風「1・2軍」タブ用データ集計・操作ハンドラ
  // =========================================================================
  const ichiGunPitchersAll = allTeamPlayers.filter(
    (p) => p.primaryPosition === 'P' && p.rosterStatus === 'ICHI_GUN',
  );
  const niGunPitchers = allTeamPlayers
    .filter((p) => p.primaryPosition === 'P' && p.rosterStatus === 'NI_GUN')
    .sort((a, b) => calcPlayerOverall(b) - calcPlayerOverall(a));

  const posSortOrder: Record<Position, number> = {
    P: 0,
    C: 1,
    '1B': 2,
    '2B': 3,
    '3B': 4,
    SS: 5,
    LF: 6,
    CF: 6,
    RF: 6,
  };
  const ichiGunBattersOrdered = allTeamPlayers
    .filter((p) => p.primaryPosition !== 'P' && p.rosterStatus === 'ICHI_GUN')
    .sort(
      (a, b) =>
        posSortOrder[a.primaryPosition] - posSortOrder[b.primaryPosition] ||
        calcPlayerOverall(b) - calcPlayerOverall(a),
    );
  const niGunBatters = allTeamPlayers
    .filter((p) => p.primaryPosition !== 'P' && p.rosterStatus === 'NI_GUN')
    .sort((a, b) => calcPlayerOverall(b) - calcPlayerOverall(a));

  const starterIdSet = new Set(
    [...userTeam.lineupNoDH, ...userTeam.lineupDH]
      .filter((s) => s.position !== 'P')
      .map((s) => s.playerId),
  );

  // 1軍投手をパワプロ式に 先発 / 中継ぎ / 抑え へ分類（未割当の1軍投手も取りこぼさず中継ぎへ表示）
  const ichiStarterPitchers = userTeam.rotation
    .map((id) => game.players[id])
    .filter((p): p is Player => Boolean(p && p.rosterStatus === 'ICHI_GUN' && p.primaryPosition === 'P'));
  const ichiCloserPitcher =
    userTeam.relieverRoles.closerId &&
    game.players[userTeam.relieverRoles.closerId]?.rosterStatus === 'ICHI_GUN'
      ? game.players[userTeam.relieverRoles.closerId]
      : null;
  const assignedStarterOrCloserIds = new Set<string>([
    ...ichiStarterPitchers.map((p) => p.id),
    ...(ichiCloserPitcher ? [ichiCloserPitcher.id] : []),
  ]);
  const orderedRelieverIds = [
    ...userTeam.relieverRoles.setupIds,
    ...userTeam.relieverRoles.middleIds,
  ];
  const ichiRelieverPitchers: Player[] = [];
  const seenRelieverIds = new Set<string>();
  for (const id of orderedRelieverIds) {
    const p = game.players[id];
    if (
      p &&
      p.rosterStatus === 'ICHI_GUN' &&
      p.primaryPosition === 'P' &&
      !assignedStarterOrCloserIds.has(p.id) &&
      !seenRelieverIds.has(p.id)
    ) {
      seenRelieverIds.add(p.id);
      ichiRelieverPitchers.push(p);
    }
  }
  for (const p of ichiGunPitchersAll) {
    if (!assignedStarterOrCloserIds.has(p.id) && !seenRelieverIds.has(p.id)) {
      seenRelieverIds.add(p.id);
      ichiRelieverPitchers.push(p);
    }
  }

  const openIchiGunSlots = Math.max(0, 31 - ichiGunCount);

  const rosterIchiPlayer = (() => {
    if (!rosterSelIchiId) return null;
    const p = game.players[rosterSelIchiId];
    if (!p || p.rosterStatus !== 'ICHI_GUN') return null;
    if (gunTabKind === 'P' ? p.primaryPosition !== 'P' : p.primaryPosition === 'P') return null;
    return p;
  })();

  const rosterNiPlayer = (() => {
    if (!rosterSelNiId) return null;
    const p = game.players[rosterSelNiId];
    if (!p || p.rosterStatus !== 'NI_GUN') return null;
    if (gunTabKind === 'P' ? p.primaryPosition !== 'P' : p.primaryPosition === 'P') return null;
    return p;
  })();

  const handleSwapIchiNi = async () => {
    if (!rosterIchiPlayer || !rosterNiPlayer) return;
    const res = await swapIchiNiGunPlayers(rosterIchiPlayer.id, rosterNiPlayer.id);
    if (res.ok) {
      showToast(
        `${getShortPlayerName(rosterNiPlayer.name, rosterNiPlayer.isForeign)}を1軍登録・${getShortPlayerName(rosterIchiPlayer.name, rosterIchiPlayer.isForeign)}を2軍降格`,
      );
      setRosterSelIchiId(null);
      setRosterSelNiId(null);
    } else if (res.reason) {
      showToast(res.reason);
    }
  };

  const handleDemoteSelected = async () => {
    if (!rosterIchiPlayer) return;
    const res = await togglePlayerRosterStatus(rosterIchiPlayer.id);
    if (res.ok) {
      showToast(`${getShortPlayerName(rosterIchiPlayer.name, rosterIchiPlayer.isForeign)}を2軍へ降格しました`);
      setRosterSelIchiId(null);
    } else if (res.reason) {
      showToast(res.reason);
    }
  };

  const handlePromoteSelected = async () => {
    if (!rosterNiPlayer) return;
    const res = await togglePlayerRosterStatus(rosterNiPlayer.id);
    if (res.ok) {
      showToast(`${getShortPlayerName(rosterNiPlayer.name, rosterNiPlayer.isForeign)}を1軍登録しました`);
      setRosterSelNiId(null);
    } else if (res.reason) {
      showToast(res.reason);
    }
  };

  const foreignStatus = getIchiGunForeignStatus(userTeam.id, game.players);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
      {/* 1行完結の超スリムヘッダー（4タブ＋おまかせを横1列に集約） */}
      <div className="flex shrink-0 items-center justify-between gap-1">
        <div className="flex items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-900 p-0.5">
          {[
            { id: 'LIST' as const, label: '能力一覧' },
            { id: 'LINEUP' as const, label: 'スタメン' },
            { id: 'PITCHING' as const, label: '投手起用' },
            { id: 'ROSTER_1_2' as const, label: '1・2軍' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setLineupSelA(null);
                setLineupSelB(null);
                setPitchSelA(null);
                setPitchSelB(null);
                setRosterSelIchiId(null);
                setRosterSelNiId(null);
              }}
              className={`h-7 rounded-md px-2 text-[11px] font-black transition sm:px-3 sm:text-xs ${
                tab === t.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 text-[10px] font-bold tabular-nums">
          <span className="hidden rounded bg-slate-900 px-2 py-1 text-slate-200 ring-1 ring-slate-800 sm:inline">
            1軍 <strong className="text-sky-300">{ichiGunCount}</strong>/31・計
            {allTeamPlayers.length}
          </span>
          <span className="hidden rounded bg-slate-900 px-2 py-1 text-slate-300 ring-1 ring-slate-800 md:inline">
            投{countByPos('P')} 捕{countByPos('C')} 内
            {countByPos(['1B', '2B', '3B', 'SS'])} 外{countByPos(['LF', 'CF', 'RF'])}
          </span>
          <button
            type="button"
            onClick={async () => {
              await autoArrangeUserTeam();
              setLineupSelA(null);
              setLineupSelB(null);
              setPitchSelA(null);
              setPitchSelB(null);
              setRosterSelIchiId(null);
              setRosterSelNiId(null);
              showToast('ベストオーダー・ローテを自動編成しました');
            }}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25 sm:h-8"
          >
            <Sparkles className="h-3 w-3" />
            おまかせ
          </button>
        </div>
      </div>

      {/* ========================================================================
          タブ1: パワプロ式「能力一覧・練習」（画面全体スクロール無し・表内のみスクロール）
         ======================================================================== */}
      {tab === 'LIST' && (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          {activePlayer && (
            <section className="shrink-0 rounded-xl border-2 border-sky-500/50 bg-slate-900/95 p-2 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-1.5">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <PlayerNamePlate
                    player={activePlayer}
                    label={activePlayer.name}
                    className="rounded-md px-2 py-0.5 text-xs sm:text-sm"
                    leading={
                      <span className="rounded bg-slate-950/55 px-1 text-[10px] font-black text-white">
                        {isOutfieldPosition(activePlayer.primaryPosition)
                          ? '外'
                          : POSITION_LABELS[activePlayer.primaryPosition]}
                      </span>
                    }
                  />
                  <ConditionFaceIcon condition={activePlayer.condition} size={18} />
                  {activePlayer.isForeign && <ForeignSlotBadge compact />}
                  <span className="text-[11px] font-bold text-slate-300 tabular-nums">
                    {activePlayer.rosterStatus === 'ICHI_GUN' ? '1軍' : '2軍'}・{activePlayer.age}歳・
                    {activePlayer.throwHand === 'R' ? '右' : '左'}
                    {activePlayer.batHand === 'R' ? '右' : activePlayer.batHand === 'L' ? '左' : '両'}
                    ・疲{activePlayer.fatigue}%
                  </span>
                  <AbilityTypeBadge player={activePlayer} compact />
                  <GrowthPhaseBadge player={activePlayer} showType showArrows compact />
                  {activePlayer.injuryDays > 0 && (
                    <span className="rounded bg-red-500/25 px-1.5 py-0.5 text-[10px] font-black text-red-300">
                      負傷{activePlayer.injuryDays}日
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setQuickTrainPlayerId(activePlayer.id)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-fuchsia-400/50 bg-fuchsia-950/60 px-2 text-[11px] font-bold text-fuchsia-200 hover:bg-fuchsia-900/60"
                  >
                    <span>練習: {getPlayerShortTrainingBadge(activePlayer)}</span>
                    <ChevronDown className="h-3 w-3 opacity-80" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openPlayerModal(activePlayer.id)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-sky-500 px-2.5 text-[11px] font-black text-slate-950 hover:bg-sky-400"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    詳細
                  </button>
                </div>
              </div>

              <div className="mt-1.5">
                {activePlayer.primaryPosition === 'P' && activePlayer.pitcher ? (
                  <PitcherAbilitySummary player={activePlayer} tileBg="bg-slate-950/80" />
                ) : (
                  <div className="flex items-center gap-2">
                    <div className="grid flex-1 grid-cols-7 gap-1 text-center">
                      <div className="rounded bg-slate-950/80 px-0.5 py-0.5">
                        <div className="text-[9px] text-slate-400">弾道</div>
                        <div className="flex justify-center">
                          <TrajectoryArrow level={activePlayer.batter.trajectory} />
                        </div>
                      </div>
                      {[
                        { label: 'ミート', val: activePlayer.batter.contact },
                        { label: 'パワー', val: activePlayer.batter.power },
                        { label: '走力', val: activePlayer.batter.speed },
                        { label: '肩力', val: activePlayer.batter.arm },
                        { label: '守備', val: activePlayer.batter.fielding },
                        { label: '捕球', val: activePlayer.batter.catching },
                      ].map((s) => (
                        <div key={s.label} className="rounded bg-slate-950/80 px-0.5 py-0.5">
                          <div className="text-[9px] text-slate-400">{s.label}</div>
                          <PowerproRankValue value={s.val} compact />
                        </div>
                      ))}
                    </div>
                    <div className="hidden sm:block">
                      <FieldingPositionMap player={activePlayer} size="sm" />
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 区分タブ ＋ 1/2軍 ＋ ソート ＋ 一括練習 */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-1">
            <div className="flex flex-wrap gap-1">
              {[
                { id: 'P' as const, label: '投手', activeCls: 'bg-rose-600 text-white' },
                { id: 'BATTER_ALL' as const, label: '野手', activeCls: 'bg-blue-600 text-white' },
                { id: 'C' as const, label: '捕手', activeCls: 'bg-sky-500 text-slate-950' },
                { id: 'IF' as const, label: '内野', activeCls: 'bg-amber-500 text-slate-950' },
                { id: 'OF' as const, label: '外野', activeCls: 'bg-emerald-500 text-slate-950' },
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSwitchCategory(c.id)}
                  className={`min-h-[28px] rounded-t-lg px-2.5 py-0.5 text-xs font-black transition ${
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
              <div className="flex rounded-lg bg-slate-900 p-0.5 ring-1 ring-slate-800">
                {(
                  [
                    ['ALL', '全'],
                    ['ICHI_GUN', '1軍'],
                    ['NI_GUN', '2軍'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setGunFilter(val)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                      gunFilter === val ? 'bg-slate-700 text-white' : 'text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-1.5 py-0.5">
                <ArrowUpDown className="h-3 w-3 text-slate-400" />
                <select
                  aria-label="並び替え"
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as SortKey)}
                  className="bg-transparent text-[11px] font-bold text-slate-200 focus:outline-none"
                >
                  <option value="OVR" className="bg-slate-900">
                    総合順
                  </option>
                  {isPitcherList ? (
                    <>
                      <option value="VELOCITY" className="bg-slate-900">
                        球速順
                      </option>
                      <option value="CONTROL" className="bg-slate-900">
                        コン順
                      </option>
                      <option value="STAMINA" className="bg-slate-900">
                        スタ順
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
                  <option value="CONDITION" className="bg-slate-900">
                    調子順
                  </option>
                  <option value="AGE" className="bg-slate-900">
                    若い順
                  </option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => {
                  setBulkScope('CURRENT');
                  setBulkFocus('AUTO_SMART');
                  setBulkModalOpen(true);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-fuchsia-400/50 bg-fuchsia-500/20 px-2 text-[11px] font-black text-fuchsia-200 hover:bg-fuchsia-500/30"
              >
                <ListChecks className="h-3.5 w-3.5" />
                一括練習
              </button>
            </div>
          </div>

          {/* 残りビューポート高さを100%専有する単一スクロール表（二重スクロール完全排除） */}
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border-2 border-slate-700/90 bg-slate-900/90 shadow-lg">
            <div className="min-h-0 flex-1 divide-y divide-slate-800/70 overflow-y-auto overscroll-contain">
              {/* 固定ヘッダー行（データ行と完全同一のグリッド＆コンテナ幅） */}
              {isPitcherList ? (
                <div
                  className={`sticky top-0 z-10 items-center border-b border-slate-700 bg-slate-950/95 py-1.5 text-center text-[10px] font-bold text-slate-400 backdrop-blur ${PITCHER_LIST_GRID}`}
                >
                  <span>軍</span>
                  <span className="pl-1 text-left">名前</span>
                  <span>調</span>
                  <span className="hidden sm:inline">投打</span>
                  <span>球速</span>
                  <span>コ</span>
                  <span>ス</span>
                  <span className="text-sky-400">←</span>
                  <span className="text-sky-400">↙</span>
                  <span className="text-sky-400">↓</span>
                  <span className="text-sky-400">↘</span>
                  <span className="text-sky-400">→</span>
                  <span>練習(タップ)</span>
                </div>
              ) : (
                <div
                  className={`sticky top-0 z-10 items-center border-b border-slate-700 bg-slate-950/95 py-1.5 text-center text-[10px] font-bold text-slate-400 backdrop-blur ${BATTER_LIST_GRID}`}
                >
                  <span>軍</span>
                  <span className="pl-1 text-left">名前</span>
                  <span>調</span>
                  <span className="hidden sm:inline">投打</span>
                  <span>弾</span>
                  <span>ミ</span>
                  <span>パ</span>
                  <span>走</span>
                  <span>肩</span>
                  <span>守</span>
                  <span>捕</span>
                  <span>練習(タップ)</span>
                </div>
              )}

              {listPlayers.map((p) => {
                const shortName = getShortPlayerName(p.name, p.isForeign);
                const isSelected = activePlayer?.id === p.id;
                const handStr = `${p.throwHand === 'R' ? '右' : '左'}${
                  p.batHand === 'R' ? '右' : p.batHand === 'L' ? '左' : '両'
                }`;

                if (isPitcherList && p.pitcher) {
                  const dirs = getDirectionalPitchLevels(p.pitcher.pitches, p.throwHand);
                  return (
                    <div
                      key={p.id}
                      onClick={() => setSelectedPlayerId(p.id)}
                      onDoubleClick={() => openPlayerModal(p.id)}
                      className={`cursor-pointer items-center py-1 text-center tabular-nums transition ${PITCHER_LIST_GRID} ${
                        isSelected
                          ? 'bg-sky-500/20 ring-1 ring-inset ring-amber-400/90'
                          : 'hover:bg-slate-800/60'
                      }`}
                    >
                      <span
                        className={`text-[11px] font-black sm:text-xs ${
                          p.rosterStatus === 'ICHI_GUN' ? 'text-sky-300' : 'text-slate-500'
                        }`}
                      >
                        {p.rosterStatus === 'ICHI_GUN' ? '1' : '2'}
                      </span>

                      <PlayerNamePlate
                        player={p}
                        label={shortName}
                        className="px-1 text-[11px] sm:px-1.5 sm:text-xs"
                        trailing={
                          p.injuryDays > 0 ? (
                            <span className="shrink-0 rounded bg-red-600 px-0.5 text-[8px] font-black text-white">
                              傷
                            </span>
                          ) : undefined
                        }
                      />

                      <div className="flex justify-center">
                        <ConditionFaceIcon condition={p.condition} size={16} />
                      </div>

                      <span className="hidden text-[10px] font-bold text-slate-300 sm:inline">
                        {handStr}
                      </span>

                      <span className="text-[11px] font-black text-white sm:text-xs">
                        {p.pitcher.velocity}
                      </span>
                      <PowerproRankLetter value={p.pitcher.control} />
                      <PowerproRankLetter value={p.pitcher.stamina} />

                      {/* 全画面共通：パワプロ式5方向変化量列（← ↙ ↓ ↘ →） */}
                      <span className="text-[11px] font-black text-sky-200 sm:text-xs">
                        {dirs.left.join('') || ''}
                      </span>
                      <span className="text-[11px] font-black text-sky-200 sm:text-xs">
                        {dirs.downLeft.join('') || ''}
                      </span>
                      <span className="text-[11px] font-black text-sky-200 sm:text-xs">
                        {dirs.down.join('') || ''}
                      </span>
                      <span className="text-[11px] font-black text-sky-200 sm:text-xs">
                        {dirs.downRight.join('') || ''}
                      </span>
                      <span className="text-[11px] font-black text-sky-200 sm:text-xs">
                        {dirs.right.join('') || ''}
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedPlayerId(p.id);
                          setQuickTrainPlayerId(p.id);
                        }}
                        className="inline-flex h-6 w-full items-center justify-between gap-0.5 rounded border border-fuchsia-400/50 bg-fuchsia-500/20 px-1.5 text-[10px] font-bold text-fuchsia-100 transition hover:border-fuchsia-300 hover:bg-fuchsia-500/35"
                      >
                        <span className="truncate">{getPlayerShortTrainingBadge(p)}</span>
                        <ChevronDown className="h-3 w-3 shrink-0 opacity-75" />
                      </button>
                    </div>
                  );
                }

                return (
                  <div
                    key={p.id}
                    onClick={() => setSelectedPlayerId(p.id)}
                    onDoubleClick={() => openPlayerModal(p.id)}
                    className={`cursor-pointer items-center py-1 text-center tabular-nums transition ${BATTER_LIST_GRID} ${
                      isSelected
                        ? 'bg-sky-500/20 ring-1 ring-inset ring-amber-400/90'
                        : 'hover:bg-slate-800/60'
                    }`}
                  >
                    <span
                      className={`text-[11px] font-black sm:text-xs ${
                        p.rosterStatus === 'ICHI_GUN' ? 'text-sky-300' : 'text-slate-500'
                      }`}
                    >
                      {p.rosterStatus === 'ICHI_GUN' ? '1' : '2'}
                    </span>

                    <PlayerNamePlate
                      player={p}
                      label={shortName}
                      className="px-1 text-[11px] sm:px-1.5 sm:text-xs"
                      trailing={
                        p.injuryDays > 0 ? (
                          <span className="shrink-0 rounded bg-red-600 px-0.5 text-[8px] font-black text-white">
                            傷
                          </span>
                        ) : undefined
                      }
                    />

                    <div className="flex justify-center">
                      <ConditionFaceIcon condition={p.condition} size={16} />
                    </div>

                    <span className="hidden text-[10px] font-bold text-slate-300 sm:inline">
                      {handStr}
                    </span>

                    <span className="text-xs font-black text-amber-300">{p.batter.trajectory}</span>
                    <PowerproRankLetter value={p.batter.contact} />
                    <PowerproRankLetter value={p.batter.power} />
                    <PowerproRankLetter value={p.batter.speed} />
                    <PowerproRankLetter value={p.batter.arm} />
                    <PowerproRankLetter value={p.batter.fielding} />
                    <PowerproRankLetter value={p.batter.catching} />

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPlayerId(p.id);
                        setQuickTrainPlayerId(p.id);
                      }}
                      className="inline-flex h-6 w-full items-center justify-between gap-0.5 rounded border border-fuchsia-400/50 bg-fuchsia-500/20 px-1.5 text-[10px] font-bold text-fuchsia-100 transition hover:border-fuchsia-300 hover:bg-fuchsia-500/35"
                    >
                      <span className="truncate">{getPlayerShortTrainingBadge(p)}</span>
                      <ChevronDown className="h-3 w-3 shrink-0 opacity-75" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* ========================================================================
          タブ2: スタメン（上部比較固定・1画面完結2ペイン）
         ======================================================================== */}
      {tab === 'LINEUP' && (
        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden">
          {/* 上部：横並び2カード能力比較（常時固定） */}
          <div className="grid shrink-0 grid-cols-2 gap-1.5">
            <BatterCompareCard
              player={lineupPlayerA}
              slotLabel="A"
              accent="amber"
              emptyHint="1人目をタップ"
              onOpenDetail={openPlayerModal}
            />
            <BatterCompareCard
              player={lineupPlayerB}
              slotLabel="B"
              accent="sky"
              emptyHint={lineupPlayerA ? '2人目で比較・入替' : '2人目で左右比較'}
              onOpenDetail={openPlayerModal}
            />
          </div>

          {/* 1行極スリム操作バー（常時固定） */}
          <div className="flex shrink-0 items-center justify-between gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 px-2 py-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex shrink-0 rounded bg-slate-950 p-0.5 ring-1 ring-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setUseDHView(false);
                    setLineupSelA(null);
                    setLineupSelB(null);
                  }}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    !useDHView ? 'bg-slate-700 text-white' : 'text-slate-400'
                  }`}
                >
                  DH無
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUseDHView(true);
                    setLineupSelA(null);
                    setLineupSelB(null);
                  }}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    useDHView ? 'bg-slate-700 text-white' : 'text-slate-400'
                  }`}
                >
                  DH有
                </button>
              </div>
              <span className="truncate text-[10px] text-slate-400">
                {!lineupSelA
                  ? '2人タップで比較・入替'
                  : !lineupSelB
                    ? '2人目をタップ'
                    : canConfirmLineupSwap
                      ? '入替準備OK'
                      : '比較中'}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {(lineupSelA || lineupSelB) && (
                <button
                  type="button"
                  onClick={() => {
                    setLineupSelA(null);
                    setLineupSelB(null);
                  }}
                  className="inline-flex h-7 items-center gap-0.5 rounded-md border border-slate-700 bg-slate-800 px-1.5 text-[10px] font-bold text-slate-300 hover:text-white"
                >
                  <X className="h-3 w-3" />
                  解除
                </button>
              )}
              {canConfirmPositionSwap && (
                <button
                  type="button"
                  onClick={handleConfirmPositionSwap}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-sky-500 px-2 text-[11px] font-black text-slate-950 shadow transition hover:bg-sky-400"
                >
                  <Repeat className="h-3 w-3" />
                  守備入替
                </button>
              )}
              <button
                type="button"
                disabled={!canConfirmLineupSwap}
                onClick={handleConfirmLineupSwap}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-500 px-2 text-[11px] font-black text-slate-950 shadow transition hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
              >
                <ArrowLeftRight className="h-3 w-3" />
                {canConfirmPositionSwap ? '打順入替' : '選手交代'}
              </button>
            </div>
          </div>

          {/* スマホでも左右2ペイン横並び：左＝スタメン1〜9、右＝控え（1画面収容・上部比較は絶対固定） */}
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.22fr)_minmax(0,1fr)] gap-1.5 overflow-hidden">
            <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/90 p-1.5">
              <div className="mb-1 shrink-0 rounded bg-blue-600/35 px-2 py-0.5 text-center text-[10px] font-black text-blue-100">
                スターティングオーダー
              </div>
              <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain">
                {lineup.map((slot, idx) => {
                  const p = game.players[slot.playerId];
                  if (!p) return null;
                  const st = getPositionPlateStyle(slot.position);
                  const shortName = getShortPlayerName(p.name, p.isForeign);
                  const isA = lineupSelA?.playerId === p.id;
                  const isB = lineupSelB?.playerId === p.id;
                  const hasPosFit = getEffectivePositionFit(p, slot.position) > 0;
                  return (
                    <button
                      key={`${slot.order}_${slot.playerId}`}
                      type="button"
                      onClick={() =>
                        handleSelectLineupTarget({
                          source: 'ORDER',
                          orderIdx: idx,
                          playerId: p.id,
                        })
                      }
                      className={`grid w-full grid-cols-[13px_16px_minmax(0,1fr)_20px] items-center gap-1 rounded-md border px-1 py-0.5 text-left transition ${
                        isA
                          ? 'border-amber-400 bg-amber-500/20 ring-1 ring-amber-400'
                          : isB
                            ? 'border-sky-400 bg-sky-500/20 ring-1 ring-sky-400'
                            : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                      }`}
                    >
                      <span className="text-center text-[11px] font-black text-sky-300 tabular-nums">
                        {slot.order}
                      </span>
                      <span className="flex justify-center">
                        <PowerproRankLetter value={calcPlayerOverall(p)} />
                      </span>
                      <PlayerNamePlate
                        player={p}
                        label={shortName}
                        className="px-1 py-[1px] text-[11px]"
                        trailing={<ConditionFaceIcon condition={p.condition} size={13} />}
                      />
                      <span
                        title={hasPosFit ? '守備適性あり' : '守備適性なし（サブ適性外）'}
                        className={`inline-flex h-[18px] w-[18px] items-center justify-center rounded text-[9px] font-black ${
                          hasPosFit
                            ? st.badgeBg
                            : 'bg-slate-800 text-red-300 ring-1 ring-red-500/80'
                        }`}
                      >
                        {POSITION_LABELS[slot.position]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/90 p-1.5">
              <div className="mb-1 shrink-0 rounded bg-slate-700/70 px-2 py-0.5 text-center text-[10px] font-black text-slate-100">
                控え（{benchBatters.length}）
              </div>
              <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain pr-0.5">
                {benchBatters.map((p) => {
                  const st = getPositionPlateStyle(p.primaryPosition);
                  const shortName = getShortPlayerName(p.name, p.isForeign);
                  const isA = lineupSelA?.playerId === p.id;
                  const isB = lineupSelB?.playerId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        handleSelectLineupTarget({ source: 'BENCH', playerId: p.id })
                      }
                      className={`grid w-full grid-cols-[16px_minmax(0,1fr)_18px] items-center gap-1 rounded-md border px-1 py-0.5 text-left transition ${
                        isA
                          ? 'border-amber-400 bg-amber-500/20 ring-1 ring-amber-400'
                          : isB
                            ? 'border-sky-400 bg-sky-500/20 ring-1 ring-sky-400'
                            : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                      }`}
                    >
                      <span className="flex justify-center">
                        <PowerproRankLetter value={calcPlayerOverall(p)} />
                      </span>
                      <PlayerNamePlate
                        player={p}
                        label={shortName}
                        className="px-1 py-[1px] text-[11px]"
                        trailing={<ConditionFaceIcon condition={p.condition} size={13} />}
                      />
                      <span
                        className={`inline-flex h-[18px] w-[18px] items-center justify-center rounded text-[9px] font-black ${st.badgeBg}`}
                      >
                        {isOutfieldPosition(p.primaryPosition)
                          ? '外'
                          : POSITION_LABELS[p.primaryPosition]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ========================================================================
          タブ3: 投手起用（上部2カード常時固定 ＋ 左右2ペイン1画面収容・画面スクロール無し）
         ======================================================================== */}
      {tab === 'PITCHING' && (
        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden">
          {/* 上部：横並び2カード比較（常時固定・スクロールで消えない） */}
          <div className="grid shrink-0 grid-cols-2 gap-1.5">
            <PitcherCompareCard
              player={pitcherPlayerA}
              slotLabel="A"
              accent="amber"
              emptyHint="1人目をタップ"
              onOpenDetail={openPlayerModal}
            />
            <PitcherCompareCard
              player={pitcherPlayerB}
              slotLabel="B"
              accent="sky"
              emptyHint={pitcherPlayerA ? '2人目で比較・入替' : '2人目で左右比較'}
              onOpenDetail={openPlayerModal}
            />
          </div>

          {/* 操作バー（常時固定・超スリム2行：1行目＝2名入替 / 2行目＝Aの役割変更） */}
          <div className="shrink-0 space-y-0.5 rounded-lg border border-slate-800 bg-slate-900/90 px-2 py-1">
            <div className="flex items-center justify-between gap-1.5">
              <div className="truncate text-[10px] text-slate-400">
                {!pitcherPlayerA
                  ? '2名タップで起用入替 / 1名選択で役割変更'
                  : !pitcherPlayerB
                    ? `${getShortPlayerName(pitcherPlayerA.name, pitcherPlayerA.isForeign)}を選択中（2人目で入替／下で役割変更）`
                    : `${PITCHER_ROLE_LABELS[getPitcherCurrentRole(pitcherPlayerA.id)]} ⇄ ${PITCHER_ROLE_LABELS[getPitcherCurrentRole(pitcherPlayerB.id)]} 入替OK`}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {(pitchSelA || pitchSelB) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPitchSelA(null);
                      setPitchSelB(null);
                    }}
                    className="inline-flex h-6 items-center gap-0.5 rounded-md border border-slate-700 bg-slate-800 px-1.5 text-[10px] font-bold text-slate-300 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                    解除
                  </button>
                )}
                <button
                  type="button"
                  disabled={!canConfirmPitcherSwap}
                  onClick={handleConfirmPitcherSwap}
                  className="inline-flex h-6 items-center gap-1 rounded-md bg-emerald-500 px-2 text-[10px] font-black text-slate-950 shadow transition hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  {isSameRolePitcherSwap ? '登板順を入替' : '起用を入替'}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1 border-t border-slate-800/80 pt-0.5">
              <span className="shrink-0 text-[9px] font-bold text-slate-400">
                {pitcherPlayerA
                  ? `${getShortPlayerName(pitcherPlayerA.name, pitcherPlayerA.isForeign)}の役割:`
                  : '役割変更:'}
              </span>
              <div className="grid flex-1 grid-cols-4 gap-1">
                {(
                  [
                    { id: 'ROTATION' as const, label: '先発', activeCls: 'border-rose-400 bg-rose-500/30 text-rose-100' },
                    { id: 'SETUP' as const, label: '勝ち継投', activeCls: 'border-sky-400 bg-sky-500/30 text-sky-100' },
                    { id: 'MIDDLE' as const, label: '中継ぎ', activeCls: 'border-slate-400 bg-slate-600/50 text-white' },
                    { id: 'CLOSER' as const, label: '抑え', activeCls: 'border-amber-400 bg-amber-500/30 text-amber-100' },
                  ] as const
                ).map((r) => {
                  const currentRole = pitcherPlayerA
                    ? getPitcherCurrentRole(pitcherPlayerA.id)
                    : null;
                  const isCurrent = currentRole === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      disabled={!pitcherPlayerA || isCurrent}
                      onClick={() => handleAssignPitcherARole(r.id)}
                      className={`h-[22px] rounded border text-[10px] font-black transition ${
                        isCurrent
                          ? r.activeCls
                          : pitcherPlayerA
                            ? 'border-slate-700 bg-slate-950/80 text-slate-200 hover:border-emerald-400 hover:text-white'
                            : 'border-slate-800 bg-slate-950/50 text-slate-600'
                      }`}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 投手起用リスト：スマホでも左右2ペイン（左＝先発＋抑え / 右＝勝ち継投＋中継ぎ）で1画面に収容 */}
          {(() => {
            const setupPlayers = userTeam.relieverRoles.setupIds
              .map((id) => game.players[id])
              .filter(
                (p): p is Player =>
                  Boolean(p && p.pitcher && p.rosterStatus === 'ICHI_GUN' && p.primaryPosition === 'P'),
              );
            const setupIdSet = new Set(setupPlayers.map((p) => p.id));
            const middlePlayers = ichiRelieverPitchers.filter((p) => !setupIdSet.has(p.id));
            const closerPlayers = ichiCloserPitcher ? [ichiCloserPitcher] : [];

            const renderPitcherGroup = (group: {
              role: PitcherUsageRole;
              title: string;
              headerCls: string;
              cardCls: string;
              players: Player[];
              showOrder?: boolean;
            }) => (
              <div key={group.role} className="space-y-0.5">
                <div
                  className={`flex items-center justify-between rounded px-1.5 py-[2px] text-[10px] font-black ${group.headerCls}`}
                >
                  <span>{group.title}</span>
                </div>
                <div className="space-y-0.5">
                  {group.players.map((p, idx) => {
                    const pid = p.id;
                    const shortName = getShortPlayerName(p.name, p.isForeign);
                    const isA = pitchSelA?.playerId === pid;
                    const isB = pitchSelB?.playerId === pid;
                    const isNext =
                      group.showOrder &&
                      idx === userTeam.rotationIndex % Math.max(1, group.players.length);
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() =>
                          handleSelectPitcherTarget({ role: group.role, playerId: pid })
                        }
                        className={`grid w-full items-center gap-1 rounded-md border px-1 py-[2px] text-left transition ${
                          group.showOrder
                            ? 'grid-cols-[13px_15px_minmax(0,1fr)_15px]'
                            : 'grid-cols-[15px_minmax(0,1fr)_15px]'
                        } ${
                          isA
                            ? 'border-amber-400 bg-amber-500/20 ring-1 ring-amber-400'
                            : isB
                              ? 'border-sky-400 bg-sky-500/20 ring-1 ring-sky-400'
                              : group.cardCls
                        }`}
                      >
                        {group.showOrder && (
                          <span className="text-center text-[10px] font-black text-rose-300 tabular-nums">
                            {isNext ? '次' : idx + 1}
                          </span>
                        )}
                        <span className="flex justify-center">
                          <PowerproRankLetter value={calcPlayerOverall(p)} />
                        </span>
                        <PlayerNamePlate
                          player={p}
                          label={shortName}
                          className="px-1 py-[1px] text-[11px] leading-tight"
                        />
                        <span className="flex justify-center">
                          <ConditionFaceIcon condition={p.condition} size={14} />
                        </span>
                      </button>
                    );
                  })}
                  {group.players.length === 0 && (
                    <button
                      type="button"
                      disabled={!pitcherPlayerA}
                      onClick={() => handleAssignPitcherARole(group.role)}
                      className="w-full rounded-md border border-dashed border-emerald-500/45 bg-emerald-500/5 py-1 text-center text-[10px] font-bold text-emerald-300 transition hover:bg-emerald-500/15 disabled:border-slate-800 disabled:bg-transparent disabled:text-slate-500"
                    >
                      {pitcherPlayerA
                        ? `あき（${getShortPlayerName(pitcherPlayerA.name, pitcherPlayerA.isForeign)}を配置）`
                        : 'あき'}
                    </button>
                  )}
                </div>
              </div>
            );

            return (
              <div className="grid min-h-0 flex-1 grid-cols-2 gap-1.5 overflow-hidden">
                {/* 左ペイン：先発ローテーション ＋ 抑え */}
                <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/90 p-1.5">
                  <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain">
                    {renderPitcherGroup({
                      role: 'ROTATION',
                      title: `先発ローテ（${ichiStarterPitchers.length}）`,
                      headerCls: 'bg-rose-600/35 text-rose-100',
                      cardCls: 'border-rose-500/35 bg-rose-500/10 hover:border-rose-400/70',
                      players: ichiStarterPitchers,
                      showOrder: true,
                    })}
                    {renderPitcherGroup({
                      role: 'CLOSER',
                      title: `抑え（${closerPlayers.length}）`,
                      headerCls: 'bg-amber-600/35 text-amber-100',
                      cardCls: 'border-amber-500/35 bg-amber-500/10 hover:border-amber-400/70',
                      players: closerPlayers,
                    })}
                  </div>
                </section>

                {/* 右ペイン：勝ち継投 ＋ 中継ぎ・ビハインド */}
                <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/90 p-1.5">
                  <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain">
                    {renderPitcherGroup({
                      role: 'SETUP',
                      title: `勝ち継投（${setupPlayers.length}）`,
                      headerCls: 'bg-sky-600/35 text-sky-100',
                      cardCls: 'border-sky-500/35 bg-sky-500/10 hover:border-sky-400/70',
                      players: setupPlayers,
                    })}
                    {renderPitcherGroup({
                      role: 'MIDDLE',
                      title: `中継ぎ・ビハインド（${middlePlayers.length}）`,
                      headerCls: 'bg-slate-700/70 text-slate-100',
                      cardCls: 'border-slate-700 bg-slate-950/70 hover:border-slate-500',
                      players: middlePlayers,
                    })}
                  </div>
                </section>
              </div>
            );
          })()}
        </div>
      )}

      {/* ========================================================================
          タブ4: パワプロ風「1・2軍登録」（左＝1軍 / 右＝2軍 並置・能力比較・直接入替）
         ======================================================================== */}
      {tab === 'ROSTER_1_2' && (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          {/* 上部：横並び2カード能力比較（左＝選択中1軍 / 右＝選択中2軍、完全固定高さ） */}
          <div className="grid shrink-0 grid-cols-2 gap-1.5">
            {gunTabKind === 'P' ? (
              <>
                <PitcherCompareCard
                  player={rosterIchiPlayer}
                  slotLabel="1軍"
                  accent="amber"
                  emptyHint="左の1軍投手をタップ"
                  onOpenDetail={openPlayerModal}
                />
                <PitcherCompareCard
                  player={rosterNiPlayer}
                  slotLabel="2軍"
                  accent="sky"
                  emptyHint="右の2軍投手をタップ"
                  onOpenDetail={openPlayerModal}
                />
              </>
            ) : (
              <>
                <BatterCompareCard
                  player={rosterIchiPlayer}
                  slotLabel="1軍"
                  accent="amber"
                  emptyHint="左の1軍野手をタップ"
                  onOpenDetail={openPlayerModal}
                />
                <BatterCompareCard
                  player={rosterNiPlayer}
                  slotLabel="2軍"
                  accent="sky"
                  emptyHint="右の2軍野手をタップ"
                  onOpenDetail={openPlayerModal}
                />
              </>
            )}
          </div>

          {/* 中段：1行コンパクト操作バー（投/野切替 ＋ 1軍枠数 ＋ 入替/昇格/降格） */}
          <div className="flex shrink-0 items-center justify-between gap-1 rounded-lg border border-slate-800 bg-slate-900/90 px-2 py-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <div className="flex shrink-0 rounded bg-slate-950 p-0.5 ring-1 ring-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setGunTabKind('P');
                    setRosterSelIchiId(null);
                    setRosterSelNiId(null);
                  }}
                  className={`rounded px-2 py-0.5 text-[10px] font-black transition ${
                    gunTabKind === 'P' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  投手({ichiGunPitchersAll.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGunTabKind('B');
                    setRosterSelIchiId(null);
                    setRosterSelNiId(null);
                  }}
                  className={`rounded px-2 py-0.5 text-[10px] font-black transition ${
                    gunTabKind === 'B' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  野手({ichiGunBattersOrdered.length})
                </button>
              </div>
              <span className="truncate text-[10px] font-bold tabular-nums text-slate-300">
                1軍 <strong className="text-sky-300">{ichiGunCount}</strong>/31
                {openIchiGunSlots > 0 && (
                  <span className="ml-1 text-emerald-300">(空{openIchiGunSlots})</span>
                )}
              </span>
              <span
                title="NPBルール準拠：1軍外国人枠は最大4名（投手最大3・野手最大3）"
                className={`rounded border px-1.5 py-0.5 text-[9px] font-black tabular-nums ${
                  foreignStatus.total >= MAX_ICHI_GUN_FOREIGN_TOTAL
                    ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                助 投{foreignStatus.pitchers}/{MAX_ICHI_GUN_FOREIGN_BY_ROLE} 野
                {foreignStatus.batters}/{MAX_ICHI_GUN_FOREIGN_BY_ROLE} ({foreignStatus.total}/
                {MAX_ICHI_GUN_FOREIGN_TOTAL})
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {(rosterIchiPlayer || rosterNiPlayer) && (
                <button
                  type="button"
                  onClick={() => {
                    setRosterSelIchiId(null);
                    setRosterSelNiId(null);
                  }}
                  className="inline-flex h-7 items-center gap-0.5 rounded-md border border-slate-700 bg-slate-800 px-1.5 text-[10px] font-bold text-slate-300 hover:text-white"
                >
                  <X className="h-3 w-3" />
                  解除
                </button>
              )}

              {rosterIchiPlayer && rosterNiPlayer ? (
                <button
                  type="button"
                  disabled={rosterNiPlayer.injuryDays > 0}
                  onClick={handleSwapIchiNi}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-500 px-2 text-[11px] font-black text-slate-950 shadow transition hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  {rosterNiPlayer.injuryDays > 0 ? '負傷中' : '1・2軍入替'}
                </button>
              ) : rosterIchiPlayer ? (
                <button
                  type="button"
                  onClick={handleDemoteSelected}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-amber-500 px-2 text-[11px] font-black text-slate-950 shadow transition hover:bg-amber-400"
                >
                  <ArrowDown className="h-3 w-3" />
                  2軍へ降格
                </button>
              ) : rosterNiPlayer ? (
                <button
                  type="button"
                  disabled={openIchiGunSlots <= 0 || rosterNiPlayer.injuryDays > 0}
                  onClick={handlePromoteSelected}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-sky-500 px-2 text-[11px] font-black text-slate-950 shadow transition hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  <ArrowUp className="h-3 w-3" />
                  {rosterNiPlayer.injuryDays > 0
                    ? '負傷中'
                    : openIchiGunSlots <= 0
                      ? '満員(左も選択)'
                      : '1軍へ昇格'}
                </button>
              ) : (
                <span className="text-[10px] text-slate-500">左右タップで比較・入替</span>
              )}
            </div>
          </div>

          {/* 下部：パワプロ式 左右2ペイン並置（左＝1軍 / 右＝2軍、各自ペイン内スクロール） */}
          <div className="grid min-h-0 flex-1 grid-cols-2 gap-1.5 overflow-hidden">
            {/* 左ペイン：1軍 */}
            <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border-2 border-blue-500/50 bg-slate-900/95">
              <div className="flex shrink-0 items-center justify-between bg-blue-600/45 px-2 py-1 text-[11px] font-black text-blue-50">
                <span>1軍 {gunTabKind === 'P' ? '投手' : '野手'}</span>
                <span className="tabular-nums text-[10px] text-blue-200">
                  {gunTabKind === 'P' ? ichiGunPitchersAll.length : ichiGunBattersOrdered.length}名
                  {openIchiGunSlots > 0 ? ` / 空${openIchiGunSlots}` : ''}
                </span>
              </div>

              <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-1.5">
                {gunTabKind === 'P' ? (
                  <>
                    {[
                      {
                        label: '先発',
                        bandCls: 'bg-rose-600/35 text-rose-100 border-rose-500/40',
                        players: ichiStarterPitchers,
                      },
                      {
                        label: '中継ぎ',
                        bandCls: 'bg-fuchsia-600/30 text-fuchsia-100 border-fuchsia-500/40',
                        players: ichiRelieverPitchers,
                      },
                      {
                        label: '抑え',
                        bandCls: 'bg-amber-600/35 text-amber-100 border-amber-500/40',
                        players: ichiCloserPitcher ? [ichiCloserPitcher] : [],
                      },
                    ].map((group) => (
                      <div key={group.label} className="space-y-0.5">
                        <div
                          className={`flex items-center justify-between rounded border px-1.5 py-0.5 text-[10px] font-black ${group.bandCls}`}
                        >
                          <span>{group.label}</span>
                          <span className="tabular-nums opacity-85">{group.players.length}</span>
                        </div>
                        {group.players.length === 0 ? (
                          <div className="rounded border border-dashed border-slate-700/80 py-1 text-center text-[10px] font-bold text-slate-500">
                            あき
                          </div>
                        ) : (
                          group.players.map((p) => {
                            const isSel = rosterIchiPlayer?.id === p.id;
                            const shortName = getShortPlayerName(p.name, p.isForeign);
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() =>
                                  setRosterSelIchiId((prev) => (prev === p.id ? null : p.id))
                                }
                                className={`grid w-full grid-cols-[16px_minmax(0,1fr)_16px] items-center gap-1 rounded-md border px-1 py-0.5 text-left transition ${
                                  isSel
                                    ? 'border-amber-400 bg-amber-500/20 ring-1 ring-amber-400'
                                    : 'border-slate-800 bg-slate-950/75 hover:border-slate-700'
                                }`}
                              >
                                <span className="flex justify-center">
                                  <PowerproRankLetter value={calcPlayerOverall(p)} />
                                </span>
                                <PlayerNamePlate
                                  player={p}
                                  label={shortName}
                                  className="px-1 py-[1px] text-[11px]"
                                  trailing={p.isForeign ? <ForeignSlotBadge compact /> : undefined}
                                />
                                <span className="flex justify-center">
                                  <ConditionFaceIcon condition={p.condition} size={14} />
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    ))}
                  </>
                ) : (
                  <div className="space-y-0.5">
                    {ichiGunBattersOrdered.map((p) => {
                      const isSel = rosterIchiPlayer?.id === p.id;
                      const shortName = getShortPlayerName(p.name, p.isForeign);
                      const st = getPositionPlateStyle(p.primaryPosition);
                      const isStarter = starterIdSet.has(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            setRosterSelIchiId((prev) => (prev === p.id ? null : p.id))
                          }
                          className={`grid w-full grid-cols-[16px_minmax(0,1fr)_18px] items-center gap-1 rounded-md border px-1 py-0.5 text-left transition ${
                            isSel
                              ? 'border-amber-400 bg-amber-500/20 ring-1 ring-amber-400'
                              : 'border-slate-800 bg-slate-950/75 hover:border-slate-700'
                          }`}
                        >
                          <span className="flex justify-center">
                            <PowerproRankLetter value={calcPlayerOverall(p)} />
                          </span>
                          <PlayerNamePlate
                            player={p}
                            label={shortName}
                            className="px-1 py-[1px] text-[11px]"
                            trailing={
                              <span className="flex shrink-0 items-center gap-0.5">
                                {p.isForeign && <ForeignSlotBadge compact />}
                                {isStarter && (
                                  <span className="rounded bg-blue-500/80 px-0.5 text-[8px] font-black text-white">
                                    ス
                                  </span>
                                )}
                                <ConditionFaceIcon condition={p.condition} size={13} />
                              </span>
                            }
                          />
                          <span
                            className={`inline-flex h-[18px] w-[18px] items-center justify-center rounded text-[9px] font-black ${st.badgeBg}`}
                          >
                            {isOutfieldPosition(p.primaryPosition)
                              ? '外'
                              : POSITION_LABELS[p.primaryPosition]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* パワプロ風「あき」枠（2軍選手選択中にタップで即昇格可能） */}
                {openIchiGunSlots > 0 && (
                  <div className="space-y-0.5 pt-1">
                    {Array.from({ length: Math.min(openIchiGunSlots, 3) }).map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        disabled={!rosterNiPlayer || rosterNiPlayer.injuryDays > 0}
                        onClick={handlePromoteSelected}
                        className="w-full rounded-md border border-dashed border-emerald-500/45 bg-emerald-500/5 py-1 text-center text-[10px] font-black text-emerald-300/85 transition hover:bg-emerald-500/15 disabled:border-slate-700/70 disabled:bg-transparent disabled:text-slate-500"
                      >
                        {rosterNiPlayer && rosterNiPlayer.injuryDays === 0
                          ? `あき（タップで${getShortPlayerName(rosterNiPlayer.name, rosterNiPlayer.isForeign)}を登録）`
                          : 'あき'}
                      </button>
                    ))}
                    {openIchiGunSlots > 3 && (
                      <div className="text-center text-[9px] font-bold text-slate-500">
                        ほか 空き枠 {openIchiGunSlots - 3}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* 右ペイン：2軍 */}
            <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border-2 border-slate-700/90 bg-slate-900/95">
              <div className="flex shrink-0 items-center justify-between bg-slate-800 px-2 py-1 text-[11px] font-black text-slate-100">
                <span>2軍 {gunTabKind === 'P' ? '投手' : '野手'}</span>
                <span className="tabular-nums text-[10px] text-slate-400">
                  {gunTabKind === 'P' ? niGunPitchers.length : niGunBatters.length}名
                </span>
              </div>

              <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain p-1.5">
                {(gunTabKind === 'P' ? niGunPitchers : niGunBatters).map((p) => {
                  const isSel = rosterNiPlayer?.id === p.id;
                  const shortName = getShortPlayerName(p.name, p.isForeign);
                  const st = getPositionPlateStyle(p.primaryPosition);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setRosterSelNiId((prev) => (prev === p.id ? null : p.id))}
                      className={`grid w-full items-center gap-1 rounded-md border px-1 py-0.5 text-left transition ${
                        gunTabKind === 'P'
                          ? 'grid-cols-[16px_minmax(0,1fr)_16px]'
                          : 'grid-cols-[16px_minmax(0,1fr)_18px]'
                      } ${
                        isSel
                          ? 'border-sky-400 bg-sky-500/20 ring-1 ring-sky-400'
                          : 'border-slate-800 bg-slate-950/75 hover:border-slate-700'
                      }`}
                    >
                      <span className="flex justify-center">
                        <PowerproRankLetter value={calcPlayerOverall(p)} />
                      </span>
                      <PlayerNamePlate
                        player={p}
                        label={shortName}
                        className="px-1 py-[1px] text-[11px]"
                        trailing={
                          <span className="flex shrink-0 items-center gap-0.5">
                            {p.isForeign && <ForeignSlotBadge compact />}
                            {p.injuryDays > 0 ? (
                              <span className="shrink-0 rounded bg-red-600 px-1 text-[8px] font-black text-white">
                                傷{p.injuryDays}
                              </span>
                            ) : gunTabKind === 'B' ? (
                              <ConditionFaceIcon condition={p.condition} size={13} />
                            ) : null}
                          </span>
                        }
                      />
                      {gunTabKind === 'P' ? (
                        <span className="flex justify-center">
                          <ConditionFaceIcon condition={p.condition} size={14} />
                        </span>
                      ) : (
                        <span
                          className={`inline-flex h-[18px] w-[18px] items-center justify-center rounded text-[9px] font-black ${st.badgeBg}`}
                        >
                          {isOutfieldPosition(p.primaryPosition)
                            ? '外'
                            : POSITION_LABELS[p.primaryPosition]}
                        </span>
                      )}
                    </button>
                  );
                })}
                {(gunTabKind === 'P' ? niGunPitchers : niGunBatters).length === 0 && (
                  <div className="py-6 text-center text-xs text-slate-500">2軍選手はいません</div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ========================================================================
          モーダル1: 一覧の練習欄タップで開くクイック練習設定ポップアップ（選手能力を鮮明表示）
         ======================================================================== */}
      {quickTrainPlayerId && game.players[quickTrainPlayerId] && (() => {
        const qp = game.players[quickTrainPlayerId];
        const isQP = qp.primaryPosition === 'P' && Boolean(qp.pitcher);
        const focusList = isQP ? PITCHER_FOCUSES : BATTER_FOCUSES;
        const handStr = `${qp.throwHand === 'R' ? '右' : '左'}${
          qp.batHand === 'R' ? '右' : qp.batHand === 'L' ? '左' : '両'
        }`;
        return (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
            onClick={() => setQuickTrainPlayerId(null)}
          >
            <div
              className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-700 bg-slate-900 p-3.5 shadow-2xl pb-safe sm:rounded-2xl sm:p-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <PlayerNamePlate player={qp} label={qp.name} className="px-2 py-0.5 text-sm" />
                  <ConditionFaceIcon condition={qp.condition} size={17} />
                  <span className="text-[11px] font-bold text-slate-300 tabular-nums">
                    {qp.rosterStatus === 'ICHI_GUN' ? '1軍' : '2軍'}・{qp.age}歳・{handStr}・疲{qp.fatigue}%
                  </span>
                  <AbilityTypeBadge player={qp} compact />
                  <GrowthPhaseBadge player={qp} showType showArrows compact />
                </div>
                <button
                  type="button"
                  onClick={() => setQuickTrainPlayerId(null)}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* 練習選択しやすいよう、対象選手の現在能力を鮮明に表示 */}
              <div className="mt-2.5 rounded-xl border border-sky-500/45 bg-slate-950/90 p-2">
                {isQP && qp.pitcher ? (
                  <PitcherAbilitySummary player={qp} tileBg="bg-slate-900" />
                ) : (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-7 gap-1 text-center">
                      <div className="rounded bg-slate-900 px-0.5 py-1">
                        <div className="text-[9px] text-slate-400">弾</div>
                        <div className="flex justify-center">
                          <TrajectoryArrow level={qp.batter.trajectory} />
                        </div>
                      </div>
                      {[
                        { label: 'ミ', val: qp.batter.contact },
                        { label: 'パ', val: qp.batter.power },
                        { label: '走', val: qp.batter.speed },
                        { label: '肩', val: qp.batter.arm },
                        { label: '守', val: qp.batter.fielding },
                        { label: '捕', val: qp.batter.catching },
                      ].map((s) => (
                        <div key={s.label} className="rounded bg-slate-900 px-0.5 py-1">
                          <div className="text-[9px] text-slate-400">{s.label}</div>
                          <PowerproRankValue value={s.val} compact />
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <span className="text-[10px] font-bold text-slate-400">守備適性:</span>
                      {getConsolidatedPositionFits(qp).map((fitItem) => (
                        <span
                          key={fitItem.key}
                          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-black tabular-nums ${
                            fitItem.isPrimary
                              ? 'border border-amber-400/60 bg-amber-500/20 text-amber-200'
                              : 'border border-slate-700 bg-slate-900 text-slate-200'
                          }`}
                        >
                          <span>{fitItem.label}</span>
                          <PowerproRankLetter value={fitItem.fit} />
                          <span className="text-[9px] text-slate-400">{fitItem.fit}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-2.5 text-[11px] font-bold text-slate-400">個人練習メニューを選択</div>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                {focusList.map((f) => {
                  const active = qp.trainingFocus === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={async () => {
                        if (f === 'COACH_ABILITY') {
                          const learnable = getCoachLearnableAbilitiesForPlayer(userTeam, qp);
                          await setPlayerTrainingFocus(qp.id, 'COACH_ABILITY', {
                            abilityId: qp.trainingTargetAbilityId ?? learnable[0]?.ability.id,
                          });
                          return;
                        }
                        await setPlayerTrainingFocus(qp.id, f);
                        if (f !== 'SUB_POSITION' && f !== 'PITCH_LEARN') {
                          showToast(`${getShortPlayerName(qp.name, qp.isForeign)}の練習を「${TRAINING_FOCUS_LABELS[f]}」に設定`);
                          setQuickTrainPlayerId(null);
                        }
                      }}
                      className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-black transition ${
                        active
                          ? 'border-fuchsia-400 bg-fuchsia-500/25 text-white ring-1 ring-fuchsia-400'
                          : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {TRAINING_FOCUS_LABELS[f]}
                    </button>
                  );
                })}
              </div>

              {/* サブポジ・コンバート対象選択 */}
              {!isQP && qp.trainingFocus === 'SUB_POSITION' && (
                <div className="mt-3 space-y-2 rounded-xl border border-amber-500/40 bg-slate-950/70 p-3">
                  <div className="text-[11px] font-bold text-amber-300">
                    練習対象ポジションを選択
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ALL_TRAINING_POSITIONS.map((pos) => {
                      const fit =
                        pos.id === 'OF'
                          ? getEffectivePositionFit(qp, 'CF')
                          : getEffectivePositionFit(qp, pos.id);
                      const selected = (qp.trainingTargetPosition ?? 'OF') === pos.id;
                      return (
                        <button
                          key={pos.id}
                          type="button"
                          onClick={async () => {
                            await setPlayerTrainingFocus(qp.id, 'SUB_POSITION', { position: pos.id });
                            showToast(`${getShortPlayerName(qp.name, qp.isForeign)}に${pos.label}適性練習を設定`);
                          }}
                          className={`rounded-lg border py-1.5 text-xs font-black ${
                            selected
                              ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                              : 'border-slate-800 bg-slate-900 text-slate-300'
                          }`}
                        >
                          {pos.label} ({fit > 0 ? fit : '未'})
                        </button>
                      );
                    })}
                  </div>
                  {(() => {
                    const targetPos = qp.trainingTargetPosition ?? 'OF';
                    const fit =
                      targetPos === 'OF'
                        ? getEffectivePositionFit(qp, 'CF')
                        : getEffectivePositionFit(qp, targetPos);
                    const alreadyMain =
                      targetPos === 'OF'
                        ? isOutfieldPosition(qp.primaryPosition)
                        : qp.primaryPosition === targetPos;
                    return (
                      <button
                        type="button"
                        disabled={fit < 65 || alreadyMain}
                        onClick={async () => {
                          const res = await convertPlayerPosition(qp.id, targetPos);
                          showToast(res.ok ? 'メインポジションをコンバートしました！' : (res.reason ?? 'コンバートできません'));
                          if (res.ok) setQuickTrainPlayerId(null);
                        }}
                        className="mt-1 h-9 w-full rounded-lg bg-amber-500 text-xs font-black text-slate-950 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500"
                      >
                        {alreadyMain
                          ? '既にメインポジションです'
                          : fit < 65
                            ? 'コンバート（適性65以上で解放）'
                            : '選択ポジションへコンバートする'}
                      </button>
                    );
                  })()}
                </div>
              )}

              {/* 指定変化球選択 */}
              {isQP && qp.pitcher && qp.trainingFocus === 'PITCH_LEARN' && (
                <div className="mt-3 space-y-2 rounded-xl border border-sky-500/40 bg-slate-950/70 p-3">
                  <div className="text-[11px] font-bold text-sky-300">
                    習得・強化する変化球を選択
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ALL_PITCH_CATEGORIES.map((cat) => {
                      const owned = qp.pitcher!.pitches.find((pt) => pt.type === cat);
                      const selected = (qp.trainingTargetPitch ?? 'FORK') === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={async () => {
                            await setPlayerTrainingFocus(qp.id, 'PITCH_LEARN', { pitch: cat });
                            showToast(`${getShortPlayerName(qp.name, qp.isForeign)}に${PITCH_LABELS[cat]}練習を設定`);
                            setQuickTrainPlayerId(null);
                          }}
                          className={`rounded-lg border px-2 py-1.5 text-xs font-black ${
                            selected
                              ? 'border-sky-400 bg-sky-500/25 text-sky-100'
                              : 'border-slate-800 bg-slate-900 text-slate-300'
                          }`}
                        >
                          {PITCH_LABELS[cat]} ({owned ? `Lv.${owned.level}` : '新規'})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ③ コーチに応じた特殊能力取得練習（自球団コーチ陣の指導特能から選択） */}
              {qp.trainingFocus === 'COACH_ABILITY' && (() => {
                const learnable = getCoachLearnableAbilitiesForPlayer(userTeam, qp);
                return (
                  <div className="mt-3 space-y-2 rounded-xl border border-cyan-500/45 bg-slate-950/75 p-3">
                    <div className="text-[11px] font-bold text-cyan-300">
                      自球団コーチ陣から教わる特殊能力を選択
                    </div>
                    {learnable.length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        現在のコーチ陣から習得できる未所持の特殊能力がありません。「球団経営 → コーチ陣」でコーチ交代・海外留学すると指導特能を増やせます。
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {learnable.map((item) => {
                          const selected =
                            (qp.trainingTargetAbilityId ?? learnable[0].ability.id) ===
                            item.ability.id;
                          return (
                            <button
                              key={item.ability.id}
                              type="button"
                              onClick={async () => {
                                await setPlayerTrainingFocus(qp.id, 'COACH_ABILITY', {
                                  abilityId: item.ability.id,
                                });
                                showToast(
                                  `${getShortPlayerName(qp.name, qp.isForeign)}に「${item.ability.name}」の特能練習を設定`,
                                );
                                setQuickTrainPlayerId(null);
                              }}
                              className={`rounded-lg border px-2.5 py-2 text-left transition ${
                                selected
                                  ? 'border-cyan-400 bg-cyan-500/20 text-white'
                                  : 'border-slate-800 bg-slate-900 text-slate-200 hover:border-cyan-500/50'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-black text-sky-200">
                                  {item.ability.name}
                                </span>
                                <span className="text-[9px] font-bold text-slate-400">
                                  {item.coachRoleLabel}
                                </span>
                              </div>
                              <p className="mt-0.5 line-clamp-1 text-[10px] text-slate-400">
                                {item.ability.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        );
      })()}

      {/* ========================================================================
          モーダル2: 練習一括指示モーダル
         ======================================================================== */}
      {bulkModalOpen && (() => {
        const targetPlayers =
          bulkScope === 'ALL'
            ? allTeamPlayers
            : bulkScope === 'CURRENT'
              ? listPlayers
              : bulkScope === 'ALL_P'
                ? allTeamPlayers.filter((p) => p.primaryPosition === 'P')
                : bulkScope === 'ALL_B'
                  ? allTeamPlayers.filter((p) => p.primaryPosition !== 'P')
                  : allTeamPlayers.filter((p) => p.rosterStatus === 'NI_GUN' && p.age <= 25);

        const scopeHasPitcher = targetPlayers.some((p) => p.primaryPosition === 'P');
        const scopeHasBatter = targetPlayers.some((p) => p.primaryPosition !== 'P');

        return (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
            onClick={() => setBulkModalOpen(false)}
          >
            <div
              className="w-full max-w-md rounded-t-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl pb-safe sm:rounded-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <h3 className="flex items-center gap-1.5 text-sm font-black text-white">
                  <ListChecks className="h-4 w-4 text-fuchsia-400" />
                  練習の一括指示
                </h3>
                <button
                  type="button"
                  onClick={() => setBulkModalOpen(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 space-y-3">
                {/* 対象範囲 */}
                <div>
                  <div className="mb-1.5 text-[11px] font-bold text-slate-400">1. 対象グループ</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { id: 'ALL' as const, label: `選手全員 (${allTeamPlayers.length}名)` },
                      { id: 'CURRENT' as const, label: `表示中 (${listPlayers.length}名)` },
                      {
                        id: 'ALL_P' as const,
                        label: `投手全員 (${allTeamPlayers.filter((p) => p.primaryPosition === 'P').length}名)`,
                      },
                      {
                        id: 'ALL_B' as const,
                        label: `野手全員 (${allTeamPlayers.filter((p) => p.primaryPosition !== 'P').length}名)`,
                      },
                      {
                        id: 'YOUNG' as const,
                        label: `2軍若手 (${allTeamPlayers.filter((p) => p.rosterStatus === 'NI_GUN' && p.age <= 25).length}名)`,
                      },
                    ].map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setBulkScope(s.id);
                          setBulkFocus('AUTO_WEAKNESS');
                        }}
                        className={`rounded-lg border px-2 py-1.5 text-xs font-bold ${
                          s.id === 'ALL' ? 'col-span-2' : ''
                        } ${
                          bulkScope === s.id
                            ? 'border-emerald-400 bg-emerald-500/20 text-white'
                            : 'border-slate-800 bg-slate-950/70 text-slate-300'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 練習方針選択 */}
                <div>
                  <div className="mb-1.5 text-[11px] font-bold text-slate-400">2. 適用する練習</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'AUTO_WEAKNESS' as const, label: 'AI:弱点補強（最低能力）' },
                        { id: 'AUTO_STRENGTH' as const, label: 'AI:長所強化（最高能力）' },
                        { id: 'AUTO_AVERAGE' as const, label: 'AI:バランス平均' },
                        { id: 'AUTO_SMART' as const, label: 'AI:おまかせ最適' },
                      ] as const
                    ).map((ai) => (
                      <button
                        key={ai.id}
                        type="button"
                        onClick={() => setBulkFocus(ai.id)}
                        className={`rounded-lg border px-2 py-1.5 text-[11px] font-black ${
                          bulkFocus === ai.id
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-slate-800 bg-slate-950/70 text-slate-300'
                        }`}
                      >
                        {ai.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setBulkFocus('BALANCED')}
                      className={`rounded-lg border px-2 py-1.5 text-xs font-bold ${
                        bulkFocus === 'BALANCED'
                          ? 'border-fuchsia-400 bg-fuchsia-500/25 text-white'
                          : 'border-slate-800 bg-slate-950/70 text-slate-300'
                      }`}
                    >
                      バランス練習
                    </button>

                    {scopeHasPitcher && !scopeHasBatter && (
                      <>
                        {(['VELOCITY', 'CONTROL', 'STAMINA', 'BREAKING', 'PITCH_LEARN'] as const).map(
                          (f) => (
                            <button
                              key={f}
                              type="button"
                              onClick={() => setBulkFocus(f)}
                              className={`rounded-lg border px-2 py-1.5 text-xs font-bold ${
                                bulkFocus === f
                                  ? 'border-fuchsia-400 bg-fuchsia-500/25 text-white'
                                  : 'border-slate-800 bg-slate-950/70 text-slate-300'
                              }`}
                            >
                              {TRAINING_FOCUS_LABELS[f]}
                            </button>
                          ),
                        )}
                      </>
                    )}

                    {scopeHasBatter && !scopeHasPitcher && (
                      <>
                        {(['CONTACT', 'POWER', 'SPEED', 'FIELDING', 'SUB_POSITION'] as const).map(
                          (f) => (
                            <button
                              key={f}
                              type="button"
                              onClick={() => setBulkFocus(f)}
                              className={`rounded-lg border px-2 py-1.5 text-xs font-bold ${
                                bulkFocus === f
                                  ? 'border-fuchsia-400 bg-fuchsia-500/25 text-white'
                                  : 'border-slate-800 bg-slate-950/70 text-slate-300'
                              }`}
                            >
                              {TRAINING_FOCUS_LABELS[f]}
                            </button>
                          ),
                        )}
                      </>
                    )}
                  </div>

                  {bulkFocus === 'SUB_POSITION' && (
                    <select
                      value={bulkTargetPos}
                      onChange={(e) => setBulkTargetPos(e.target.value as TrainingTargetPosition)}
                      className="mt-2 h-9 w-full rounded-lg border border-amber-500/50 bg-slate-950 px-2.5 text-xs font-bold text-amber-200"
                    >
                      {ALL_TRAINING_POSITIONS.map((pos) => (
                        <option key={pos.id} value={pos.id}>
                          対象ポジション: {pos.label}
                        </option>
                      ))}
                    </select>
                  )}

                  {bulkFocus === 'PITCH_LEARN' && (
                    <select
                      value={bulkTargetPitch}
                      onChange={(e) => setBulkTargetPitch(e.target.value as PitchCategory)}
                      className="mt-2 h-9 w-full rounded-lg border border-sky-500/50 bg-slate-950 px-2.5 text-xs font-bold text-sky-200"
                    >
                      {ALL_PITCH_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          対象変化球: {PITCH_LABELS[cat]}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <button
                  type="button"
                  disabled={targetPlayers.length === 0}
                  onClick={async () => {
                    const count = await bulkSetTrainingFocus(
                      targetPlayers.map((p) => p.id),
                      bulkFocus,
                      { position: bulkTargetPos, pitch: bulkTargetPitch },
                    );
                    showToast(`${count}名の練習方針を一括設定しました`);
                    setBulkModalOpen(false);
                  }}
                  className="h-10 w-full rounded-xl bg-emerald-500 text-sm font-black text-slate-950 shadow hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  {targetPlayers.length}名に一括適用する
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
