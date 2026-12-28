import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Globe2,
  Lock,
  Plane,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserMinus,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { TeamChip } from '../components/common/RankBadge';
import {
  GrowthPhaseBadge,
  PlayerNamePlate,
  PowerproRankLetter,
  PowerproRankValue,
} from '../components/player/PowerproVisuals';
import { getTeamPlayers } from '../engine/aiManager';
import { isInDeficitPenalty } from '../engine/finance';
import {
  checkWinterLeagueEligibility,
  GROWTH_TYPE_LABELS,
  MAX_WINTER_LEAGUE_PER_YEAR,
  WINTER_LEAGUES,
} from '../engine/growth';
import {
  assessTradeProposal,
  DRAFT_SIGNING_BONUSES,
  ensureOffseasonState,
  evaluateTradeValue,
  FOREIGN_SCOUT_REFRESH_COST,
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
  PITCH_LABELS,
  POSITION_LABELS,
} from '../engine/rank';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';
import type { DraftProspect } from '../types/game';
import type { Position } from '../types/player';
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

function matchesPosFilter(pos: Position, filter: 'ALL' | 'P' | 'C' | 'IF' | 'OF'): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'P') return pos === 'P';
  if (filter === 'C') return pos === 'C';
  if (filter === 'IF') return pos === '1B' || pos === '2B' || pos === '3B' || pos === 'SS';
  return pos === 'LF' || pos === 'CF' || pos === 'RF';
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

  // シーズン中補強モード用タブ（オフシーズン中は不可逆ステージで制御するため不使用）
  const [inSeasonTab, setInSeasonTab] = useState<'TRADE' | 'FOREIGN'>('TRADE');
  const [draftPosFilter, setDraftPosFilter] = useState<'ALL' | 'P' | 'C' | 'IF' | 'OF'>('ALL');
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
  const userRoster = getTeamPlayers(userTeam.id, game.players).sort(
    (a, b) => calcPlayerOverall(b) - calcPlayerOverall(a),
  );
  const scoutingLv = userTeam.facilities.scouting;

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

  /** 共通：トレード交渉パネル（シーズン中＆春季キャンプで使用） */
  const renderTradePanel = () => (
    <div className="space-y-3">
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
              disabled={selectedOfferPlayers.length === 0 || !selectedTargetPlayer}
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
              トレードを申し込む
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

  /** 共通：助っ人外国人スカウトパネル（シーズン中＆12月自由契約・助っ人日程で使用） */
  const renderForeignPanel = () => (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-xs">
        <div>
          <div className="flex items-center gap-1.5 font-black text-white">
            <Users className="h-4 w-4 text-sky-400" />
            助っ人外国人候補（スカウト網 Lv.{scoutingLv}）
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            即戦力助っ人を獲得できます（獲得後は編成の1・2軍タブから登録）。
          </p>
        </div>
        <button
          type="button"
          disabled={userTeam.finance.funds < FOREIGN_SCOUT_REFRESH_COST}
          onClick={async () => {
            const res = await scoutNewForeignPlayers();
            notify(res.message);
          }}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/15 px-3 text-xs font-bold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          現地視察で更新（{formatMoney(FOREIGN_SCOUT_REFRESH_COST)}）
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
        {off.foreignCandidates.map((cand) => {
          const p = cand.player;
          const isP = p.primaryPosition === 'P' && Boolean(p.pitcher);
          return (
            <div
              key={cand.id}
              className={`flex flex-col justify-between rounded-xl border p-3 text-xs ${
                cand.signed
                  ? 'border-slate-800/60 bg-slate-950/50 opacity-55'
                  : 'border-slate-800 bg-slate-900/90'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <PowerproRankLetter value={calcPlayerOverall(p)} />
                    <PlayerNamePlate player={p} label={p.name} className="px-1.5 py-0.5 text-xs" />
                  </div>
                  <span className="text-[10px] font-bold text-slate-400">
                    {isOutfieldPosition(p.primaryPosition)
                      ? '外'
                      : POSITION_LABELS[p.primaryPosition]}
                    ・{p.age}歳
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-sky-200">{cand.scoutReport}</p>

                {isP && p.pitcher ? (
                  <div className="mt-2 grid grid-cols-3 gap-1 text-center tabular-nums">
                    <div className="rounded bg-slate-950/80 py-1">
                      <div className="text-[9px] text-slate-400">球速</div>
                      <div className="font-black text-white">{p.pitcher.velocity}</div>
                    </div>
                    <div className="rounded bg-slate-950/80 py-1">
                      <div className="text-[9px] text-slate-400">コン</div>
                      <PowerproRankValue value={p.pitcher.control} compact />
                    </div>
                    <div className="rounded bg-slate-950/80 py-1">
                      <div className="text-[9px] text-slate-400">スタ</div>
                      <PowerproRankValue value={p.pitcher.stamina} compact />
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 grid grid-cols-5 gap-1 text-center tabular-nums">
                    {[
                      ['弾', p.batter.trajectory],
                      ['ミ', p.batter.contact],
                      ['パ', p.batter.power],
                      ['走', p.batter.speed],
                      ['守', p.batter.fielding],
                    ].map(([lbl, val]) => (
                      <div key={lbl as string} className="rounded bg-slate-950/80 py-1">
                        <div className="text-[9px] text-slate-400">{lbl as string}</div>
                        {lbl === '弾' ? (
                          <div className="font-black text-amber-300">{val as number}</div>
                        ) : (
                          <PowerproRankLetter value={val as number} />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-2.5 border-t border-slate-800 pt-2">
                <div className="mb-1.5 flex justify-between text-[11px] tabular-nums">
                  <span className="text-slate-400">獲得費用</span>
                  <strong className="text-amber-300">{formatMoney(cand.signingFee)}</strong>
                </div>
                <button
                  type="button"
                  disabled={cand.signed || inDeficit || userTeam.finance.funds < cand.signingFee}
                  onClick={async () => {
                    const res = await acquireForeignPlayer(cand.id);
                    notify(res.message);
                  }}
                  className="h-8 w-full rounded-lg bg-emerald-500 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  {cand.signed ? '獲得済み' : '獲得契約を結ぶ'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* ヘッダー帯 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5 sm:p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-black text-white sm:text-xl">
              {isOffseason
                ? `${game.year}年 ストーブリーグ（不可逆スケジュール進行）`
                : 'シーズン中 フロント補強（トレード・助っ人）'}
            </h1>
            <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-bold text-slate-300 tabular-nums">
              支配下 {userRoster.length}名
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
            保有資金：
            <strong className={userTeam.finance.funds < 0 ? 'text-red-400' : 'text-emerald-300'}>
              {formatMoney(userTeam.finance.funds)}
            </strong>
            {' '}・ スカウト網 Lv.{scoutingLv}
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
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-black text-slate-950 shadow-lg shadow-amber-400/20 hover:bg-amber-300 disabled:opacity-50 sm:text-sm"
          >
            <span>
              次へ進む：{nextMeta.dateLabel}「{nextMeta.shortLabel}」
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
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2 text-xs font-black text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 disabled:opacity-50 sm:text-sm"
          >
            <Sparkles className="h-4 w-4" />
            {game.year + 1}年シーズン開幕！
          </button>
        ) : null}
      </div>

      {/* ① オフシーズン中のみ：パワプロ式・不可逆ストーブリーグ日程ステッパー */}
      {isOffseason && (
        <section className="rounded-2xl border border-slate-800 bg-slate-950/85 p-3">
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {OFFSEASON_STAGE_ORDER.map((st, idx) => {
              const meta = OFFSEASON_STAGE_META[st];
              const isDone = idx < currentStageIdx;
              const isCurrent = idx === currentStageIdx;
              return (
                <div
                  key={st}
                  className={`rounded-xl border px-2 py-1.5 text-center transition ${
                    isCurrent
                      ? 'border-emerald-400 bg-emerald-500/20 text-white ring-1 ring-emerald-400'
                      : isDone
                        ? 'border-slate-800 bg-slate-900/50 text-slate-500'
                        : 'border-slate-800/70 bg-slate-950/60 text-slate-500 opacity-70'
                  }`}
                >
                  <div className="flex items-center justify-center gap-1 text-[9px] font-bold">
                    {isDone ? (
                      <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                    ) : !isCurrent ? (
                      <Lock className="h-2.5 w-2.5 text-slate-500" />
                    ) : null}
                    <span>{meta.dateLabel}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] font-black">{meta.shortLabel}</div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[11px]">
            <span className="font-bold text-emerald-300">
              現在日程：{currentMeta.dateLabel}「{currentMeta.title}」
            </span>
            <span className="text-slate-400">
              {currentMeta.desc}（※日程を進めると前のイベントには戻れません）
            </span>
          </div>
        </section>
      )}

      {inDeficit && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3.5 py-2.5 text-xs text-red-200">
          <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
          <span>赤字ペナルティ中のため、FA獲得・助っ人外国人獲得が制限されています。</span>
        </div>
      )}

      {lastBanner && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-bold text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{lastBanner}</span>
        </div>
      )}

      {/* ========================================================================
          シーズン中モード（トレード ＆ 助っ人外国人のみ）
         ======================================================================== */}
      {!isOffseason && (
        <div className="space-y-3">
          <div className="flex gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => setInSeasonTab('TRADE')}
              className={`inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg text-xs font-black ${
                inSeasonTab === 'TRADE'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              トレード交渉
            </button>
            <button
              type="button"
              onClick={() => setInSeasonTab('FOREIGN')}
              className={`inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg text-xs font-black ${
                inSeasonTab === 'FOREIGN'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Globe2 className="h-3.5 w-3.5" />
              助っ人外国人獲得
            </button>
          </div>
          {inSeasonTab === 'TRADE' ? renderTradePanel() : renderForeignPanel()}
        </div>
      )}

      {/* ========================================================================
          オフシーズン日程1: 10月下旬 ドラフト会議
         ======================================================================== */}
      {isOffseason && currentStage === 'DRAFT' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
            <div>
              <div className="font-black text-amber-200">
                {off.draftCompleted
                  ? '今年度のドラフト会議は完了しました（「次へ進む」で契約更改へ）'
                  : `現在：ドラフト ${off.draftRound}巡目（契約金 ${formatMoney(DRAFT_SIGNING_BONUSES[off.draftRound] ?? 1500)}）`}
              </div>
              <p className="mt-0.5 text-[11px] text-amber-100/80">
                {off.draftRound === 1
                  ? '1巡目は12球団同時入札！他球団と競合すると抽選になります（外れ時は外れ1位を再指名）。'
                  : '4位・5位指名を行うと、前季Bクラス時に春季キャンプ前で「入団前の急成長」が起きるチャンス！'}
              </p>
            </div>
            {!off.draftCompleted && (
              <button
                type="button"
                onClick={async () => {
                  await finishDraft();
                  notify('ドラフト会議の選択を終了しました');
                }}
                className="h-8 rounded-lg border border-slate-600 bg-slate-900 px-3 text-xs font-bold text-slate-200 hover:border-amber-400"
              >
                選択終了する
              </button>
            )}
          </div>

          {off.draftLog.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-2.5 text-[11px] space-y-1">
              {off.draftLog.slice(0, 4).map((line, i) => (
                <div key={i} className={i === 0 ? 'font-black text-emerald-300' : 'text-slate-400'}>
                  {line}
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1">
              {(
                [
                  ['ALL', '全員'],
                  ['P', '投手'],
                  ['C', '捕手'],
                  ['IF', '内野'],
                  ['OF', '外野'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDraftPosFilter(val)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-black ${
                    draftPosFilter === val
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-900 text-slate-400 ring-1 ring-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-400">
              {scoutingLv >= 3
                ? '✓ スカウト網Lv3+：成長タイプ判明中'
                : '※スカウト網Lv3以上で成長タイプが開示'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {off.draftProspects
              .filter((pr) => matchesPosFilter(pr.player.primaryPosition, draftPosFilter))
              .map((pr) => {
                const p = pr.player;
                const isP = p.primaryPosition === 'P' && Boolean(p.pitcher);
                const draftedTeam = pr.draftedByTeamId ? game.teams[pr.draftedByTeamId] : null;
                const totalBreak = p.pitcher
                  ? p.pitcher.pitches.reduce((s, x) => s + x.level, 0)
                  : 0;
                return (
                  <div
                    key={pr.id}
                    className={`flex flex-col justify-between rounded-xl border p-3 ${
                      draftedTeam
                        ? 'border-slate-800/60 bg-slate-950/50 opacity-55'
                        : 'border-slate-800 bg-slate-900/90'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-black ${GRADE_STYLE[pr.scoutGrade]}`}
                          >
                            評価{pr.scoutGrade}
                          </span>
                          <PlayerNamePlate
                            player={p}
                            label={p.name}
                            className="px-1.5 py-0.5 text-xs"
                            leading={
                              <span className="rounded bg-slate-950/55 px-1 text-[9px] font-black text-white">
                                {isOutfieldPosition(p.primaryPosition)
                                  ? '外'
                                  : POSITION_LABELS[p.primaryPosition]}
                              </span>
                            }
                          />
                        </div>
                        <span className="shrink-0 text-[10px] font-bold text-slate-400">
                          {ORIGIN_LABELS[pr.origin]}・{p.age}歳
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-center justify-between text-[11px]">
                        <span className="font-bold text-amber-300">「{pr.nickname}」</span>
                        <span className="text-[10px] text-slate-400">
                          {p.throwHand === 'R' ? '右' : '左'}
                          {p.batHand === 'R' ? '右' : p.batHand === 'L' ? '左' : '両'}
                          {scoutingLv >= 3 ? ` ・ ${GROWTH_TYPE_LABELS[p.growthType]}` : ''}
                        </span>
                      </div>

                      {isP && p.pitcher ? (
                        <div className="mt-2 space-y-1 text-[11px] tabular-nums">
                          <div className="grid grid-cols-4 gap-1 text-center">
                            <div className="rounded bg-slate-950/80 py-1">
                              <div className="text-[9px] text-slate-400">球速</div>
                              <div className="font-black text-white">{p.pitcher.velocity}</div>
                            </div>
                            <div className="rounded bg-slate-950/80 py-1">
                              <div className="text-[9px] text-slate-400">コン</div>
                              <PowerproRankValue value={p.pitcher.control} compact />
                            </div>
                            <div className="rounded bg-slate-950/80 py-1">
                              <div className="text-[9px] text-slate-400">スタ</div>
                              <PowerproRankValue value={p.pitcher.stamina} compact />
                            </div>
                            <div className="rounded bg-slate-950/80 py-1">
                              <div className="text-[9px] text-slate-400">変化量</div>
                              <div className="font-black text-sky-300">
                                {p.pitcher.pitches.length}種/{totalBreak}
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {p.pitcher.pitches.map((pt, idx) => (
                              <span
                                key={idx}
                                className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-bold text-sky-200"
                              >
                                {PITCH_LABELS[pt.type]}Lv{pt.level}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2 grid grid-cols-6 gap-1 text-center text-[10px] tabular-nums">
                          {[
                            ['弾', p.batter.trajectory],
                            ['ミ', p.batter.contact],
                            ['パ', p.batter.power],
                            ['走', p.batter.speed],
                            ['肩', p.batter.arm],
                            ['守', p.batter.fielding],
                          ].map(([lbl, val]) => (
                            <div key={lbl as string} className="rounded bg-slate-950/80 py-1">
                              <div className="text-[9px] text-slate-400">{lbl as string}</div>
                              {lbl === '弾' ? (
                                <div className="font-black text-amber-300">{val as number}</div>
                              ) : (
                                <PowerproRankLetter value={val as number} />
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="mt-2.5 border-t border-slate-800 pt-2">
                      {draftedTeam ? (
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-slate-400">{pr.draftRound}位指名済</span>
                          <TeamChip
                            shortName={draftedTeam.shortName}
                            color={draftedTeam.primaryColor}
                            name={draftedTeam.name}
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={off.draftCompleted}
                          onClick={async () => {
                            const res = await draftPick(pr.id);
                            notify(res.message);
                          }}
                          className="h-8 w-full rounded-lg bg-emerald-500 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                        >
                          {off.draftRound === 1
                            ? '1位入札する（競合時抽選）'
                            : `${off.draftRound}位で指名する`}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* ========================================================================
          オフシーズン日程2: 11月上旬 契約更改 ＆ 戦力外通告
         ======================================================================== */}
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

      {/* ========================================================================
          オフシーズン日程3: 11月下旬 FA交渉
         ======================================================================== */}
      {isOffseason && currentStage === 'FA' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-xs text-slate-300">
            <strong className="text-white">FA交渉期間：</strong>
            A/Bランク選手獲得時は元球団へ金銭補償が発生します。次の日程へ進むと未契約FA選手は他球団との契約が確定します。
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {off.faMarket.map((fa) => {
              const p = game.players[fa.playerId];
              if (!p) return null;
              const fromTeam = game.teams[fa.fromTeamId];
              const mult = faMultipliers[fa.playerId] ?? 1.0;
              const offer = Math.round((fa.demandedSalary * mult) / 100) * 100;
              const totalCost = offer + fa.compensationFee;
              return (
                <div
                  key={fa.playerId}
                  className={`rounded-xl border p-3 text-xs ${
                    fa.signedByTeamId
                      ? 'border-slate-800/60 bg-slate-950/50 opacity-60'
                      : 'border-slate-800 bg-slate-900/90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-black ${
                          fa.rank === 'A'
                            ? 'bg-rose-500/25 text-rose-200'
                            : fa.rank === 'B'
                              ? 'bg-amber-500/25 text-amber-200'
                              : 'bg-emerald-500/25 text-emerald-200'
                        }`}
                      >
                        FA-{fa.rank}
                      </span>
                      <PowerproRankLetter value={calcPlayerOverall(p)} />
                      <button type="button" onClick={() => openPlayerModal(p.id)}>
                        <PlayerNamePlate player={p} label={p.name} className="px-1.5 py-0.5 text-xs" />
                      </button>
                    </div>
                    <span className="text-[10px] text-slate-400">
                      元{fromTeam?.shortName}・{p.age}歳
                    </span>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] tabular-nums">
                    <GrowthPhaseBadge player={p} showType compact />
                    <span className="text-slate-300">
                      要求 <strong className="text-amber-300">{formatMoney(fa.demandedSalary)}</strong>
                      {fa.compensationFee > 0 && (
                        <span className="ml-1 text-rose-300">
                          (+補償{formatMoney(fa.compensationFee)})
                        </span>
                      )}
                    </span>
                  </div>

                  {fa.signedByTeamId ? (
                    <div className="mt-2 text-right text-[11px] font-black text-sky-300">
                      契約済：{game.teams[fa.signedByTeamId]?.name}
                    </div>
                  ) : (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-800 pt-2">
                      <div className="flex gap-1">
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
                      <button
                        type="button"
                        disabled={inDeficit || userTeam.finance.funds < totalCost}
                        onClick={async () => {
                          const res = await offerFaContract(fa.playerId, offer);
                          notify(res.message);
                        }}
                        className="h-8 rounded-lg bg-emerald-500 px-3 text-[11px] font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                      >
                        計{formatMoney(totalCost)}で交渉
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================================
          オフシーズン日程4: 12月上旬 自由契約（トライアウト）＆ 助っ人外国人獲得
         ======================================================================== */}
      {isOffseason && currentStage === 'FREE_AGENTS' && (
        <div className="space-y-5">
          <section className="space-y-2.5">
            <h2 className="text-sm font-black text-white">
              自由契約・トライアウト市場（格安で層を厚く）
            </h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {off.freeAgentPoolIds.map((pid) => {
                const p = game.players[pid];
                if (!p || p.teamId !== null) return null;
                const cost = Math.max(500, Math.min(p.salary, 1500));
                return (
                  <div
                    key={pid}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 p-2.5 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <PowerproRankLetter value={calcPlayerOverall(p)} />
                        <button type="button" onClick={() => openPlayerModal(p.id)}>
                          <PlayerNamePlate
                            player={p}
                            label={getShortPlayerName(p.name, p.isForeign)}
                            className="px-1.5 py-0.5 text-xs"
                          />
                        </button>
                        <span className="text-[10px] text-slate-400">{p.age}歳</span>
                      </div>
                      <GrowthPhaseBadge player={p} showType compact />
                    </div>
                    <button
                      type="button"
                      disabled={userTeam.finance.funds < cost}
                      onClick={async () => {
                        const res = await acquireFreeAgent(pid);
                        notify(res.message);
                      }}
                      className="shrink-0 rounded-lg bg-sky-500 px-2.5 py-1.5 text-[11px] font-black text-slate-950 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      {formatMoney(cost)}で獲得
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-sm font-black text-white">新外国人助っ人スカウト</h2>
            {renderForeignPanel()}
          </section>
        </div>
      )}

      {/* ========================================================================
          オフシーズン日程5: 12月中旬 ウィンターリーグ派遣（年最大4名・7リーグ）
         ======================================================================== */}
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
                    <span className={unlocked ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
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

      {/* ========================================================================
          オフシーズン日程6: 2月 春季キャンプ（「入団前の急成長」発表・最終トレード・開幕）
         ======================================================================== */}
      {isOffseason && currentStage === 'SPRING_CAMP' && (
        <div className="space-y-4">
          {/* 入団前の急成長イベント発表ボックス */}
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
