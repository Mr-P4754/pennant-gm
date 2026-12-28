import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpDown,
  CalendarX2,
  CheckCircle2,
  Eye,
  Globe2,
  Lock,
  Plane,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { TeamChip } from '../components/common/RankBadge';
import {
  PlayerMarketBrowser,
  type MarketRowItem,
} from '../components/offseason/PlayerMarketBrowser';
import {
  AbilityTypeBadge,
  ForeignSlotBadge,
  GrowthPhaseBadge,
  PlayerNamePlate,
  PowerproRankLetter,
  PowerproRankValue,
  TrajectoryArrow,
} from '../components/player/PowerproVisuals';
import {
  getIchiGunForeignStatus,
  getTeamPlayers,
  MAX_ICHI_GUN_FOREIGN_TOTAL,
} from '../engine/aiManager';
import { isInDeficitPenalty } from '../engine/finance';
import {
  checkWinterLeagueEligibility,
  MAX_WINTER_LEAGUE_PER_YEAR,
  WINTER_LEAGUES,
} from '../engine/growth';
import {
  assessTradeProposal,
  DRAFT_SIGNING_BONUSES,
  ensureOffseasonState,
  evaluateTradeValue,
  FOREIGN_SCOUT_REFRESH_COST,
  getAcquisitionDeadlineStatus,
  OFFSEASON_STAGE_META,
  OFFSEASON_STAGE_ORDER,
} from '../engine/offseason';
import {
  calcPlayerOverall,
  formatAvg,
  formatEra,
  formatMoney,
  getShortPlayerName,
  isOutfieldPosition,
  POSITION_LABELS,
} from '../engine/rank';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';
import type { DraftProspect } from '../types/game';
import type { WinterLeagueId } from '../types/team';

const ORIGIN_LABELS: Record<DraftProspect['origin'], string> = {
  HIGH_SCHOOL: '高卒',
  UNIVERSITY: '大卒',
  INDUSTRIAL: '社会人',
};

const GRADE_STYLE: Record<DraftProspect['scoutGrade'], string> = {
  S: 'border-pink-400/80 bg-pink-500/25 text-pink-200',
  A: 'border-rose-400/75 bg-rose-500/20 text-rose-200',
  B: 'border-amber-400/70 bg-amber-500/20 text-amber-200',
  C: 'border-sky-400/60 bg-sky-500/15 text-sky-200',
};

const GRADE_RANK: Record<DraftProspect['scoutGrade'], number> = { S: 0, A: 1, B: 2, C: 3 };

/** 契約更改一覧テーブルのグリッド（横スクロール無し） */
const CONTRACT_TABLE_GRID =
  'grid grid-cols-[24px_68px_22px_minmax(64px,1fr)_52px_66px] gap-1 px-1.5 sm:grid-cols-[32px_100px_28px_minmax(120px,1fr)_78px_104px] sm:gap-1.5 sm:px-2.5';

function formatMoneyShort(manYen: number): string {
  const abs = Math.abs(manYen);
  const sign = manYen < 0 ? '-' : '';
  if (abs >= 10000) {
    return `${sign}${(abs / 10000).toFixed(abs % 10000 === 0 ? 0 : 1)}億`;
  }
  return `${sign}${abs}万`;
}

export function OffseasonPage() {
  const {
    game,
    isSimulating,
    proceedToNextSeason,
    advanceStoveLeagueStage,
    draftPick,
    finishDraft,
    negotiateContract,
    releasePlayer,
    renewAllContracts,
    offerFaContract,
    acquireFreeAgent,
    proposeTrade,
    acquireForeignPlayer,
    scoutNewForeignPlayers,
    dispatchWinterLeague,
  } = useGameStore();
  const showToast = useUIStore((s) => s.showToast);
  const openPlayerModal = useUIStore((s) => s.openPlayerModal);
  const navigate = useNavigate();

  // シーズン中（ストーブリーグ前）3分離タブ
  const [inSeasonTab, setInSeasonTab] = useState<'TRADE' | 'FOREIGN' | 'FREE_AGENTS'>('TRADE');

  // 契約更改一覧テーブル用UIステート
  const [contractFilterPos, setContractFilterPos] = useState<'ALL' | 'P' | 'B'>('ALL');
  const [contractOnlyUnresolved, setContractOnlyUnresolved] = useState(false);
  const [contractSort, setContractSort] = useState<'DEMAND' | 'CURRENT' | 'OVR' | 'AGE'>('DEMAND');
  const [selectedContractId, setSelectedContractId] = useState<string | null>(null);
  const [contractMultipliers, setContractMultipliers] = useState<Record<string, number>>({});

  // FA交渉倍率・WL選択
  const [faMultipliers, setFaMultipliers] = useState<Record<string, number>>({});
  const [selectedLeagueId, setSelectedLeagueId] = useState<WinterLeagueId>('ASIA');

  // トレード用選択状態
  const otherTeamIds = useMemo(
    () => (game ? Object.keys(game.teams).filter((id) => id !== game.userTeamId) : []),
    [game],
  );
  const [tradeTeamId, setTradeTeamId] = useState<string>(otherTeamIds[0] ?? '');
  const [offerIds, setOfferIds] = useState<string[]>([]);
  const [targetId, setTargetId] = useState<string | null>(null);

  if (!game) return null;

  const isOffseason = game.phase === 'OFF_SEASON';
  const userTeam = game.teams[game.userTeamId];
  const off = game.offseason ?? ensureOffseasonState(structuredClone(game));
  const inDeficit = isInDeficitPenalty(userTeam);
  const deadline = getAcquisitionDeadlineStatus(game);
  const foreignStatus = getIchiGunForeignStatus(userTeam.id, game.players);

  const userRoster = getTeamPlayers(userTeam.id, game.players).sort(
    (a, b) => calcPlayerOverall(b) - calcPlayerOverall(a),
  );
  const scoutingLv = userTeam.facilities.scouting;

  const posCounts = {
    P: userRoster.filter((p) => p.primaryPosition === 'P').length,
    C: userRoster.filter((p) => p.primaryPosition === 'C').length,
    '1B': userRoster.filter((p) => p.primaryPosition === '1B').length,
    '2B': userRoster.filter((p) => p.primaryPosition === '2B').length,
    '3B': userRoster.filter((p) => p.primaryPosition === '3B').length,
    SS: userRoster.filter((p) => p.primaryPosition === 'SS').length,
    OF: userRoster.filter(
      (p) => p.primaryPosition === 'LF' || p.primaryPosition === 'CF' || p.primaryPosition === 'RF',
    ).length,
  };

  const activeTradeTeamId = otherTeamIds.includes(tradeTeamId) ? tradeTeamId : (otherTeamIds[0] ?? '');
  const oppRoster = activeTradeTeamId
    ? getTeamPlayers(activeTradeTeamId, game.players).sort(
        (a, b) => calcPlayerOverall(b) - calcPlayerOverall(a),
      )
    : [];

  const selectedOfferPlayers = offerIds
    .map((id) => game.players[id])
    .filter((p) => Boolean(p && p.teamId === userTeam.id));
  const selectedTargetPlayer =
    targetId && game.players[targetId]?.teamId === activeTradeTeamId
      ? game.players[targetId]
      : null;

  const tradeAssessment =
    selectedOfferPlayers.length > 0 && selectedTargetPlayer
      ? assessTradeProposal(selectedOfferPlayers, selectedTargetPlayer)
      : null;

  const currentStage = off.stage ?? 'DRAFT';
  const currentStageIdx = OFFSEASON_STAGE_ORDER.indexOf(currentStage);
  const nextStage =
    currentStageIdx >= 0 && currentStageIdx < OFFSEASON_STAGE_ORDER.length - 1
      ? OFFSEASON_STAGE_ORDER[currentStageIdx + 1]
      : null;
  const nextMeta = nextStage ? OFFSEASON_STAGE_META[nextStage] : null;

  const wlUsed = userTeam.winterLeagueUsedCount ?? 0;
  const wlRemaining = Math.max(0, MAX_WINTER_LEAGUE_PER_YEAR - wlUsed);
  const selectedLeague = WINTER_LEAGUES.find((l) => l.id === selectedLeagueId) ?? WINTER_LEAGUES[0];
  const isSelectedLeagueUnlocked = selectedLeague.isUnlocked(userTeam, game.year);
  const wlCandidates = [...userRoster]
    .filter((p) => !p.isRetired)
    .map((p) => ({ player: p, elig: checkWinterLeagueEligibility(p) }))
    .sort((a, b) => {
      if (a.elig.eligible !== b.elig.eligible) return a.elig.eligible ? -1 : 1;
      return a.player.age - b.player.age || calcPlayerOverall(b.player) - calcPlayerOverall(a.player);
    });

  const notify = (msg: string) => showToast(msg);

  /** 共通：トレード交渉パネル（1画面フィット・左右ペイン内スクロールのみ） */
  const renderTradePanel = () => (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-800 bg-slate-900/95 px-2.5 py-1.5 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-400">相手:</span>
          <select
            aria-label="トレード相手球団"
            value={activeTradeTeamId}
            onChange={(e) => {
              setTradeTeamId(e.target.value);
              setTargetId(null);
            }}
            className="h-7 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs font-bold text-white"
          >
            {otherTeamIds.map((id) => (
              <option key={id} value={id}>
                {game.teams[id].name}
              </option>
            ))}
          </select>
          {!deadline.allowed && (
            <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-black text-rose-300">
              <CalendarX2 className="h-3 w-3" />
              期限終了
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {tradeAssessment && (
            <span
              className={`rounded px-2 py-0.5 text-[11px] font-black ${
                tradeAssessment.verdict === 'LIKELY'
                  ? 'bg-emerald-500/25 text-emerald-200'
                  : tradeAssessment.verdict === 'FAIR'
                    ? 'bg-sky-500/25 text-sky-200'
                    : tradeAssessment.verdict === 'TOUGH'
                      ? 'bg-amber-500/25 text-amber-200'
                      : 'bg-rose-500/25 text-rose-200'
              }`}
            >
              {tradeAssessment.label}
            </span>
          )}
          <button
            type="button"
            disabled={!deadline.allowed || selectedOfferPlayers.length === 0 || !selectedTargetPlayer}
            onClick={async () => {
              if (!selectedTargetPlayer) return;
              const res = await proposeTrade(offerIds, activeTradeTeamId, selectedTargetPlayer.id);
              notify(res.message);
              if (res.accepted) {
                setOfferIds([]);
                setTargetId(null);
              }
            }}
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-500 px-3 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            交渉
          </button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-2 gap-1.5 overflow-hidden">
        <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/90">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950/80 px-2 py-1 text-[10px] font-black text-amber-200">
            <span>放出({offerIds.length}/2)</span>
            {offerIds.length > 0 && (
              <button type="button" onClick={() => setOfferIds([])} className="text-slate-400 underline">
                解除
              </button>
            )}
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-1.5">
            {userRoster.map((p) => {
              const selected = offerIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setOfferIds((prev) =>
                      prev.includes(p.id)
                        ? prev.filter((x) => x !== p.id)
                        : prev.length < 2
                          ? [...prev, p.id]
                          : [prev[1], p.id],
                    );
                  }}
                  className={`flex w-full items-center justify-between gap-1 rounded-lg border px-1.5 py-1 text-left text-xs transition ${
                    selected
                      ? 'border-amber-400 bg-amber-500/20 ring-1 ring-amber-400'
                      : 'border-slate-800 bg-slate-950/75 hover:border-slate-600'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1">
                    <PowerproRankLetter value={calcPlayerOverall(p)} />
                    <PlayerNamePlate
                      player={p}
                      label={getShortPlayerName(p.name, p.isForeign)}
                      className="px-1 py-0.5 text-[11px]"
                    />
                  </div>
                  <span className="shrink-0 text-[10px] font-bold tabular-nums text-slate-400">
                    {evaluateTradeValue(p).toFixed(0)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/90">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950/80 px-2 py-1 text-[10px] font-black text-sky-200">
            <span className="truncate">{game.teams[activeTradeTeamId]?.shortName} 獲得希望</span>
            <span className="text-[9px] font-normal text-slate-400">1名選択</span>
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-1.5">
            {oppRoster.map((p) => {
              const selected = targetId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setTargetId((prev) => (prev === p.id ? null : p.id))}
                  onDoubleClick={() => openPlayerModal(p.id)}
                  className={`flex w-full items-center justify-between gap-1 rounded-lg border px-1.5 py-1 text-left text-xs transition ${
                    selected
                      ? 'border-sky-400 bg-sky-500/20 ring-1 ring-sky-400'
                      : 'border-slate-800 bg-slate-950/75 hover:border-slate-600'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1">
                    <PowerproRankLetter value={calcPlayerOverall(p)} />
                    <PlayerNamePlate
                      player={p}
                      label={getShortPlayerName(p.name, p.isForeign)}
                      className="px-1 py-0.5 text-[11px]"
                    />
                  </div>
                  <span className="shrink-0 text-[10px] font-bold tabular-nums text-sky-300">
                    {evaluateTradeValue(p).toFixed(0)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );

  /** 外国人選手獲得パネル（1画面・一覧表型） */
  const renderForeignMarketPanel = () => {
    const items: MarketRowItem[] = off.foreignCandidates.map((cand, idx) => ({
      id: cand.id,
      player: cand.player,
      isCompleted: cand.signed,
      primarySortScore: idx,
      costValue: cand.signingFee,
      subtitle: <span>{cand.scoutReport}</span>,
      leftBadge: cand.signed ? (
        <span className="rounded bg-slate-700 px-1 py-0.5 text-[9px] font-black text-slate-300">
          済
        </span>
      ) : (
        <PowerproRankLetter value={calcPlayerOverall(cand.player)} />
      ),
      rightLabel: cand.signed ? (
        <span className="text-[10px] font-black text-slate-500">済</span>
      ) : (
        <span className="text-[10px] font-black text-amber-300">
          {formatMoneyShort(cand.signingFee)}
        </span>
      ),
    }));

    return (
      <PlayerMarketBrowser
        items={items}
        rightColumnHeader="獲得費"
        emptyMessage="該当候補なし"
        headerExtra={
          <button
            type="button"
            disabled={!deadline.allowed || userTeam.finance.funds < FOREIGN_SCOUT_REFRESH_COST}
            onClick={async () => {
              const res = await scoutNewForeignPlayers();
              notify(res.message);
            }}
            className="inline-flex h-6 items-center gap-0.5 rounded border border-sky-400/50 bg-sky-500/15 px-1.5 text-[10px] font-black text-sky-200 hover:bg-sky-500/25 disabled:opacity-45"
          >
            <RefreshCw className="h-2.5 w-2.5" />
            更新({formatMoneyShort(FOREIGN_SCOUT_REFRESH_COST)})
          </button>
        }
        renderSelectedAction={(item) => {
          const cand = off.foreignCandidates.find((c) => c.id === item.id);
          if (!cand) return null;
          return (
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5 tabular-nums text-[11px] text-slate-300">
                <span>
                  契約金 <strong className="text-amber-300">{formatMoney(cand.signingFee)}</strong>
                </span>
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-black text-amber-200">
                  1軍助 {foreignStatus.total}/{MAX_ICHI_GUN_FOREIGN_TOTAL}（投{foreignStatus.pitchers}野
                  {foreignStatus.batters}）
                </span>
              </div>
              <button
                type="button"
                disabled={
                  !deadline.allowed ||
                  cand.signed ||
                  inDeficit ||
                  userTeam.finance.funds < cand.signingFee
                }
                onClick={async () => {
                  const res = await acquireForeignPlayer(cand.id);
                  notify(res.message);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-500 px-3 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
              >
                <Users className="h-3.5 w-3.5" />
                {cand.signed ? '獲得済' : !deadline.allowed ? '期限終了' : '獲得'}
              </button>
            </div>
          );
        }}
      />
    );
  };

  /** 自由契約選手獲得パネル（1画面・一覧表型） */
  const renderFreeAgentsMarketPanel = () => {
    const poolPlayers = off.freeAgentPoolIds
      .map((pid) => game.players[pid])
      .filter((p): p is NonNullable<typeof p> => Boolean(p && p.teamId === null && !p.isRetired));

    const items: MarketRowItem[] = poolPlayers.map((p, idx) => {
      const cost = Math.max(500, Math.min(p.salary, 1500));
      return {
        id: p.id,
        player: p,
        isCompleted: false,
        primarySortScore: idx,
        costValue: cost,
        leftBadge: <PowerproRankLetter value={calcPlayerOverall(p)} />,
        rightLabel: (
          <span className="text-[10px] font-black text-sky-300">{formatMoneyShort(cost)}</span>
        ),
      };
    });

    return (
      <PlayerMarketBrowser
        items={items}
        rightColumnHeader="獲得額"
        onOpenDetail={openPlayerModal}
        showAvailableOnlyToggle={false}
        emptyMessage="自由契約市場に獲得可能な選手なし"
        renderSelectedAction={(item) => {
          const p = item.player;
          const cost = Math.max(500, Math.min(p.salary, 1500));
          return (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="tabular-nums text-[11px] text-slate-300">
                獲得年俸 <strong className="text-sky-300">{formatMoney(cost)}</strong>
              </span>
              <button
                type="button"
                disabled={!deadline.allowed || userTeam.finance.funds < cost}
                onClick={async () => {
                  const res = await acquireFreeAgent(p.id);
                  notify(res.message);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-sky-500 px-3 text-xs font-black text-slate-950 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500"
              >
                <UserCheck className="h-3.5 w-3.5" />
                {!deadline.allowed ? '期限終了' : '獲得'}
              </button>
            </div>
          );
        }}
      />
    );
  };

  /** FA交渉パネル（1画面・一覧表型） */
  const renderFaMarketPanel = () => {
    const items: MarketRowItem[] = off.faMarket
      .map((fa) => {
        const p = game.players[fa.playerId];
        if (!p) return null;
        const fromTeam = game.teams[fa.fromTeamId];
        const signedTeam = fa.signedByTeamId ? game.teams[fa.signedByTeamId] : null;
        const rankCls =
          fa.rank === 'A'
            ? 'bg-rose-500/25 text-rose-200 border-rose-400/60'
            : fa.rank === 'B'
              ? 'bg-amber-500/25 text-amber-200 border-amber-400/60'
              : 'bg-emerald-500/25 text-emerald-200 border-emerald-400/60';
        const row: MarketRowItem = {
          id: fa.playerId,
          player: p,
          isCompleted: Boolean(fa.signedByTeamId),
          primarySortScore: fa.rank === 'A' ? 0 : fa.rank === 'B' ? 1 : 2,
          costValue: fa.demandedSalary + fa.compensationFee,
          subtitle: (
            <span>
              元{fromTeam?.shortName}・FA-{fa.rank}
              {fa.compensationFee > 0 ? `（補償${formatMoneyShort(fa.compensationFee)}）` : '（補償なし）'}
            </span>
          ),
          leftBadge: (
            <span className={`rounded border px-1 py-0.5 text-[9px] font-black ${rankCls}`}>
              {fa.rank}
            </span>
          ),
          rightLabel: signedTeam ? (
            <span className="text-[10px] font-black text-sky-300">{signedTeam.shortName}</span>
          ) : (
            <span className="text-[10px] font-black text-amber-300">
              {formatMoneyShort(fa.demandedSalary)}
            </span>
          ),
        };
        return row;
      })
      .filter((x): x is MarketRowItem => x !== null);

    return (
      <PlayerMarketBrowser
        items={items}
        rightColumnHeader="要求"
        onOpenDetail={openPlayerModal}
        emptyMessage="FA宣言選手なし"
        renderSelectedAction={(item) => {
          const fa = off.faMarket.find((f) => f.playerId === item.id);
          if (!fa) return null;
          if (fa.signedByTeamId) {
            return (
              <div className="text-xs font-black text-sky-300">
                ✓ {game.teams[fa.signedByTeamId]?.name} と契約確定
              </div>
            );
          }
          const mult = faMultipliers[fa.playerId] ?? 1.0;
          const offer = Math.round((fa.demandedSalary * mult) / 100) * 100;
          const totalCost = offer + fa.compensationFee;
          return (
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <div className="flex items-center gap-1">
                {[
                  { m: 1.0, label: '標準' },
                  { m: 1.15, label: '+15%' },
                  { m: 1.3, label: '+30%' },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() =>
                      setFaMultipliers((prev) => ({ ...prev, [fa.playerId]: opt.m }))
                    }
                    className={`h-7 rounded px-2 text-[10px] font-black ${
                      mult === opt.m
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={inDeficit || userTeam.finance.funds < totalCost}
                onClick={async () => {
                  const res = await offerFaContract(fa.playerId, offer);
                  notify(res.message);
                }}
                className="h-7 rounded-lg bg-emerald-500 px-3 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
              >
                計{formatMoneyShort(totalCost)}で交渉
              </button>
            </div>
          );
        }}
      />
    );
  };

  /** ドラフト会議パネル（パワプロ風・1画面フィット） */
  const renderDraftPanel = () => {
    const signingBonus = DRAFT_SIGNING_BONUSES[off.draftRound] ?? 1500;
    const remainingFunds = userTeam.finance.funds - (off.draftCompleted ? 0 : signingBonus);
    const remainingCount = off.draftProspects.filter((pr) => !pr.draftedByTeamId).length;

    const items: MarketRowItem[] = off.draftProspects.map((pr) => {
      const draftedTeam = pr.draftedByTeamId ? game.teams[pr.draftedByTeamId] : null;
      return {
        id: pr.id,
        player: pr.player,
        isCompleted: Boolean(draftedTeam),
        primarySortScore: GRADE_RANK[pr.scoutGrade],
        costValue: pr.player.salary,
        showGrowthType: scoutingLv >= 3,
        showAbilityType: scoutingLv >= 2,
        subtitle: (
          <span>
            {ORIGIN_LABELS[pr.origin]}・<strong>「{pr.nickname}」</strong>
            {scoutingLv < 3 ? ` (網Lv${scoutingLv})` : ''}
          </span>
        ),
        leftBadge: draftedTeam ? (
          <span className="rounded bg-slate-700 px-1 py-0.5 text-[9px] font-black text-slate-200">
            済
          </span>
        ) : (
          <span
            className={`rounded border px-1 py-0.5 text-[9px] font-black ${GRADE_STYLE[pr.scoutGrade]}`}
          >
            {pr.scoutGrade}
          </span>
        ),
        rightLabel: draftedTeam ? (
          <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-slate-300">
            <span>{pr.draftRound}位</span>
            <span
              className="rounded px-1 text-[9px] font-black text-white"
              style={{ backgroundColor: draftedTeam.primaryColor }}
            >
              {draftedTeam.shortName}
            </span>
          </span>
        ) : (
          <span className="text-[10px] font-bold text-slate-300">{ORIGIN_LABELS[pr.origin]}</span>
        ),
      };
    });

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
        {/* パワプロ再現：資金残高・ポジション内訳（超コンパクト2行） */}
        <div className="shrink-0 rounded-xl border border-amber-400/45 bg-slate-900/95 px-2.5 py-1.5 text-[10px]">
          <div className="flex flex-wrap items-center justify-between gap-1 font-black tabular-nums">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded bg-amber-400 px-1.5 py-0.5 text-slate-950">
                {off.draftCompleted ? '完了' : `${off.draftRound}巡`}
              </span>
              <span className="text-slate-200">
                {formatMoneyShort(userTeam.finance.funds)}
                {!off.draftCompleted && (
                  <>
                    −<span className="text-rose-300">{formatMoneyShort(signingBonus)}</span>＝
                    <span className={remainingFunds < 0 ? 'text-red-400' : 'text-emerald-300'}>
                      {formatMoneyShort(remainingFunds)}
                    </span>
                  </>
                )}
              </span>
              <span className="text-sky-300">
                残{remainingCount}/{off.draftProspects.length}
              </span>
            </div>
            {!off.draftCompleted && (
              <button
                type="button"
                onClick={async () => {
                  await finishDraft();
                  notify('ドラフト選択を終了しました');
                }}
                className="h-6 rounded border border-slate-600 bg-slate-950 px-2 text-[10px] font-bold text-slate-200 hover:border-amber-400"
              >
                選択終了
              </button>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-1 text-[9px] font-black tabular-nums">
            <span className="rounded bg-slate-800 px-1 py-0.5 text-white">
              計{userRoster.length}/70
            </span>
            <span className="rounded bg-rose-500/25 px-1 py-0.5 text-rose-200">投{posCounts.P}</span>
            <span className="rounded bg-sky-500/25 px-1 py-0.5 text-sky-200">捕{posCounts.C}</span>
            <span className="rounded bg-amber-500/25 px-1 py-0.5 text-amber-200">
              一{posCounts['1B']} 二{posCounts['2B']} 三{posCounts['3B']} 遊{posCounts.SS}
            </span>
            <span className="rounded bg-emerald-500/25 px-1 py-0.5 text-emerald-200">
              外{posCounts.OF}
            </span>
            {off.draftLog[0] && (
              <span className="truncate text-emerald-300">・{off.draftLog[0]}</span>
            )}
          </div>
        </div>

        <PlayerMarketBrowser
          items={items}
          rightColumnHeader="出身/済"
          renderSelectedAction={(item) => {
            const pr = off.draftProspects.find((x) => x.id === item.id);
            if (!pr) return null;
            const draftedTeam = pr.draftedByTeamId ? game.teams[pr.draftedByTeamId] : null;
            if (draftedTeam) {
              return (
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-400">{pr.draftRound}位指名済</span>
                  <TeamChip
                    shortName={draftedTeam.shortName}
                    color={draftedTeam.primaryColor}
                    name={draftedTeam.name}
                  />
                </div>
              );
            }
            return (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[11px] text-slate-400">
                  {off.draftRound === 1 ? '1巡目・競合抽選' : `契約金 ${formatMoneyShort(signingBonus)}`}
                </span>
                <button
                  type="button"
                  disabled={off.draftCompleted}
                  onClick={async () => {
                    const res = await draftPick(pr.id);
                    notify(res.message);
                  }}
                  className="h-7 rounded-lg bg-emerald-500 px-3.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  {off.draftCompleted
                    ? '終了'
                    : off.draftRound === 1
                      ? '1位入札'
                      : `${off.draftRound}位指名`}
                </button>
              </div>
            );
          }}
        />
      </div>
    );
  };

  /** ① パワプロ風「契約更改」一覧表型パネル（1画面完結・単一スクロール） */
  const renderContractsPanel = () => {
    const entriesList = Object.values(off.contracts)
      .map((entry) => {
        const player = game.players[entry.playerId];
        if (!player) return null;
        return { entry, player };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const unresolvedCount = entriesList.filter((x) => !x.entry.resolved).length;
    const totalCurrentSalary = entriesList.reduce((s, x) => s + x.entry.currentSalary, 0);
    const totalProjectedSalary = entriesList.reduce((s, x) => {
      if (x.entry.decision === 'RELEASED') return s;
      return s + (x.entry.agreedSalary ?? x.entry.demandedSalary);
    }, 0);

    const filtered = entriesList
      .filter(({ entry, player }) => {
        if (contractFilterPos === 'P' && player.primaryPosition !== 'P') return false;
        if (contractFilterPos === 'B' && player.primaryPosition === 'P') return false;
        if (contractOnlyUnresolved && entry.resolved) return false;
        return true;
      })
      .sort((a, b) => {
        switch (contractSort) {
          case 'DEMAND':
            return b.entry.demandedSalary - a.entry.demandedSalary;
          case 'CURRENT':
            return b.entry.currentSalary - a.entry.currentSalary;
          case 'OVR':
            return calcPlayerOverall(b.player) - calcPlayerOverall(a.player);
          case 'AGE':
            return a.player.age - b.player.age;
        }
      });

    const activeRow =
      filtered.find((x) => x.player.id === selectedContractId) ??
      filtered.find((x) => !x.entry.resolved) ??
      filtered[0] ??
      entriesList[0] ??
      null;

    const formatSeasonBrief = (p: (typeof userRoster)[number]) => {
      if (p.primaryPosition === 'P') {
        const sp = p.seasonStats.pitching;
        return `${sp.games}登 ${sp.wins}勝${sp.losses}敗 防${formatEra(sp.earnedRuns, sp.outsPitched)}`;
      }
      const sb = p.seasonStats.batting;
      return `${sb.games}試 ${formatAvg(sb.hits, sb.ab)} ${sb.hr}本${sb.rbi}点`;
    };

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
        {/* 上部1行バー：年俸総額・未交渉数・一括更改 */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-800 bg-slate-900/95 px-2.5 py-1.5 text-[11px] tabular-nums">
          <div className="flex flex-wrap items-center gap-2 font-black">
            <span className="text-amber-300">未交渉 {unresolvedCount}名</span>
            <span className="text-slate-300">
              総年俸 {formatMoneyShort(totalCurrentSalary)} →{' '}
              <strong
                className={
                  totalProjectedSalary > totalCurrentSalary ? 'text-rose-300' : 'text-emerald-300'
                }
              >
                {formatMoneyShort(totalProjectedSalary)}
              </strong>
            </span>
          </div>
          <button
            type="button"
            disabled={unresolvedCount === 0}
            onClick={async () => {
              const count = await renewAllContracts();
              notify(`${count}名を一括更改しました`);
            }}
            className="h-7 rounded-lg bg-emerald-500 px-2.5 text-[11px] font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
          >
            残りを一括更改
          </button>
        </div>

        {/* 上部固定：パワプロ風 選択選手交渉カード */}
        {activeRow && (() => {
          const { entry, player: p } = activeRow;
          const isP = p.primaryPosition === 'P' && Boolean(p.pitcher);
          const mult = contractMultipliers[p.id] ?? 1.0;
          const offerSalary = Math.max(500, Math.round((entry.demandedSalary * mult) / 50) * 50);
          const diff = entry.demandedSalary - entry.currentSalary;

          return (
            <section className="shrink-0 rounded-xl border-2 border-sky-500/55 bg-slate-900/95 p-2 shadow-lg">
              {/* 1行目：選手名・基本情報・今季成績・詳細 */}
              <div className="flex items-center justify-between gap-1 border-b border-slate-800 pb-1">
                <div className="flex min-w-0 flex-wrap items-center gap-1">
                  <PowerproRankLetter value={calcPlayerOverall(p)} />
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
                    {p.age}歳
                  </span>
                  <AbilityTypeBadge player={p} compact />
                  <GrowthPhaseBadge player={p} showType={false} compact />
                </div>
                <button
                  type="button"
                  onClick={() => openPlayerModal(p.id)}
                  className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded bg-sky-500 px-2 text-[10px] font-black text-slate-950 hover:bg-sky-400"
                >
                  <Eye className="h-3 w-3" />
                  詳細
                </button>
              </div>

              {/* 2行目：今季成績 ＋ 能力1行要約 */}
              <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[10px] tabular-nums">
                <span className="font-bold text-emerald-300">今季: {formatSeasonBrief(p)}</span>
                {isP && p.pitcher ? (
                  <div className="flex items-center gap-1.5 font-black">
                    <span className="text-white">{p.pitcher.velocity}km</span>
                    <span>
                      コ<PowerproRankValue value={p.pitcher.control} compact />
                    </span>
                    <span>
                      ス<PowerproRankValue value={p.pitcher.stamina} compact />
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 font-black">
                    <TrajectoryArrow level={p.batter.trajectory} />
                    <span>ミ</span>
                    <PowerproRankLetter value={p.batter.contact} />
                    <span>パ</span>
                    <PowerproRankLetter value={p.batter.power} />
                    <span>走</span>
                    <PowerproRankLetter value={p.batter.speed} />
                    <span>肩</span>
                    <PowerproRankLetter value={p.batter.arm} />
                    <span>守</span>
                    <PowerproRankLetter value={p.batter.fielding} />
                  </div>
                )}
              </div>

              {/* 3行目：年俸提示＆更改／戦力外ボタン */}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-800 pt-1.5 text-xs tabular-nums">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="text-slate-400">
                    現 <strong className="text-slate-200">{formatMoneyShort(entry.currentSalary)}</strong>
                  </span>
                  <span className="text-slate-500">→</span>
                  <span className="text-slate-400">
                    要求{' '}
                    <strong className="text-amber-300">
                      {formatMoneyShort(entry.demandedSalary)}
                    </strong>
                    <span
                      className={`ml-0.5 text-[10px] font-bold ${
                        diff > 0 ? 'text-rose-300' : diff < 0 ? 'text-sky-300' : 'text-slate-500'
                      }`}
                    >
                      ({diff >= 0 ? '+' : ''}
                      {formatMoneyShort(diff)})
                    </span>
                  </span>
                </div>

                {entry.resolved ? (
                  <span className="text-[11px] font-black text-emerald-300">
                    {entry.decision === 'RENEWED'
                      ? `✓ 更改済 (${formatMoneyShort(entry.agreedSalary ?? p.salary)})`
                      : '戦力外通告済'}
                  </span>
                ) : (
                  <div className="flex flex-wrap items-center gap-1">
                    {[
                      { m: 0.85, label: '-15%' },
                      { m: 0.92, label: '-8%' },
                      { m: 1.0, label: '要求' },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() =>
                          setContractMultipliers((prev) => ({ ...prev, [p.id]: opt.m }))
                        }
                        className={`h-7 rounded px-1.5 text-[10px] font-black ${
                          mult === opt.m
                            ? 'bg-sky-500 text-slate-950'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await negotiateContract(p.id, offerSalary);
                        notify(res.message);
                      }}
                      className="h-7 rounded-lg bg-emerald-500 px-2.5 text-[11px] font-black text-slate-950 hover:bg-emerald-400"
                    >
                      {formatMoneyShort(offerSalary)}更改
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await releasePlayer(p.id);
                        notify(res.message);
                      }}
                      className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-red-500/50 bg-red-500/15 px-2 text-[10px] font-black text-red-200 hover:bg-red-500/25"
                    >
                      <UserMinus className="h-3 w-3" />
                      戦力外
                    </button>
                  </div>
                )}
              </div>
            </section>
          );
        })()}

        {/* フィルタ＆ソート1行 */}
        <div className="flex shrink-0 items-center justify-between gap-1">
          <div className="flex gap-0.5">
            {(
              [
                ['ALL', '全員'],
                ['P', '投手'],
                ['B', '野手'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setContractFilterPos(val)}
                className={`h-6 rounded-t-md px-2 text-[10px] font-black ${
                  contractFilterPos === val
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-900 text-slate-400 ring-1 ring-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setContractOnlyUnresolved((v) => !v)}
              className={`h-6 rounded border px-1.5 text-[10px] font-black ${
                contractOnlyUnresolved
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              {contractOnlyUnresolved ? '未のみ' : '全て'}
            </button>
            <div className="inline-flex h-6 items-center gap-0.5 rounded border border-slate-800 bg-slate-900 px-1">
              <ArrowUpDown className="h-2.5 w-2.5 text-slate-400" />
              <select
                aria-label="契約更改並び替え"
                value={contractSort}
                onChange={(e) => setContractSort(e.target.value as typeof contractSort)}
                className="bg-transparent text-[10px] font-bold text-slate-200 focus:outline-none"
              >
                <option value="DEMAND" className="bg-slate-900">
                  要求順
                </option>
                <option value="CURRENT" className="bg-slate-900">
                  現年俸順
                </option>
                <option value="OVR" className="bg-slate-900">
                  総合順
                </option>
                <option value="AGE" className="bg-slate-900">
                  年齢順
                </option>
              </select>
            </div>
          </div>
        </div>

        {/* 下部：パワプロ式 契約更改一覧テーブル（単一スクロール） */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/95">
          <div
            className={`shrink-0 border-b border-slate-700 bg-slate-950/95 py-1 text-[10px] font-bold text-slate-400 ${CONTRACT_TABLE_GRID}`}
          >
            <div className="text-center">状</div>
            <div>名前</div>
            <div className="text-center">齢</div>
            <div>今季成績</div>
            <div className="text-right">現年俸</div>
            <div className="text-right">要求(差)</div>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-slate-800/70 overflow-y-auto overscroll-contain">
            {filtered.map(({ entry, player: p }) => {
              const isSelected = activeRow?.player.id === p.id;
              const diff = entry.demandedSalary - entry.currentSalary;
              const statusBadge = !entry.resolved ? (
                <span className="rounded bg-amber-500/25 px-1 text-[9px] font-black text-amber-300">
                  未
                </span>
              ) : entry.decision === 'RENEWED' ? (
                <span className="rounded bg-emerald-500/25 px-1 text-[9px] font-black text-emerald-300">
                  済
                </span>
              ) : (
                <span className="rounded bg-rose-500/25 px-1 text-[9px] font-black text-rose-300">
                  外
                </span>
              );

              return (
                <div
                  key={p.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedContractId(p.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedContractId(p.id);
                    }
                  }}
                  className={`cursor-pointer items-center py-1 text-xs tabular-nums transition ${CONTRACT_TABLE_GRID} ${
                    isSelected
                      ? 'bg-sky-500/20 ring-1 ring-inset ring-amber-400/80'
                      : entry.resolved
                        ? 'bg-slate-950/45 opacity-60 hover:bg-slate-900/60'
                        : 'hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex justify-center">{statusBadge}</div>
                  <div className="min-w-0">
                    <PlayerNamePlate
                      player={p}
                      label={getShortPlayerName(p.name, p.isForeign)}
                      className="w-full px-1 py-0.5 text-[11px] leading-tight sm:px-1.5 sm:text-xs"
                    />
                  </div>
                  <div className="text-center text-[10px] font-bold text-slate-400">{p.age}</div>
                  <div className="truncate text-[10px] text-slate-300">{formatSeasonBrief(p)}</div>
                  <div className="text-right text-[10px] text-slate-400">
                    {formatMoneyShort(entry.currentSalary)}
                  </div>
                  <div className="text-right text-[10px] font-black">
                    <span className="text-amber-300">
                      {formatMoneyShort(entry.agreedSalary ?? entry.demandedSalary)}
                    </span>
                    <span
                      className={`ml-0.5 text-[9px] ${
                        diff > 0 ? 'text-rose-300' : diff < 0 ? 'text-sky-300' : 'text-slate-500'
                      }`}
                    >
                      {diff > 0 ? `+${formatMoneyShort(diff)}` : diff < 0 ? formatMoneyShort(diff) : '±0'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
      {/* 1行スリムヘッダー */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 rounded-xl border border-slate-800 bg-slate-900/90 px-2.5 py-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <h1 className="truncate text-xs font-black text-white sm:text-sm">
            {isOffseason ? `${game.year}年 ストーブリーグ` : 'フロント補強'}
          </h1>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-black tabular-nums text-emerald-300">
            {formatMoneyShort(userTeam.finance.funds)}
          </span>
          {!isOffseason && (
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-black ${
                deadline.allowed
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {deadline.deadlineLabel}
            </span>
          )}
          {inDeficit && (
            <span className="inline-flex items-center gap-0.5 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-black text-red-300">
              <ShieldAlert className="h-3 w-3" />
              赤字制限
            </span>
          )}
        </div>

        {/* オフシーズン：次日程へボタン */}
        {isOffseason && nextMeta ? (
          <button
            type="button"
            disabled={isSimulating}
            onClick={async () => {
              const res = await advanceStoveLeagueStage();
              notify(res.message);
            }}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-amber-400 px-2.5 text-[11px] font-black text-slate-950 hover:bg-amber-300 disabled:opacity-50"
          >
            <span>次：{nextMeta.shortLabel}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        ) : isOffseason ? (
          <button
            type="button"
            disabled={isSimulating}
            onClick={async () => {
              await proceedToNextSeason();
              showToast(`${game.year + 1}年シーズン開幕！`);
              navigate('/home');
            }}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-emerald-500 px-3 text-[11px] font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {game.year + 1}年開幕
          </button>
        ) : null}
      </div>

      {/* オフシーズン：超コンパクト7ステージバー（1行） */}
      {isOffseason && (
        <div className="grid shrink-0 grid-cols-7 gap-0.5 rounded-lg border border-slate-800 bg-slate-950/90 p-1">
          {OFFSEASON_STAGE_ORDER.map((st, idx) => {
            const meta = OFFSEASON_STAGE_META[st];
            const isDone = idx < currentStageIdx;
            const isCurrent = idx === currentStageIdx;
            return (
              <div
                key={st}
                className={`rounded px-0.5 py-0.5 text-center ${
                  isCurrent
                    ? 'bg-emerald-500/25 text-white ring-1 ring-emerald-400'
                    : isDone
                      ? 'text-slate-500'
                      : 'text-slate-600'
                }`}
              >
                <div className="flex items-center justify-center gap-0.5 text-[8px] font-bold">
                  {isDone ? (
                    <CheckCircle2 className="h-2.5 w-2.5 text-emerald-400" />
                  ) : !isCurrent ? (
                    <Lock className="h-2 w-2" />
                  ) : null}
                  <span className="truncate text-[9px] font-black">{meta.shortLabel}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* シーズン中（ストーブリーグ前）：3分離タブ */}
      {!isOffseason && (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          <div className="grid shrink-0 grid-cols-3 gap-1 rounded-lg border border-slate-800 bg-slate-900 p-0.5">
            {[
              { id: 'TRADE' as const, label: 'トレード', icon: ArrowLeftRight },
              { id: 'FOREIGN' as const, label: '外国人獲得', icon: Globe2 },
              { id: 'FREE_AGENTS' as const, label: '自由契約', icon: UserCheck },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setInSeasonTab(t.id)}
                  className={`inline-flex h-7 items-center justify-center gap-1 rounded-md text-[11px] font-black ${
                    inSeasonTab === t.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
          {inSeasonTab === 'TRADE' && renderTradePanel()}
          {inSeasonTab === 'FOREIGN' && renderForeignMarketPanel()}
          {inSeasonTab === 'FREE_AGENTS' && renderFreeAgentsMarketPanel()}
        </div>
      )}

      {/* オフ日程1〜5 */}
      {isOffseason && currentStage === 'DRAFT' && renderDraftPanel()}
      {isOffseason && currentStage === 'CONTRACTS' && renderContractsPanel()}
      {isOffseason && currentStage === 'FA' && renderFaMarketPanel()}
      {isOffseason && currentStage === 'FREE_AGENTS' && renderFreeAgentsMarketPanel()}
      {isOffseason && currentStage === 'FOREIGN_PLAYERS' && renderForeignMarketPanel()}

      {/* オフ日程6: ウィンターリーグ（1画面フィット・下部リスト内のみスクロール） */}
      {isOffseason && currentStage === 'WINTER_LEAGUE' && (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          <div className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-xs">
            <span className="inline-flex items-center gap-1 font-black text-cyan-200">
              <Plane className="h-3.5 w-3.5" />
              WL派遣（残 {wlRemaining}/{MAX_WINTER_LEAGUE_PER_YEAR}名）
            </span>
            <span className="text-[10px] text-cyan-200/80">
              {selectedLeague.name} / {formatMoneyShort(selectedLeague.cost)}
            </span>
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-7">
            {WINTER_LEAGUES.map((lg) => {
              const unlocked = lg.isUnlocked(userTeam, game.year);
              const selected = selectedLeagueId === lg.id;
              return (
                <button
                  key={lg.id}
                  type="button"
                  onClick={() => setSelectedLeagueId(lg.id)}
                  className={`rounded-lg border px-2 py-1 text-left transition ${
                    selected
                      ? 'border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400'
                      : unlocked
                        ? 'border-slate-800 bg-slate-900/90'
                        : 'border-slate-800/70 bg-slate-950/60 opacity-55'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[10px] font-black">
                    <span className="truncate text-white">{lg.name.replace('リーグ', '')}</span>
                    <span className="text-amber-300">{formatMoneyShort(lg.cost)}</span>
                  </div>
                  <div className="truncate text-[9px] text-slate-400">
                    {unlocked ? lg.effectSummary : `🔒${lg.unlockHint}`}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-xl border border-slate-800 bg-slate-900/90 p-1.5">
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {wlCandidates.slice(0, 30).map(({ player: p, elig }) => {
                const ovr = calcPlayerOverall(p);
                const canSend =
                  elig.eligible &&
                  isSelectedLeagueUnlocked &&
                  wlRemaining > 0 &&
                  userTeam.finance.funds >= selectedLeague.cost;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 ${
                      elig.eligible
                        ? 'border-slate-800 bg-slate-950/80'
                        : 'border-slate-800/60 bg-slate-950/40 opacity-55'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <PowerproRankLetter value={ovr} />
                      <button type="button" onClick={() => openPlayerModal(p.id)} className="min-w-0">
                        <PlayerNamePlate
                          player={p}
                          label={getShortPlayerName(p.name, p.isForeign)}
                          className="px-1.5 py-0.5 text-[11px]"
                        />
                      </button>
                      <span className="text-[10px] text-slate-400">{p.age}歳</span>
                      <GrowthPhaseBadge player={p} showType={false} compact />
                    </div>
                    <button
                      type="button"
                      disabled={!canSend}
                      onClick={async () => {
                        const res = await dispatchWinterLeague(p.id, selectedLeague.id);
                        if (res.ok && res.summary) notify(res.summary);
                        else if (res.reason) notify(res.reason);
                      }}
                      className="shrink-0 rounded bg-cyan-500 px-2 py-1 text-[10px] font-black text-slate-950 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      {!elig.eligible
                        ? elig.reason
                        : !isSelectedLeagueUnlocked
                          ? '未解放'
                          : wlRemaining <= 0
                            ? '枠終了'
                            : '派遣'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* オフ日程7: 春季キャンプ（1画面フィット） */}
      {isOffseason && currentStage === 'SPRING_CAMP' && (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          {off.preEntryGrowthEvents.length > 0 && (
            <div className="shrink-0 space-y-1 rounded-xl border border-amber-400/50 bg-amber-500/15 p-2 text-xs">
              <div className="flex items-center gap-1 text-[11px] font-black text-amber-300">
                <Sparkles className="h-3.5 w-3.5" />
                入団前の急成長
              </div>
              {off.preEntryGrowthEvents.map((ev, idx) => (
                <div key={idx} className="text-[11px] font-bold text-amber-100">
                  {ev}
                </div>
              ))}
            </div>
          )}
          {renderTradePanel()}
        </div>
      )}
    </div>
  );
}
