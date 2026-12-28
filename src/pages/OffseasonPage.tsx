import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  CalendarX2,
  CheckCircle2,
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
  GrowthPhaseBadge,
  PlayerNamePlate,
  PowerproRankLetter,
} from '../components/player/PowerproVisuals';
import {
  getIchiGunForeignStatus,
  getTeamPlayers,
  MAX_ICHI_GUN_FOREIGN_BY_ROLE,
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

  // シーズン中（ストーブリーグ前）の3分離タブ：トレード / 外国人獲得 / 自由契約獲得
  const [inSeasonTab, setInSeasonTab] = useState<'TRADE' | 'FOREIGN' | 'FREE_AGENTS'>('TRADE');
  const [contractMultipliers, setContractMultipliers] = useState<Record<string, number>>({});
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
  const [lastBanner, setLastBanner] = useState<string | null>(null);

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

  // 自球団ポジション人数内訳（パワプロ風ドラフト上部バー用）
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

  const unresolvedContracts = Object.values(off.contracts).filter((c) => !c.resolved).length;
  const currentStage = off.stage ?? 'DRAFT';
  const currentStageIdx = OFFSEASON_STAGE_ORDER.indexOf(currentStage);
  const nextStage =
    currentStageIdx >= 0 && currentStageIdx < OFFSEASON_STAGE_ORDER.length - 1
      ? OFFSEASON_STAGE_ORDER[currentStageIdx + 1]
      : null;
  const currentMeta = OFFSEASON_STAGE_META[currentStage];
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

  const notify = (msg: string) => {
    setLastBanner(msg);
    showToast(msg);
  };

  /** 共通：トレード交渉パネル（シーズン中 7/31期限内 ＆ 春季キャンプで使用） */
  const renderTradePanel = () => (
    <div className="space-y-3">
      {!deadline.allowed && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3.5 py-2.5 text-xs font-bold text-rose-200">
          <CalendarX2 className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{deadline.reason}</span>
        </div>
      )}

      <div className="rounded-xl border border-slate-800 bg-slate-900/95 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-400">交渉相手球団:</span>
            <select
              aria-label="トレード相手球団"
              value={activeTradeTeamId}
              onChange={(e) => {
                setTradeTeamId(e.target.value);
                setTargetId(null);
              }}
              className="h-8 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs font-bold text-white"
            >
              {otherTeamIds.map((id) => (
                <option key={id} value={id}>
                  {game.teams[id].name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            {tradeAssessment && (
              <span
                className={`rounded-lg px-2.5 py-1 text-xs font-black ${
                  tradeAssessment.verdict === 'LIKELY'
                    ? 'bg-emerald-500/25 text-emerald-200'
                    : tradeAssessment.verdict === 'FAIR'
                      ? 'bg-sky-500/25 text-sky-200'
                      : tradeAssessment.verdict === 'TOUGH'
                        ? 'bg-amber-500/25 text-amber-200'
                        : 'bg-rose-500/25 text-rose-200'
                }`}
              >
                {tradeAssessment.label}（提示{tradeAssessment.offerScore.toFixed(0)} vs 希望
                {tradeAssessment.targetScore.toFixed(0)}）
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
              className="inline-flex h-9 items-center gap-1 rounded-xl bg-emerald-500 px-3.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              {deadline.allowed ? 'トレードを申し込む' : '補強期限終了'}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-slate-900/90 p-3">
          <div className="mb-2 flex items-center justify-between text-xs font-black text-amber-200">
            <span>自球団の放出候補（1〜2名選択中：{offerIds.length}/2）</span>
            {offerIds.length > 0 && (
              <button
                type="button"
                onClick={() => setOfferIds([])}
                className="text-[11px] font-bold text-slate-400 underline"
              >
                解除
              </button>
            )}
          </div>
          <div className="max-h-[360px] space-y-1 overflow-y-auto pr-1">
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
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition ${
                    selected
                      ? 'border-amber-400 bg-amber-500/20 ring-1 ring-amber-400'
                      : 'border-slate-800 bg-slate-950/75 hover:border-slate-600'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <PowerproRankLetter value={calcPlayerOverall(p)} />
                    <PlayerNamePlate
                      player={p}
                      label={getShortPlayerName(p.name, p.isForeign)}
                      className="px-1.5 py-0.5 text-xs"
                    />
                    <span className="text-[10px] text-slate-400">{p.age}歳</span>
                    <GrowthPhaseBadge player={p} showType={false} compact />
                  </div>
                  <span className="shrink-0 text-[10px] font-bold tabular-nums text-slate-300">
                    価値 {evaluateTradeValue(p).toFixed(0)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/90 p-3">
          <div className="mb-2 flex items-center justify-between text-xs font-black text-sky-200">
            <span>{game.teams[activeTradeTeamId]?.name} の獲得希望選手（1名選択）</span>
            <span className="text-[10px] font-normal text-slate-400">ダブルタップで詳細</span>
          </div>
          <div className="max-h-[360px] space-y-1 overflow-y-auto pr-1">
            {oppRoster.map((p) => {
              const selected = targetId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setTargetId((prev) => (prev === p.id ? null : p.id))}
                  onDoubleClick={() => openPlayerModal(p.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition ${
                    selected
                      ? 'border-sky-400 bg-sky-500/20 ring-1 ring-sky-400'
                      : 'border-slate-800 bg-slate-950/75 hover:border-slate-600'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <PowerproRankLetter value={calcPlayerOverall(p)} />
                    <PlayerNamePlate
                      player={p}
                      label={getShortPlayerName(p.name, p.isForeign)}
                      className="px-1.5 py-0.5 text-xs"
                    />
                    <span className="text-[10px] text-slate-400">{p.age}歳</span>
                    <GrowthPhaseBadge player={p} showType={false} compact />
                  </div>
                  <span className="shrink-0 text-[10px] font-bold tabular-nums text-sky-200">
                    価値 {evaluateTradeValue(p).toFixed(0)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );

  /** ⑤⑥ 練習画面モデルの一覧表型：外国人選手獲得パネル（シーズン中＆オフ独立日程で共通） */
  const renderForeignMarketPanel = () => {
    const items: MarketRowItem[] = off.foreignCandidates.map((cand, idx) => ({
      id: cand.id,
      player: cand.player,
      isCompleted: cand.signed,
      primarySortScore: idx,
      costValue: cand.signingFee,
      subtitle: (
        <span>
          海外スカウト報告：<strong>{cand.scoutReport}</strong>（推定年俸 {formatMoney(cand.player.salary)}）
        </span>
      ),
      leftBadge: cand.signed ? (
        <span className="rounded bg-slate-700 px-1 py-0.5 text-[9px] font-black text-slate-300">
          済
        </span>
      ) : (
        <PowerproRankLetter value={calcPlayerOverall(cand.player)} />
      ),
      rightLabel: cand.signed ? (
        <span className="text-[10px] font-black text-slate-500">獲得済</span>
      ) : (
        <span className="text-[10px] font-black text-amber-300">{formatMoney(cand.signingFee)}</span>
      ),
    }));

    return (
      <div className="space-y-2.5">
        {!deadline.allowed && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3.5 py-2.5 text-xs font-bold text-rose-200">
            <CalendarX2 className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{deadline.reason}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-black text-white">
              <Globe2 className="h-4 w-4 text-sky-400" />
              外国人選手スカウト（網Lv.{scoutingLv}）
            </span>
            <span className="rounded-md border border-amber-400/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-black tabular-nums text-amber-200">
              1軍外国人枠：投{foreignStatus.pitchers}/{MAX_ICHI_GUN_FOREIGN_BY_ROLE}・野
              {foreignStatus.batters}/{MAX_ICHI_GUN_FOREIGN_BY_ROLE}（計{foreignStatus.total}/
              {MAX_ICHI_GUN_FOREIGN_TOTAL}）
            </span>
          </div>
          <button
            type="button"
            disabled={!deadline.allowed || userTeam.finance.funds < FOREIGN_SCOUT_REFRESH_COST}
            onClick={async () => {
              const res = await scoutNewForeignPlayers();
              notify(res.message);
            }}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/15 px-2.5 text-[11px] font-bold text-sky-200 hover:bg-sky-500/25 disabled:opacity-45"
          >
            <RefreshCw className="h-3 w-3" />
            現地視察更新（{formatMoney(FOREIGN_SCOUT_REFRESH_COST)}）
          </button>
        </div>

        <PlayerMarketBrowser
          items={items}
          rightColumnHeader="獲得費"
          emptyMessage="該当ポジションの外国人候補がいません"
          renderSelectedAction={(item) => {
            const cand = off.foreignCandidates.find((c) => c.id === item.id);
            if (!cand) return null;
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="tabular-nums text-slate-300">
                  獲得契約金：<strong className="text-amber-300">{formatMoney(cand.signingFee)}</strong>
                  <span className="ml-2 text-[11px] text-slate-400">
                    （年俸 {formatMoney(cand.player.salary)}・獲得後は2軍合流）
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
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  <Users className="h-3.5 w-3.5" />
                  {cand.signed
                    ? '獲得済み'
                    : !deadline.allowed
                      ? '補強期限終了'
                      : `${formatMoney(cand.signingFee)}で獲得する`}
                </button>
              </div>
            );
          }}
        />
      </div>
    );
  };

  /** ⑤⑥ 練習画面モデルの一覧表型：自由契約選手獲得パネル（独立） */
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
        subtitle: (
          <span>
            戦力外・トライアウト市場選手（プロ{p.proYears}年目・格安契約で獲得可能）
          </span>
        ),
        leftBadge: <PowerproRankLetter value={calcPlayerOverall(p)} />,
        rightLabel: <span className="text-[10px] font-black text-sky-300">{formatMoney(cost)}</span>,
      };
    });

    return (
      <div className="space-y-2.5">
        {!deadline.allowed && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3.5 py-2.5 text-xs font-bold text-rose-200">
            <CalendarX2 className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{deadline.reason}</span>
          </div>
        )}

        <div className="rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs text-slate-300">
          <strong className="text-white">自由契約・トライアウト選手獲得：</strong>
          他球団の戦力外選手（{poolPlayers.length}名）を格安年俸で即戦力・控え補強できます。
        </div>

        <PlayerMarketBrowser
          items={items}
          rightColumnHeader="獲得額"
          onOpenDetail={openPlayerModal}
          showAvailableOnlyToggle={false}
          emptyMessage="現在、自由契約市場に獲得可能な選手はいません（オフの契約更改後に追加されます）"
          renderSelectedAction={(item) => {
            const p = item.player;
            const cost = Math.max(500, Math.min(p.salary, 1500));
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="tabular-nums text-slate-300">
                  獲得年俸：<strong className="text-sky-300">{formatMoney(cost)}</strong>
                  <span className="ml-2 text-[11px] text-slate-400">（即座に自球団へ入団）</span>
                </div>
                <button
                  type="button"
                  disabled={!deadline.allowed || userTeam.finance.funds < cost}
                  onClick={async () => {
                    const res = await acquireFreeAgent(p.id);
                    notify(res.message);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 text-xs font-black text-slate-950 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  {!deadline.allowed ? '補強期限終了' : `${formatMoney(cost)}で獲得する`}
                </button>
              </div>
            );
          }}
        />
      </div>
    );
  };

  /** ⑤⑥ 練習画面モデルの一覧表型：FA交渉パネル（独立） */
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
              元所属：<strong>{fromTeam?.name ?? '-'}</strong> ・ FAランク
              <strong className="mx-0.5 text-amber-300">{fa.rank}</strong>
              {fa.compensationFee > 0
                ? `（金銭補償 ${formatMoney(fa.compensationFee)}）`
                : '（補償不要）'}
            </span>
          ),
          leftBadge: (
            <span className={`rounded border px-1 py-0.5 text-[9px] font-black ${rankCls}`}>
              FA-{fa.rank}
            </span>
          ),
          rightLabel: signedTeam ? (
            <span className="text-[10px] font-black text-sky-300">{signedTeam.shortName}済</span>
          ) : (
            <span className="text-[10px] font-black text-amber-300">
              {formatMoney(fa.demandedSalary)}
            </span>
          ),
        };
        return row;
      })
      .filter((x): x is MarketRowItem => x !== null);

    return (
      <div className="space-y-2.5">
        <div className="rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs text-slate-300">
          <strong className="text-white">FA交渉（11月下旬）：</strong>
          A/Bランク獲得時は元球団へ金銭補償が発生します。日程を次へ進めると未契約FAは他球団へ確定します。
        </div>

        <PlayerMarketBrowser
          items={items}
          rightColumnHeader="要求年俸"
          onOpenDetail={openPlayerModal}
          emptyMessage="FA宣言選手はいません"
          renderSelectedAction={(item) => {
            const fa = off.faMarket.find((f) => f.playerId === item.id);
            if (!fa) return null;
            if (fa.signedByTeamId) {
              return (
                <div className="text-xs font-black text-sky-300">
                  ✓ 契約確定：{game.teams[fa.signedByTeamId]?.name}
                </div>
              );
            }
            const mult = faMultipliers[fa.playerId] ?? 1.0;
            const offer = Math.round((fa.demandedSalary * mult) / 100) * 100;
            const totalCost = offer + fa.compensationFee;
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-400">提示条件:</span>
                  {[
                    { m: 1.0, label: '標準' },
                    { m: 1.15, label: '+15%' },
                    { m: 1.3, label: '+30%本気' },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() =>
                        setFaMultipliers((prev) => ({ ...prev, [fa.playerId]: opt.m }))
                      }
                      className={`h-7 rounded-md px-2 text-[10px] font-black ${
                        mult === opt.m
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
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
                  className="h-8 rounded-lg bg-emerald-500 px-3.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  計{formatMoney(totalCost)}で交渉する
                </button>
              </div>
            );
          }}
        />
      </div>
    );
  };

  /** ④ パワプロ風ドラフト会議パネル（資金バー・自チームポジション内訳・64名一覧表＆上部詳細） */
  const renderDraftPanel = () => {
    const signingBonus = DRAFT_SIGNING_BONUSES[off.draftRound] ?? 1500;
    const remainingFunds = userTeam.finance.funds - (off.draftCompleted ? 0 : signingBonus);
    const remainingCount = off.draftProspects.filter((pr) => !pr.draftedByTeamId).length;
    const sCount = off.draftProspects.filter((pr) => pr.scoutGrade === 'S').length;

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
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span>
              {ORIGIN_LABELS[pr.origin]}・<strong>「{pr.nickname}」</strong>
            </span>
            <span className="text-[10px] text-slate-400">
              {scoutingLv < 2
                ? '※スカウト網Lv2で能力タイプ・Lv3で成長タイプ開示'
                : scoutingLv < 3
                  ? '※スカウト網Lv3で成長タイプ開示'
                  : '✓ スカウト網Lv3+ 完全調査済'}
            </span>
          </div>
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
      <div className="space-y-2.5">
        {/* パワプロ再現：資金 − 契約金 ＝ 残金 ＆ 候補残数バー */}
        <div className="rounded-xl border border-amber-400/45 bg-gradient-to-r from-amber-500/15 via-slate-900 to-slate-950 p-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 font-black tabular-nums">
              <span className="rounded-lg bg-amber-400 px-2 py-0.5 text-slate-950">
                {off.draftCompleted ? 'ドラフト完了' : `第${off.draftRound}巡選択`}
              </span>
              <span className="text-slate-200">
                資金 {formatMoney(userTeam.finance.funds)}
                {!off.draftCompleted && (
                  <>
                    {' '}− 契約金 <span className="text-rose-300">{formatMoney(signingBonus)}</span> ＝{' '}
                    <span className={remainingFunds < 0 ? 'text-red-400' : 'text-emerald-300'}>
                      残 {formatMoney(remainingFunds)}
                    </span>
                  </>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-black tabular-nums text-sky-200">
                候補 {remainingCount}/{off.draftProspects.length}人（評価S:{sCount}）
              </span>
              {!off.draftCompleted && (
                <button
                  type="button"
                  onClick={async () => {
                    await finishDraft();
                    notify('ドラフト会議の選択を終了しました');
                  }}
                  className="h-7 rounded-lg border border-slate-600 bg-slate-900 px-2.5 text-[11px] font-bold text-slate-200 hover:border-amber-400"
                >
                  選択終了
                </button>
              )}
            </div>
          </div>

          {/* パワプロ再現：自球団のポジション別現在人数バー */}
          <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-800/90 pt-2 text-[10px] font-black tabular-nums">
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-white">
              自球団 計{userRoster.length}/70人
            </span>
            <span className="rounded bg-rose-500/25 px-1.5 py-0.5 text-rose-200">
              投 {posCounts.P}
            </span>
            <span className="rounded bg-sky-500/25 px-1.5 py-0.5 text-sky-200">
              捕 {posCounts.C}
            </span>
            <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-amber-200">
              一 {posCounts['1B']}
            </span>
            <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-amber-200">
              二 {posCounts['2B']}
            </span>
            <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-amber-200">
              三 {posCounts['3B']}
            </span>
            <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-amber-200">
              遊 {posCounts.SS}
            </span>
            <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 text-emerald-200">
              外 {posCounts.OF}
            </span>
          </div>
        </div>

        {off.draftLog.length > 0 && (
          <div className="space-y-0.5 rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2 text-[11px]">
            {off.draftLog.slice(0, 3).map((line, i) => (
              <div key={i} className={i === 0 ? 'font-black text-emerald-300' : 'text-slate-400'}>
                {line}
              </div>
            ))}
          </div>
        )}

        {/* パワプロ式一覧表＆上部詳細プレビュー（2ステップ指名） */}
        <PlayerMarketBrowser
          items={items}
          rightColumnHeader="出身/済"
          listHeightClass="max-h-[430px]"
          renderSelectedAction={(item) => {
            const pr = off.draftProspects.find((x) => x.id === item.id);
            if (!pr) return null;
            const draftedTeam = pr.draftedByTeamId ? game.teams[pr.draftedByTeamId] : null;
            if (draftedTeam) {
              return (
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-400">
                    {pr.draftRound}位指名済み
                  </span>
                  <TeamChip
                    shortName={draftedTeam.shortName}
                    color={draftedTeam.primaryColor}
                    name={draftedTeam.name}
                  />
                </div>
              );
            }
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[11px] text-slate-300">
                  {off.draftRound === 1
                    ? '1巡目は12球団同時入札（競合時は抽選・外れ1位再指名可）'
                    : `${off.draftRound}巡目ウェーバー指名（契約金 ${formatMoney(signingBonus)}）`}
                </span>
                <button
                  type="button"
                  disabled={off.draftCompleted}
                  onClick={async () => {
                    const res = await draftPick(pr.id);
                    notify(res.message);
                  }}
                  className="h-8 rounded-lg bg-emerald-500 px-4 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  {off.draftCompleted
                    ? 'ドラフト終了'
                    : off.draftRound === 1
                      ? 'この選手を1位入札する'
                      : `この選手を${off.draftRound}位指名する`}
                </button>
              </div>
            );
          }}
        />
      </div>
    );
  };

  return (
    <div className="space-y-3.5">
      {/* ヘッダー帯 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900/90 p-3 sm:p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-black text-white sm:text-xl">
              {isOffseason
                ? `${game.year}年 ストーブリーグ（不可逆日程進行）`
                : 'シーズン中 フロント補強'}
            </h1>
            <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-bold text-slate-300 tabular-nums">
              支配下 {userRoster.length}名
            </span>
            {!isOffseason && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${
                  deadline.allowed
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {deadline.deadlineLabel}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
            保有資金：
            <strong className={userTeam.finance.funds < 0 ? 'text-red-400' : 'text-emerald-300'}>
              {formatMoney(userTeam.finance.funds)}
            </strong>{' '}
            ・ スカウト網 Lv.{scoutingLv} ・ 1軍外国人枠 {foreignStatus.total}/
            {MAX_ICHI_GUN_FOREIGN_TOTAL}（投{foreignStatus.pitchers}/野{foreignStatus.batters}）
          </p>
        </div>

        {/* オフシーズン：不可逆ステップ進行ボタン */}
        {isOffseason && nextMeta ? (
          <button
            type="button"
            disabled={isSimulating}
            onClick={async () => {
              const res = await advanceStoveLeagueStage();
              notify(res.message);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-black text-slate-950 shadow-lg shadow-amber-400/20 hover:bg-amber-300 disabled:opacity-50 sm:text-sm"
          >
            <span>
              次へ：{nextMeta.dateLabel}「{nextMeta.shortLabel}」
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        ) : isOffseason ? (
          <button
            type="button"
            disabled={isSimulating}
            onClick={async () => {
              await proceedToNextSeason();
              showToast(`${game.year + 1}年シーズンが開幕しました！`);
              navigate('/home');
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 disabled:opacity-50 sm:text-sm"
          >
            <Sparkles className="h-4 w-4" />
            {game.year + 1}年シーズン開幕！
          </button>
        ) : null}
      </div>

      {/* オフシーズン：パワプロ式7ステージ不可逆日程ステッパー（FA・自由契約・外国人を完全分離） */}
      {isOffseason && (
        <section className="rounded-2xl border border-slate-800 bg-slate-950/85 p-2.5">
          <div className="grid grid-cols-4 gap-1 sm:grid-cols-7">
            {OFFSEASON_STAGE_ORDER.map((st, idx) => {
              const meta = OFFSEASON_STAGE_META[st];
              const isDone = idx < currentStageIdx;
              const isCurrent = idx === currentStageIdx;
              return (
                <div
                  key={st}
                  className={`rounded-lg border px-1.5 py-1 text-center transition ${
                    isCurrent
                      ? 'border-emerald-400 bg-emerald-500/20 text-white ring-1 ring-emerald-400'
                      : isDone
                        ? 'border-slate-800 bg-slate-900/50 text-slate-500'
                        : 'border-slate-800/70 bg-slate-950/60 text-slate-500 opacity-70'
                  }`}
                >
                  <div className="flex items-center justify-center gap-0.5 text-[9px] font-bold">
                    {isDone ? (
                      <CheckCircle2 className="h-2.5 w-2.5 text-emerald-400" />
                    ) : !isCurrent ? (
                      <Lock className="h-2.5 w-2.5 text-slate-500" />
                    ) : null}
                    <span>{meta.dateLabel}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[10px] font-black">{meta.shortLabel}</div>
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 border-t border-slate-800/80 pt-1.5 text-[11px]">
            <span className="font-bold text-emerald-300">
              現在：{currentMeta.dateLabel}「{currentMeta.title}」
            </span>
            <span className="text-slate-400">
              {currentMeta.desc}（※進行すると前日程には戻れません）
            </span>
          </div>
        </section>
      )}

      {inDeficit && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
          <span>赤字ペナルティ中のため、FA獲得・外国人獲得が制限されています。</span>
        </div>
      )}

      {lastBanner && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{lastBanner}</span>
        </div>
      )}

      {/* ========================================================================
          シーズン中モード（ストーブリーグ前：トレード / 外国人獲得 / 自由契約獲得の3分離）
         ======================================================================== */}
      {!isOffseason && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
            {[
              { id: 'TRADE' as const, label: 'トレード交渉', icon: ArrowLeftRight },
              { id: 'FOREIGN' as const, label: '外国人選手獲得', icon: Globe2 },
              { id: 'FREE_AGENTS' as const, label: '自由契約獲得', icon: UserCheck },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setInSeasonTab(t.id)}
                  className={`inline-flex h-8 items-center justify-center gap-1 rounded-lg text-xs font-black ${
                    inSeasonTab === t.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
          {inSeasonTab === 'TRADE' && renderTradePanel()}
          {inSeasonTab === 'FOREIGN' && renderForeignMarketPanel()}
          {inSeasonTab === 'FREE_AGENTS' && renderFreeAgentsMarketPanel()}
        </div>
      )}

      {/* オフ日程1: ドラフト会議 */}
      {isOffseason && currentStage === 'DRAFT' && renderDraftPanel()}

      {/* オフ日程2: 契約更改・戦力外通告 */}
      {isOffseason && currentStage === 'CONTRACTS' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-xs">
            <div>
              <div className="font-black text-white">契約更改（未交渉 {unresolvedContracts}名）</div>
              <p className="text-[11px] text-slate-400">
                要求年俸の92%以上なら即合意。未交渉のまま次日程へ進むと全員要求通りで自動更改されます。
              </p>
            </div>
            <button
              type="button"
              disabled={unresolvedContracts === 0}
              onClick={async () => {
                const count = await renewAllContracts();
                notify(`未交渉の${count}名を要求年俸通りで一括更改しました`);
              }}
              className="h-9 rounded-xl bg-emerald-500 px-3.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
            >
              未交渉を全員一括更改
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {userRoster.map((p) => {
              const entry = off.contracts[p.id];
              if (!entry) return null;
              const mult = contractMultipliers[p.id] ?? 1.0;
              const offerSalary = Math.max(500, Math.round((entry.demandedSalary * mult) / 50) * 50);
              const diff = entry.demandedSalary - entry.currentSalary;
              const sp = p.seasonStats.pitching;
              const sb = p.seasonStats.batting;

              return (
                <div
                  key={p.id}
                  className={`rounded-xl border p-3 text-xs ${
                    entry.resolved
                      ? 'border-slate-800/60 bg-slate-950/50 opacity-65'
                      : 'border-slate-800 bg-slate-900/90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <PowerproRankLetter value={calcPlayerOverall(p)} />
                      <button type="button" onClick={() => openPlayerModal(p.id)} className="min-w-0">
                        <PlayerNamePlate
                          player={p}
                          label={getShortPlayerName(p.name, p.isForeign)}
                          className="px-1.5 py-0.5 text-xs"
                        />
                      </button>
                      <span className="text-[10px] text-slate-400">{p.age}歳</span>
                      <GrowthPhaseBadge player={p} showType={false} compact />
                    </div>
                    <span className="text-[10px] text-slate-400 tabular-nums">
                      {p.primaryPosition === 'P'
                        ? `${sp.games}登板 ${sp.wins}勝${sp.losses}敗 防${formatEra(sp.earnedRuns, sp.outsPitched)}`
                        : `${sb.games}試合 ${formatAvg(sb.hits, sb.ab)} ${sb.hr}本 ${sb.rbi}点`}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between rounded-lg bg-slate-950/75 px-2.5 py-1.5 tabular-nums">
                    <div>
                      <span className="text-[10px] text-slate-400">現年俸 </span>
                      <strong className="text-slate-200">{formatMoney(entry.currentSalary)}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400">要求 </span>
                      <strong className="text-amber-300">{formatMoney(entry.demandedSalary)}</strong>
                      <span
                        className={`ml-1 text-[10px] font-bold ${
                          diff > 0 ? 'text-rose-300' : diff < 0 ? 'text-sky-300' : 'text-slate-500'
                        }`}
                      >
                        ({diff >= 0 ? '+' : ''}
                        {formatMoney(diff)})
                      </span>
                    </div>
                  </div>

                  {entry.resolved ? (
                    <div className="mt-2 text-right text-[11px] font-black text-emerald-300">
                      {entry.decision === 'RENEWED'
                        ? `✓ 更改済（${formatMoney(entry.agreedSalary ?? p.salary)}）`
                        : '自由契約通告済'}
                    </div>
                  ) : (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex gap-1">
                        {[
                          { m: 0.85, label: '-15%' },
                          { m: 0.92, label: '-8%' },
                          { m: 1.0, label: '要求通り' },
                        ].map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() =>
                              setContractMultipliers((prev) => ({ ...prev, [p.id]: opt.m }))
                            }
                            className={`rounded px-2 py-1 text-[10px] font-bold ${
                              mult === opt.m
                                ? 'bg-sky-500 text-slate-950'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await negotiateContract(p.id, offerSalary);
                            notify(res.message);
                          }}
                          className="h-7 rounded-lg bg-emerald-500 px-2.5 text-[11px] font-black text-slate-950 hover:bg-emerald-400"
                        >
                          {formatMoney(offerSalary)}で更改
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await releasePlayer(p.id);
                            notify(res.message);
                          }}
                          className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-red-500/50 bg-red-500/15 px-2 text-[10px] font-bold text-red-200 hover:bg-red-500/25"
                        >
                          <UserMinus className="h-3 w-3" />
                          戦力外
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* オフ日程3: FA交渉（単独・一覧表型UI） */}
      {isOffseason && currentStage === 'FA' && renderFaMarketPanel()}

      {/* オフ日程4: 自由契約選手獲得（単独・一覧表型UI） */}
      {isOffseason && currentStage === 'FREE_AGENTS' && renderFreeAgentsMarketPanel()}

      {/* オフ日程5: 外国人選手獲得（単独・一覧表型UI） */}
      {isOffseason && currentStage === 'FOREIGN_PLAYERS' && renderForeignMarketPanel()}

      {/* オフ日程6: ウィンターリーグ派遣 */}
      {isOffseason && currentStage === 'WINTER_LEAGUE' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 p-3 text-xs text-cyan-100">
            <div>
              <div className="flex items-center gap-1.5 font-black text-cyan-300">
                <Plane className="h-4 w-4" />
                12月限定：ウィンターリーグ海外派遣（年最大4名・生涯1回）
              </div>
              <p className="mt-0.5 text-[11px] text-cyan-100/85">
                対象：全盛期前・総合74未満・日本人・健康な若手。※ドラフト4〜5位新人で「入団前の急成長」を狙う場合は派遣を控えてください。
              </p>
            </div>
            <div className="rounded-lg border border-cyan-400/50 bg-slate-950/80 px-3 py-1.5 text-center tabular-nums">
              <div className="text-[10px] text-cyan-300">今季 残派遣枠</div>
              <div className="text-base font-black text-white">
                {wlRemaining} / {MAX_WINTER_LEAGUE_PER_YEAR}名
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {WINTER_LEAGUES.map((lg) => {
              const unlocked = lg.isUnlocked(userTeam, game.year);
              const selected = selectedLeagueId === lg.id;
              return (
                <button
                  key={lg.id}
                  type="button"
                  onClick={() => setSelectedLeagueId(lg.id)}
                  className={`rounded-xl border p-3 text-left transition ${
                    selected
                      ? 'border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400'
                      : unlocked
                        ? 'border-slate-800 bg-slate-900/90 hover:border-slate-600'
                        : 'border-slate-800/70 bg-slate-950/60 opacity-65'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-white">{lg.name}</span>
                    <span className="text-[11px] font-black tabular-nums text-amber-300">
                      {formatMoney(lg.cost)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-sky-200">{lg.effectSummary}</p>
                  <div className="mt-1.5 flex items-center justify-between text-[10px]">
                    <span className={unlocked ? 'font-bold text-emerald-300' : 'font-bold text-rose-300'}>
                      {unlocked ? '✓ 解放済' : `🔒 ${lg.unlockHint}`}
                    </span>
                    <span className="text-slate-400">
                      基本ケガ率 {Math.round(lg.baseInjuryRisk * 100)}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {wlCandidates.slice(0, 24).map(({ player: p, elig }) => {
              const ovr = calcPlayerOverall(p);
              const canSend =
                elig.eligible &&
                isSelectedLeagueUnlocked &&
                wlRemaining > 0 &&
                userTeam.finance.funds >= selectedLeague.cost;
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${
                    elig.eligible
                      ? 'border-slate-800 bg-slate-900/90'
                      : 'border-slate-800/60 bg-slate-950/50 opacity-60'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <PowerproRankLetter value={ovr} />
                      <button type="button" onClick={() => openPlayerModal(p.id)} className="min-w-0">
                        <PlayerNamePlate
                          player={p}
                          label={getShortPlayerName(p.name, p.isForeign)}
                          className="px-1.5 py-0.5 text-xs"
                        />
                      </button>
                      <span className="text-[10px] font-bold text-slate-400">{p.age}歳</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <GrowthPhaseBadge player={p} showType compact />
                      <span className="text-[10px] text-slate-400 tabular-nums">総{ovr}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!canSend}
                    onClick={async () => {
                      const res = await dispatchWinterLeague(p.id, selectedLeague.id);
                      if (res.ok && res.summary) notify(res.summary);
                      else if (res.reason) notify(res.reason);
                    }}
                    className="shrink-0 rounded-lg bg-cyan-500 px-2.5 py-1.5 text-[11px] font-black text-slate-950 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500"
                  >
                    {!elig.eligible
                      ? elig.reason
                      : !isSelectedLeagueUnlocked
                        ? '未解放'
                        : wlRemaining <= 0
                          ? '枠終了'
                          : '派遣する'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* オフ日程7: 春季キャンプ（入団前の急成長発表・開幕前最終トレード） */}
      {isOffseason && currentStage === 'SPRING_CAMP' && (
        <div className="space-y-4">
          <section className="rounded-2xl border-2 border-amber-400/50 bg-gradient-to-br from-amber-500/15 via-slate-900 to-slate-950 p-4">
            <h2 className="flex items-center gap-1.5 text-sm font-black text-amber-300">
              <Sparkles className="h-4 w-4" />
              春季キャンプ直前レポート：「入団前の急成長」
            </h2>
            {off.preEntryGrowthEvents.length > 0 ? (
              <div className="mt-2 space-y-1.5">
                {off.preEntryGrowthEvents.map((ev, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-amber-400/40 bg-slate-950/75 px-3 py-2 text-xs font-black text-amber-200"
                  >
                    {ev}
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-slate-300">
                今オフは「入団前の急成長」該当者は発生しませんでした。（発生条件：前季Bクラス4位以下＋ドラフト4位以下で指名したウィンターリーグ未参加の新人）
              </p>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-black text-white">開幕前トレード最終調整</h2>
            {renderTradePanel()}
          </section>
        </div>
      )}
    </div>
  );
}
