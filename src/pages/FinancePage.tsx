import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftRight,
  ArrowUpCircle,
  Building2,
  Coins,
  GraduationCap,
  Plane,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Ticket,
  UserCog,
  Users,
} from 'lucide-react';
import { GrowthPhaseBadge, PlayerNamePlate, PowerproRankLetter } from '../components/player/PowerproVisuals';
import { SPECIAL_ABILITY_MAP } from '../data/abilities';
import { getTeamPlayers } from '../engine/aiManager';
import { isInDeficitPenalty } from '../engine/finance';
import {
  checkWinterLeagueEligibility,
  COACH_ABROAD_COST,
  COACH_ROLE_LABELS,
  ensureTeamCoaches,
  FACILITY_UPGRADE_COSTS,
  generateCoachCandidates,
  MAX_WINTER_LEAGUE_PER_YEAR,
  WINTER_LEAGUES,
} from '../engine/growth';
import { calcPlayerOverall, formatMoney, getShortPlayerName, isOutfieldPosition, POSITION_LABELS } from '../engine/rank';
import { getAcquisitionDeadlineStatus } from '../engine/offseason';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';
import type { CoachRank, CoachRole, FacilityLevels, WinterLeagueId } from '../types/team';

type FinanceTab = 'OVERVIEW' | 'COACHES' | 'WINTER_LEAGUE';

const COACH_RANK_BADGE: Record<CoachRank, string> = {
  S: 'border-pink-400/70 bg-pink-500/20 text-pink-200',
  A: 'border-rose-400/70 bg-rose-500/20 text-rose-200',
  B: 'border-amber-400/70 bg-amber-500/20 text-amber-200',
  C: 'border-sky-400/60 bg-sky-500/15 text-sky-200',
  D: 'border-slate-600 bg-slate-800 text-slate-300',
};

export function FinancePage() {
  const {
    game,
    setTicketPrice,
    upgradeFacility,
    hireCoach,
    trainCoachAbroad,
    dispatchWinterLeague,
  } = useGameStore();
  const showToast = useUIStore((s) => s.showToast);
  const openPlayerModal = useUIStore((s) => s.openPlayerModal);

  const [tab, setTab] = useState<FinanceTab>('OVERVIEW');
  const [selectedCoachRole, setSelectedCoachRole] = useState<CoachRole>('PITCHING');
  const [candidateRefreshNonce, setCandidateRefreshNonce] = useState(0);
  const [selectedLeagueId, setSelectedLeagueId] = useState<WinterLeagueId>('ASIA');
  const [lastWlResult, setLastWlResult] = useState<string | null>(null);

  const team = game ? game.teams[game.userTeamId] : null;
  const scoutingLv = team?.facilities.scouting ?? 1;

  const coachCandidates = useMemo(() => {
    if (!game || !team) return [];
    const roleOffset = { PITCHING: 11, BATTING: 23, FIELDING: 37, FARM: 53 }[selectedCoachRole];
    const seed = game.year * 1009 + roleOffset * 97 + candidateRefreshNonce * 7919;
    return generateCoachCandidates(selectedCoachRole, scoutingLv, seed, 4);
  }, [game, team, selectedCoachRole, scoutingLv, candidateRefreshNonce]);

  if (!game || !team) return null;

  const fin = team.finance;
  const roster = getTeamPlayers(team.id, game.players);
  const salaryTotal = roster.reduce((s, p) => s + p.salary, 0);
  const avgAttendance =
    fin.yearlyHomeGames > 0 ? Math.round(fin.yearlyAttendance / fin.yearlyHomeGames) : 0;
  const maxCap = team.stadiumCapacity + (team.facilities.stadium - 1) * 2500;
  const inDeficit = isInDeficitPenalty(team);

  const totalIncome =
    fin.yearlyIncome.tickets +
    fin.yearlyIncome.merchandise +
    fin.yearlyIncome.sponsors +
    fin.yearlyIncome.broadcasting;

  const estimatedAnnualExpense =
    salaryTotal +
    45000 +
    35000 +
    (team.facilities.training +
      team.facilities.medical +
      team.facilities.scouting +
      team.facilities.stadium) *
      6000;

  const coaches = ensureTeamCoaches(team, game.year);
  const wlUsed = team.winterLeagueUsedCount ?? 0;
  const wlRemaining = Math.max(0, MAX_WINTER_LEAGUE_PER_YEAR - wlUsed);
  const selectedLeague = WINTER_LEAGUES.find((l) => l.id === selectedLeagueId) ?? WINTER_LEAGUES[0];
  const isSelectedLeagueUnlocked = selectedLeague.isUnlocked(team, game.year);

  // ウィンターリーグ候補選手（適格者を先頭、不適格理由付きで若手を表示）
  const wlCandidates = [...roster]
    .filter((p) => !p.isRetired)
    .map((p) => ({ player: p, elig: checkWinterLeagueEligibility(p) }))
    .sort((a, b) => {
      if (a.elig.eligible !== b.elig.eligible) return a.elig.eligible ? -1 : 1;
      return a.player.age - b.player.age || calcPlayerOverall(b.player) - calcPlayerOverall(a.player);
    });

  const facilityItems: Array<{
    key: keyof FacilityLevels;
    label: string;
    desc: string;
  }> = [
    { key: 'training', label: '練習施設', desc: '日々の練習・オフシーズンの選手成長効率UP' },
    { key: 'medical', label: '医療設備', desc: '疲労回復UP・試合中＆ウィンターリーグのケガ率軽減' },
    { key: 'scouting', label: 'スカウト網', desc: '上位ランク（A/S）コーチ候補の出現率UP' },
    { key: 'stadium', label: '球場設備', desc: '最大収容人数＋2,500人/Lv・グッズ単価UP' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black text-white sm:text-xl">球団経営・育成フロント</h1>
          <p className="text-xs text-slate-400">
            {team.name} ・ 保有資金{' '}
            <strong className={fin.funds < 0 ? 'text-red-400' : 'text-emerald-300'}>
              {formatMoney(fin.funds)}
            </strong>
          </p>
        </div>

        {/* 3タブ切替 ＋ 補強センターリンク */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
            {[
              { id: 'OVERVIEW' as const, label: '経営・設備', icon: Building2 },
              { id: 'COACHES' as const, label: 'コーチ陣', icon: UserCog },
              { id: 'WINTER_LEAGUE' as const, label: `ウィンターL (${wlRemaining})`, icon: Plane },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-black transition ${
                    tab === t.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
          <Link
            to="/offseason"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 text-xs font-black text-amber-200 transition hover:bg-amber-500/25"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            {game.phase === 'OFF_SEASON'
              ? 'ドラフト・FA・外国人補強'
              : getAcquisitionDeadlineStatus(game).allowed
                ? 'トレード・外国人・自由契約（7/31まで）'
                : '補強（7/31期限終了）'}
          </Link>
        </div>
      </div>

      {inDeficit && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-500/15 p-3.5 text-xs text-red-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div>
            <p className="font-black text-red-300">赤字経営状態（ペナルティ適用中）</p>
            <p className="mt-0.5">
              現在の設定：
              {game.config.bankruptcyMode === 'penalty'
                ? '継続モード（制限付きで継続可能）'
                : 'ハードモード（2年連続赤字または-10億円で破綻）'}
            </p>
          </div>
        </div>
      )}

      {/* ========================================================================
          タブ1: 球団収支・チケット価格・4種設備投資（Lv1→5 解放済み）
         ======================================================================== */}
      {tab === 'OVERVIEW' && (
        <div className="space-y-4">
          {/* KPI カード */}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5">
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <Coins className="h-3.5 w-3.5 text-emerald-400" />
                保有資金
              </div>
              <div
                className={`mt-1 text-lg font-black tabular-nums sm:text-xl ${
                  fin.funds < 0 ? 'text-red-400' : 'text-emerald-300'
                }`}
              >
                {formatMoney(fin.funds)}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5">
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <Users className="h-3.5 w-3.5 text-sky-400" />
                ファン数 / 平均動員
              </div>
              <div className="mt-1 text-lg font-black tabular-nums text-white sm:text-xl">
                {fin.fanCount}万人
              </div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                平均 {avgAttendance.toLocaleString()}人 / 収容 {maxCap.toLocaleString()}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5">
              <div className="text-xs text-slate-400">選手年俸総額</div>
              <div className="mt-1 text-lg font-black tabular-nums text-amber-300 sm:text-xl">
                {formatMoney(salaryTotal)}
              </div>
              <div className="text-[11px] text-slate-400">支配下 {roster.length}名</div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5">
              <div className="text-xs text-slate-400">オーナー評価</div>
              <div className="mt-1 text-lg font-black tabular-nums text-white sm:text-xl">
                {fin.ownerSatisfaction} / 100
              </div>
              <div className="text-[11px] text-slate-400">今季目標：{fin.targetRank}位以内</div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* 収支内訳 */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5">
              <h2 className="text-sm font-black text-white">{game.year}年 収支状況</h2>
              <p className="mt-0.5 text-[11px] text-slate-400">
                ※チケット・グッズ収入はホーム試合ごとに計上、スポンサー・放映権・年俸・維持費は年度末に一括精算されます
              </p>

              <div className="mt-3 space-y-2 text-xs tabular-nums">
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <span className="text-slate-300">チケット収入（累計）</span>
                  <span className="font-bold text-emerald-300">
                    +{formatMoney(fin.yearlyIncome.tickets)}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <span className="text-slate-300">グッズ・飲食収入（累計）</span>
                  <span className="font-bold text-emerald-300">
                    +{formatMoney(fin.yearlyIncome.merchandise)}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <span className="text-slate-300">
                    スポンサー収入（ランク{fin.sponsorRank}・年末精算）
                  </span>
                  <span className="font-semibold text-slate-300">
                    {fin.yearlyIncome.sponsors > 0
                      ? `+${formatMoney(fin.yearlyIncome.sponsors)}`
                      : `見込 +${formatMoney(fin.sponsorRank * 35000)}〜`}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <span className="text-slate-300">放映権収入（年末精算）</span>
                  <span className="font-semibold text-slate-300">
                    {fin.yearlyIncome.broadcasting > 0
                      ? `+${formatMoney(fin.yearlyIncome.broadcasting)}`
                      : '見込 +5億〜8億円'}
                  </span>
                </div>
                <div className="flex justify-between pt-1 text-sm font-black">
                  <span className="text-white">確定収入小計</span>
                  <span className="text-emerald-300">{formatMoney(totalIncome)}</span>
                </div>
              </div>

              <div className="mt-4 space-y-2 border-t border-slate-800 pt-3 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-400">年間支出見込（年俸＋スタッフ＋維持費）</span>
                  <span className="font-bold text-red-300">
                    -{formatMoney(estimatedAnnualExpense)}
                  </span>
                </div>
                {fin.yearlyExpense.facilityInvestment > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-400">今季 設備投資済</span>
                    <span className="font-bold text-amber-300">
                      -{formatMoney(fin.yearlyExpense.facilityInvestment)}
                    </span>
                  </div>
                )}
              </div>
            </section>

            {/* チケット価格 & 設備投資 */}
            <div className="space-y-4">
              <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-sm font-black text-white">
                    <Ticket className="h-4 w-4 text-amber-400" />
                    平均チケット価格設定
                  </h2>
                  <span className="text-base font-black text-amber-300 tabular-nums">
                    {fin.ticketPrice.toLocaleString()}円
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  高くすると客単価が上がりますが観客動員率が下がります（適正目安：3,500円前後）。
                </p>
                <input
                  type="range"
                  min={2500}
                  max={6000}
                  step={100}
                  value={fin.ticketPrice}
                  onChange={(e) => setTicketPrice(Number(e.target.value))}
                  onMouseUp={() =>
                    showToast(`チケット価格を ${fin.ticketPrice.toLocaleString()}円に設定しました`)
                  }
                  onTouchEnd={() =>
                    showToast(`チケット価格を ${fin.ticketPrice.toLocaleString()}円に設定しました`)
                  }
                  className="mt-3 h-2 w-full cursor-pointer accent-emerald-500"
                />
                <div className="mt-1 flex justify-between text-[10px] text-slate-500 tabular-nums">
                  <span>2,500円（集客重視）</span>
                  <span>3,500円（標準）</span>
                  <span>6,000円（単価重視）</span>
                </div>
              </section>

              <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-sm font-black text-white">
                    <Building2 className="h-4 w-4 text-sky-400" />
                    球団設備投資（Lv.1〜5）
                  </h2>
                  <span className="text-[11px] font-bold text-slate-400">資金を使って即時強化</span>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {facilityItems.map((fac) => {
                    const lv = team.facilities[fac.key];
                    const nextCost = FACILITY_UPGRADE_COSTS[lv];
                    const canAfford = lv < 5 && nextCost !== undefined && fin.funds >= nextCost;
                    return (
                      <div
                        key={fac.key}
                        className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs"
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="font-black text-white">{fac.label}</span>
                            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-black text-emerald-300 tabular-nums">
                              Lv.{lv} / 5
                            </span>
                          </div>
                          <p className="mt-1 text-[10px] text-slate-400">{fac.desc}</p>
                        </div>
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={async () => {
                            const res = await upgradeFacility(fac.key);
                            if (res.ok) {
                              showToast(`${fac.label}を Lv.${res.newLevel} へ強化しました！`);
                            } else if (res.reason) {
                              showToast(res.reason);
                            }
                          }}
                          className="mt-2.5 inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-sky-500 text-[11px] font-black text-slate-950 transition hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500"
                        >
                          <ArrowUpCircle className="h-3.5 w-3.5" />
                          {lv >= 5
                            ? 'MAX強化済み'
                            : `Lv.${lv + 1}へ強化（${formatMoney(nextCost ?? 0)}）`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================
          タブ2: コーチ陣管理（育成力・分析力・指導特能・交代雇用・海外留学）
         ======================================================================== */}
      {tab === 'COACHES' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-sky-500/35 bg-sky-500/10 p-3 text-xs text-sky-100">
            <strong className="text-sky-300">パワプロ式コーチ運用：</strong>
            「育成力」が高いほど日々の練習・オフ成長効率が上がり、「指導特能」を持つコーチは若手へ特殊能力を確率で伝授します。
            海外留学研修（{formatMoney(COACH_ABROAD_COST)}）で育成力・分析力アップ＆新たな指導特能を習得できます！
          </div>

          {/* 現在の球団コーチ4名 */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {coaches.map((coach) => {
              const isSelectedRole = selectedCoachRole === coach.role;
              return (
                <div
                  key={coach.id}
                  className={`rounded-2xl border p-3.5 transition ${
                    isSelectedRole
                      ? 'border-emerald-400/70 bg-slate-900/95 ring-1 ring-emerald-400/40'
                      : 'border-slate-800 bg-slate-900/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-black text-emerald-300">
                        {COACH_ROLE_LABELS[coach.role]}
                      </span>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="text-sm font-black text-white">{coach.name}</span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {coach.age}歳・就任{coach.yearsInTeam}年目
                        </span>
                      </div>
                    </div>

                    <div className="flex gap-1.5 text-center tabular-nums">
                      <div className={`rounded-lg border px-2 py-1 ${COACH_RANK_BADGE[coach.trainingRank]}`}>
                        <div className="text-[9px] opacity-80">育成力</div>
                        <div className="text-sm font-black leading-none">{coach.trainingRank}</div>
                      </div>
                      <div className={`rounded-lg border px-2 py-1 ${COACH_RANK_BADGE[coach.analysisRank]}`}>
                        <div className="text-[9px] opacity-80">分析力</div>
                        <div className="text-sm font-black leading-none">{coach.analysisRank}</div>
                      </div>
                    </div>
                  </div>

                  {/* 指導可能特能 */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1">
                    <span className="text-[10px] font-bold text-slate-400">指導特能:</span>
                    {coach.teachAbilityIds.map((id) => (
                      <span
                        key={id}
                        className="rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-200"
                      >
                        {SPECIAL_ABILITY_MAP[id]?.name ?? id}
                      </span>
                    ))}
                  </div>

                  {/* アクションボタン */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedCoachRole(coach.role)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-[11px] font-bold text-slate-200 hover:border-emerald-400"
                    >
                      <UserCog className="h-3.5 w-3.5 text-emerald-400" />
                      交代候補を見る
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(coach.abroadTrained) || fin.funds < COACH_ABROAD_COST}
                      onClick={async () => {
                        const res = await trainCoachAbroad(coach.id);
                        if (res.ok && res.summary) showToast(res.summary);
                        else if (res.reason) showToast(res.reason);
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-violet-500 px-2.5 text-[11px] font-black text-white transition hover:bg-violet-400 disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      <GraduationCap className="h-3.5 w-3.5" />
                      {coach.abroadTrained
                        ? '留学研修済み'
                        : `海外留学 (${formatMoney(COACH_ABROAD_COST)})`}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* コーチ交代候補リスト */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div>
                <h2 className="text-sm font-black text-white">
                  {COACH_ROLE_LABELS[selectedCoachRole]} の交代候補（スカウト網 Lv.{scoutingLv}）
                </h2>
                <p className="text-[11px] text-slate-400">
                  スカウト網レベルを上げるほど育成力A/Sの優秀なコーチ候補が登場します
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCandidateRefreshNonce((n) => n + 1)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-xs font-bold text-slate-200 hover:border-sky-400"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                他候補を探索
              </button>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {coachCandidates.map((cand) => {
                const signingFee = Math.round(cand.salary * 0.5);
                return (
                  <div
                    key={cand.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/75 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-black text-white">
                          {cand.name}{' '}
                          <span className="font-normal text-slate-400">({cand.age}歳)</span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {cand.teachAbilityIds.map((id) => (
                            <span
                              key={id}
                              className="rounded border border-sky-500/35 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-200"
                            >
                              {SPECIAL_ABILITY_MAP[id]?.name ?? id}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="flex gap-1 text-center tabular-nums">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-black ${COACH_RANK_BADGE[cand.trainingRank]}`}
                        >
                          育{cand.trainingRank}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-black ${COACH_RANK_BADGE[cand.analysisRank]}`}
                        >
                          分{cand.analysisRank}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={fin.funds < signingFee}
                      onClick={async () => {
                        const res = await hireCoach(cand);
                        if (res.ok) {
                          showToast(`${cand.name}氏を${COACH_ROLE_LABELS[cand.role]}に就任させました！`);
                          setCandidateRefreshNonce((n) => n + 1);
                        } else if (res.reason) {
                          showToast(res.reason);
                        }
                      }}
                      className="mt-2.5 h-8 w-full rounded-lg bg-emerald-500 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      交代契約する（契約金 {formatMoney(signingFee)}）
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

          {/* ========================================================================
              タブ3: ウィンターリーグ（12月中旬ストーブリーグ日程で実施・ここでは解放状況＆適格選手確認）
             ======================================================================== */}
          {tab === 'WINTER_LEAGUE' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 p-3 text-xs text-cyan-100">
                <div>
                  <strong className="text-cyan-300">ウィンターリーグ海外派遣（12月中旬 ストーブリーグ日程限定）</strong>
                  <p className="mt-0.5 text-[11px] text-cyan-100/85">
                    実際の派遣実行はオフシーズンの「12月中旬 ウィンターリーグ」日程で行います（年最大4名・生涯1回）。
                    ここでは各リーグの解放条件と派遣適格選手の事前確認ができます。
                  </p>
                </div>
                {game.phase === 'OFF_SEASON' && game.offseason?.stage === 'WINTER_LEAGUE' ? (
                  <Link
                    to="/offseason"
                    className="inline-flex h-9 items-center gap-1 rounded-lg bg-cyan-400 px-3 text-xs font-black text-slate-950 hover:bg-cyan-300"
                  >
                    <Plane className="h-3.5 w-3.5" />
                    今すぐストーブリーグで派遣する
                  </Link>
                ) : (
                  <div className="rounded-lg border border-cyan-400/50 bg-slate-950/80 px-3 py-1.5 text-center tabular-nums">
                    <div className="text-[10px] text-cyan-300">今季 残派遣枠</div>
                    <div className="text-base font-black text-white">
                      {wlRemaining} / {MAX_WINTER_LEAGUE_PER_YEAR}名
                    </div>
                  </div>
                )}
              </div>

          {lastWlResult && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3.5 py-2.5 text-xs font-bold text-amber-200">
              <Sparkles className="h-4 w-4 shrink-0 text-amber-300" />
              <span>{lastWlResult}</span>
            </div>
          )}

          {/* 7リーグ選択グリッド */}
          <section className="space-y-2">
            <h2 className="text-xs font-black text-slate-300">1. 派遣先リーグを選択</h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {WINTER_LEAGUES.map((lg) => {
                const unlocked = lg.isUnlocked(team, game.year);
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
          </section>

          {/* 派遣対象選手一覧 */}
          <section className="space-y-2">
            <h2 className="text-xs font-black text-slate-300">
              2. 選手を選んで「{selectedLeague.name}（{formatMoney(selectedLeague.cost)}）」へ派遣
            </h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {wlCandidates.slice(0, 24).map(({ player: p, elig }) => {
                const ovr = calcPlayerOverall(p);
                const canSend =
                  elig.eligible &&
                  isSelectedLeagueUnlocked &&
                  wlRemaining > 0 &&
                  fin.funds >= selectedLeague.cost;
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
                        <button
                          type="button"
                          onClick={() => openPlayerModal(p.id)}
                          className="min-w-0 text-left"
                        >
                          <PlayerNamePlate
                            player={p}
                            label={getShortPlayerName(p.name, p.isForeign)}
                            className="px-1.5 py-0.5 text-xs"
                          />
                        </button>
                        <span className="text-[10px] font-bold text-slate-400">
                          {isOutfieldPosition(p.primaryPosition)
                            ? '外'
                            : POSITION_LABELS[p.primaryPosition]}
                          ・{p.age}歳
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <GrowthPhaseBadge player={p} showType compact />
                        <span className="text-[10px] text-slate-400 tabular-nums">
                          総{ovr}・疲{p.fatigue}%
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={
                        !(
                          game.phase === 'OFF_SEASON' &&
                          game.offseason?.stage === 'WINTER_LEAGUE' &&
                          canSend
                        )
                      }
                      onClick={async () => {
                        const res = await dispatchWinterLeague(p.id, selectedLeague.id);
                        if (res.ok && res.summary) {
                          setLastWlResult(res.summary);
                          showToast(res.summary);
                        } else if (res.reason) {
                          showToast(res.reason);
                        }
                      }}
                      className="shrink-0 rounded-lg bg-cyan-500 px-2.5 py-1.5 text-[11px] font-black text-slate-950 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      {!(game.phase === 'OFF_SEASON' && game.offseason?.stage === 'WINTER_LEAGUE')
                        ? elig.eligible
                          ? '12月派遣可'
                          : elig.reason
                        : !elig.eligible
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
          </section>
        </div>
      )}
    </div>
  );
}
