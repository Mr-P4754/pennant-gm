import { useState } from 'react';
import { ArrowDownUp, Sparkles } from 'lucide-react';
import { getTeamPlayers } from '../engine/aiManager';
import { TRAINING_FOCUS_LABELS } from '../engine/growth';
import {
  calcPlayerOverall,
  formatAvg,
  formatEra,
  POSITION_LABELS,
} from '../engine/rank';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';
import type { TrainingFocus } from '../types/player';
import { ConditionBadge, RankBadge } from '../components/common/RankBadge';

const BATTER_FOCUSES: TrainingFocus[] = ['BALANCED', 'CONTACT', 'POWER', 'SPEED', 'FIELDING'];
const PITCHER_FOCUSES: TrainingFocus[] = ['BALANCED', 'VELOCITY', 'CONTROL', 'STAMINA', 'BREAKING'];

type RosterTab = 'LINEUP' | 'PITCHING' | 'ALL';

export function RosterPage() {
  const {
    game,
    swapLineupOrder,
    replaceLineupPlayer,
    swapRotationOrder,
    togglePlayerRosterStatus,
    setPlayerTrainingFocus,
    autoArrangeUserTeam,
  } = useGameStore();
  const openPlayerModal = useUIStore((s) => s.openPlayerModal);
  const showToast = useUIStore((s) => s.showToast);

  const [tab, setTab] = useState<RosterTab>('LINEUP');
  const [useDHView, setUseDHView] = useState<boolean>(false);
  const [selectedOrderIdx, setSelectedOrderIdx] = useState<number | null>(null);
  const [selectedRotIdx, setSelectedRotIdx] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ICHI_GUN' | 'NI_GUN'>('ALL');
  const [posFilter, setPosFilter] = useState<'ALL' | 'P' | 'B'>('ALL');

  if (!game) return null;

  const userTeam = game.teams[game.userTeamId];
  const allTeamPlayers = getTeamPlayers(userTeam.id, game.players);
  const ichiGunCount = allTeamPlayers.filter((p) => p.rosterStatus === 'ICHI_GUN').length;

  const lineup = useDHView ? userTeam.lineupDH : userTeam.lineupNoDH;
  const ichiGunBatters = allTeamPlayers
    .filter((p) => p.primaryPosition !== 'P' && p.rosterStatus === 'ICHI_GUN')
    .sort((a, b) => calcPlayerOverall(b) - calcPlayerOverall(a));
  const lineupPlayerIds = new Set(lineup.map((s) => s.playerId));
  const benchBatters = ichiGunBatters.filter((p) => !lineupPlayerIds.has(p.id));

  const handleTapOrderSlot = async (idx: number) => {
    if (selectedOrderIdx === null) {
      setSelectedOrderIdx(idx);
      return;
    }
    if (selectedOrderIdx === idx) {
      setSelectedOrderIdx(null);
      return;
    }
    await swapLineupOrder(useDHView, selectedOrderIdx, idx);
    setSelectedOrderIdx(null);
    showToast('打順を入れ替えました');
  };

  const handleTapBenchBatter = async (playerId: string) => {
    if (selectedOrderIdx === null) {
      openPlayerModal(playerId);
      return;
    }
    if (lineup[selectedOrderIdx]?.position === 'P') {
      showToast('投手打順には野手を入れられません（DHありオーダーで変更してください）');
      return;
    }
    await replaceLineupPlayer(useDHView, selectedOrderIdx, playerId);
    setSelectedOrderIdx(null);
    showToast('スタメン選手を入れ替えました');
  };

  const handleTapRotationSlot = async (idx: number) => {
    if (selectedRotIdx === null) {
      setSelectedRotIdx(idx);
      return;
    }
    if (selectedRotIdx === idx) {
      setSelectedRotIdx(null);
      return;
    }
    await swapRotationOrder(selectedRotIdx, idx);
    setSelectedRotIdx(null);
    showToast('先発ローテーション順を変更しました');
  };

  const filteredRoster = allTeamPlayers
    .filter((p) => (statusFilter === 'ALL' ? true : p.rosterStatus === statusFilter))
    .filter((p) =>
      posFilter === 'ALL' ? true : posFilter === 'P' ? p.primaryPosition === 'P' : p.primaryPosition !== 'P',
    )
    .sort((a, b) => {
      if (a.rosterStatus !== b.rosterStatus) return a.rosterStatus === 'ICHI_GUN' ? -1 : 1;
      return calcPlayerOverall(b) - calcPlayerOverall(a);
    });

  return (
    <div className="space-y-5">
      {/* ヘッダー */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-white">チーム編成・1軍/2軍管理</h1>
          <p className="text-xs text-slate-400 tabular-nums">
            1軍登録: <strong className="text-emerald-300">{ichiGunCount}</strong> / 31名 ・ 支配下:{' '}
            {allTeamPlayers.length}名
          </p>
        </div>

        <button
          type="button"
          onClick={async () => {
            await autoArrangeUserTeam();
            setSelectedOrderIdx(null);
            setSelectedRotIdx(null);
            showToast('ベストオーダー・ローテを自動編成しました');
          }}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
        >
          <Sparkles className="h-4 w-4" />
          自動ベスト編成
        </button>
      </div>

      {/* タブ */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {[
          { id: 'LINEUP' as const, label: 'スタメン・打順' },
          { id: 'PITCHING' as const, label: '先発ローテ・リリーフ' },
          { id: 'ALL' as const, label: '1軍・2軍 全選手' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setSelectedOrderIdx(null);
              setSelectedRotIdx(null);
            }}
            className={`min-h-[42px] shrink-0 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === t.id
                ? 'bg-emerald-500 text-slate-950'
                : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* タブ1: 打順オーダー */}
      {tab === 'LINEUP' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUseDHView(false);
                    setSelectedOrderIdx(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    !useDHView ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  DHなし
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUseDHView(true);
                    setSelectedOrderIdx(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    useDHView ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  DHあり
                </button>
              </div>
              <span className="text-[11px] text-slate-400">
                {selectedOrderIdx !== null
                  ? `${selectedOrderIdx + 1}番を選択中 → 入替先の打順かベンチ選手をタップ`
                  : '行タップで選択 → 別の打順やベンチ選手と入替'}
              </span>
            </div>

            <div className="mt-3 space-y-1.5">
              {lineup.map((slot, idx) => {
                const p = game.players[slot.playerId];
                if (!p) return null;
                const isSelected = selectedOrderIdx === idx;
                return (
                  <div
                    key={`${slot.order}_${slot.playerId}`}
                    onClick={() => handleTapOrderSlot(idx)}
                    className={`flex min-h-[52px] cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                      isSelected
                        ? 'border-emerald-400 bg-emerald-500/20 ring-1 ring-emerald-400/50'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="w-5 text-center text-sm font-black text-emerald-400 tabular-nums">
                        {slot.order}
                      </span>
                      <span className="w-7 rounded bg-slate-800 py-0.5 text-center text-[11px] font-bold text-slate-200">
                        {POSITION_LABELS[slot.position]}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openPlayerModal(p.id);
                        }}
                        className="truncate text-left text-sm font-bold text-white hover:text-emerald-300"
                      >
                        {p.name}
                      </button>
                      <ConditionBadge condition={p.condition} />
                    </div>

                    <div className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
                      <span className="hidden text-slate-400 sm:inline">
                        打率 {formatAvg(p.seasonStats.batting.hits, p.seasonStats.batting.ab)} /{' '}
                        {p.seasonStats.batting.hr}本
                      </span>
                      <RankBadge value={p.batter.contact} showNumber={false} />
                      <RankBadge value={p.batter.power} showNumber={false} />
                      <RankBadge value={p.batter.speed} showNumber={false} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 1軍ベンチ野手 */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
            <h2 className="text-sm font-black text-white">1軍ベンチ控え野手</h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {selectedOrderIdx !== null
                ? 'タップで選択中のスタメンと交代'
                : 'タップで選手詳細を表示'}
            </p>
            <div className="mt-3 space-y-2">
              {benchBatters.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleTapBenchBatter(p.id)}
                  className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-left transition hover:border-emerald-400/50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                        {POSITION_LABELS[p.primaryPosition]}
                      </span>
                      <span className="truncate text-xs font-bold text-white">{p.name}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                      打率 {formatAvg(p.seasonStats.batting.hits, p.seasonStats.batting.ab)} ・ 疲労{' '}
                      {p.fatigue}%
                    </div>
                  </div>
                  <RankBadge value={calcPlayerOverall(p)} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* タブ2: 投手ローテ＆リリーフ */}
      {tab === 'PITCHING' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-white">先発ローテーション</h2>
              <span className="text-[11px] text-slate-400">2名タップで登板順入替</span>
            </div>
            <div className="mt-3 space-y-2">
              {userTeam.rotation.map((pid, idx) => {
                const p = game.players[pid];
                if (!p || !p.pitcher) return null;
                const isNext = idx === userTeam.rotationIndex % Math.max(1, userTeam.rotation.length);
                const selected = selectedRotIdx === idx;
                return (
                  <div
                    key={pid}
                    onClick={() => handleTapRotationSlot(idx)}
                    className={`flex min-h-[54px] cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                      selected
                        ? 'border-emerald-400 bg-emerald-500/20'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="w-6 text-center text-xs font-black text-slate-400">
                        #{idx + 1}
                      </span>
                      {isNext && (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-black text-emerald-300">
                          次戦
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openPlayerModal(p.id);
                        }}
                        className="truncate text-sm font-bold text-white hover:text-emerald-300"
                      >
                        {p.name}
                      </button>
                      <ConditionBadge condition={p.condition} />
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
                      <span className="text-slate-300">{p.pitcher.velocity}km</span>
                      <span className="hidden text-slate-400 sm:inline">
                        防 {formatEra(p.seasonStats.pitching.earnedRuns, p.seasonStats.pitching.outsPitched)}{' '}
                        ({p.seasonStats.pitching.wins}勝{p.seasonStats.pitching.losses}敗)
                      </span>
                      <RankBadge value={calcPlayerOverall(p)} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
            <h2 className="text-sm font-black text-white">ブルペン・リリーフ陣</h2>
            <div className="mt-3 space-y-2">
              {[
                {
                  role: '抑え',
                  ids: userTeam.relieverRoles.closerId ? [userTeam.relieverRoles.closerId] : [],
                  badgeCls: 'bg-amber-500/20 text-amber-300',
                },
                {
                  role: '勝ち継投',
                  ids: userTeam.relieverRoles.setupIds,
                  badgeCls: 'bg-sky-500/20 text-sky-300',
                },
                {
                  role: '中継ぎ',
                  ids: userTeam.relieverRoles.middleIds,
                  badgeCls: 'bg-slate-700 text-slate-200',
                },
              ].flatMap((group) =>
                group.ids.map((pid) => {
                  const p = game.players[pid];
                  if (!p || !p.pitcher) return null;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => openPlayerModal(p.id)}
                      className="flex min-h-[50px] w-full items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-left hover:border-slate-700"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-black ${group.badgeCls}`}
                        >
                          {group.role}
                        </span>
                        <span className="truncate text-sm font-bold text-white">{p.name}</span>
                        <ConditionBadge condition={p.condition} />
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
                        <span className="text-slate-400">
                          {p.seasonStats.pitching.games}登板 {p.seasonStats.pitching.saves}S{' '}
                          {p.seasonStats.pitching.holds}H
                        </span>
                        <RankBadge value={calcPlayerOverall(p)} />
                      </div>
                    </button>
                  );
                }),
              )}
            </div>
          </div>
        </div>
      )}

      {/* タブ3: 1軍・2軍全選手リスト（sticky選手名列＋横スクロール対応） */}
      {tab === 'ALL' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['ALL', '全員'],
                  ['ICHI_GUN', '1軍のみ'],
                  ['NI_GUN', '2軍のみ'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStatusFilter(val)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    statusFilter === val
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              {(
                [
                  ['ALL', '投打すべて'],
                  ['P', '投手'],
                  ['B', '野手'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setPosFilter(val)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    posFilter === val
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs tabular-nums">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="sticky left-0 z-10 bg-slate-900 py-2 pr-3">選手名</th>
                  <th className="px-2 py-2">登録</th>
                  <th className="px-2 py-2">守</th>
                  <th className="px-2 py-2">年齢</th>
                  <th className="px-2 py-2">総合</th>
                  <th className="px-2 py-2">調子</th>
                  <th className="px-2 py-2">疲労</th>
                  <th className="px-2 py-2">練習方針</th>
                  <th className="px-2 py-2">今季成績</th>
                  <th className="px-2 py-2 text-right">昇降格</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredRoster.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-800/40">
                    <td className="sticky left-0 z-10 bg-slate-900/95 py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => openPlayerModal(p.id)}
                        className="inline-flex items-center gap-1.5 font-bold text-white hover:text-emerald-300"
                      >
                        <span>{p.name}</span>
                        {p.awakened && (
                          <span className="rounded bg-amber-500/20 px-1 text-[9px] font-black text-amber-300">
                            覚
                          </span>
                        )}
                        {p.injuryDays > 0 && (
                          <span className="rounded bg-red-500/20 px-1 text-[9px] font-black text-red-300">
                            傷{p.injuryDays}日
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="px-2 py-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          p.rosterStatus === 'ICHI_GUN'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {p.rosterStatus === 'ICHI_GUN' ? '1軍' : '2軍'}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-slate-300">
                      {POSITION_LABELS[p.primaryPosition]}
                    </td>
                    <td className="px-2 py-2.5 text-slate-300">{p.age}</td>
                    <td className="px-2 py-2.5">
                      <RankBadge value={calcPlayerOverall(p)} />
                    </td>
                    <td className="px-2 py-2.5">
                      <ConditionBadge condition={p.condition} />
                    </td>
                    <td className="px-2 py-2.5 text-slate-300">{p.fatigue}%</td>
                    <td className="px-2 py-2.5">
                      <select
                        aria-label={`${p.name}の練習方針`}
                        value={p.trainingFocus}
                        onChange={(e) =>
                          setPlayerTrainingFocus(p.id, e.target.value as TrainingFocus)
                        }
                        className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-semibold text-slate-200"
                      >
                        {(p.primaryPosition === 'P' ? PITCHER_FOCUSES : BATTER_FOCUSES).map(
                          (f) => (
                            <option key={f} value={f}>
                              {TRAINING_FOCUS_LABELS[f]}
                            </option>
                          ),
                        )}
                      </select>
                    </td>
                    <td className="px-2 py-2.5 text-slate-300">
                      {p.primaryPosition === 'P'
                        ? `防 ${formatEra(p.seasonStats.pitching.earnedRuns, p.seasonStats.pitching.outsPitched)} (${p.seasonStats.pitching.wins}勝${p.seasonStats.pitching.losses}敗)`
                        : `率 ${formatAvg(p.seasonStats.batting.hits, p.seasonStats.batting.ab)} ${p.seasonStats.batting.hr}本 ${p.seasonStats.batting.rbi}点`}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => togglePlayerRosterStatus(p.id)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:border-emerald-400 hover:text-white"
                      >
                        <ArrowDownUp className="h-3 w-3" />
                        {p.rosterStatus === 'ICHI_GUN' ? '2軍へ' : '1軍へ'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
