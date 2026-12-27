import { useMemo, useState } from 'react';
import { ArrowDownUp, Eye, Sparkles } from 'lucide-react';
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
import type { Player, Position, TrainingFocus } from '../types/player';
import { PowerproAbilitySheet } from '../components/player/PowerproAbilitySheet';
import {
  ConditionFaceIcon,
  getPositionPlateStyle,
  PitchArsenalChart,
  PowerproRankValue,
  TrajectoryArrow,
} from '../components/player/PowerproVisuals';

type RosterTab = 'DATA' | 'LINEUP' | 'PITCHING' | 'MANAGE';
type PosGroupFilter = 'ALL' | 'P' | 'C' | 'IF' | 'OF';

const BATTER_FOCUSES: TrainingFocus[] = ['BALANCED', 'CONTACT', 'POWER', 'SPEED', 'FIELDING'];
const PITCHER_FOCUSES: TrainingFocus[] = ['BALANCED', 'VELOCITY', 'CONTROL', 'STAMINA', 'BREAKING'];

function matchesPosGroup(pos: Position, group: PosGroupFilter): boolean {
  if (group === 'ALL') return true;
  if (group === 'P') return pos === 'P';
  if (group === 'C') return pos === 'C';
  if (group === 'IF') return pos === '1B' || pos === '2B' || pos === '3B' || pos === 'SS';
  return pos === 'LF' || pos === 'CF' || pos === 'RF';
}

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

  const [tab, setTab] = useState<RosterTab>('DATA');
  const [useDHView, setUseDHView] = useState<boolean>(false);
  const [selectedOrderIdx, setSelectedOrderIdx] = useState<number | null>(null);
  const [selectedRotIdx, setSelectedRotIdx] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ICHI_GUN' | 'NI_GUN'>('ALL');
  const [posGroup, setPosGroup] = useState<PosGroupFilter>('ALL');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [previewPitcherId, setPreviewPitcherId] = useState<string | null>(null);

  const userTeam = game ? game.teams[game.userTeamId] : null;

  const allTeamPlayers = useMemo(() => {
    if (!game || !userTeam) return [];
    return getTeamPlayers(userTeam.id, game.players).sort((a, b) => {
      if (a.rosterStatus !== b.rosterStatus) return a.rosterStatus === 'ICHI_GUN' ? -1 : 1;
      const posOrder: Record<Position, number> = {
        P: 0,
        C: 1,
        '1B': 2,
        '2B': 3,
        '3B': 4,
        SS: 5,
        LF: 6,
        CF: 7,
        RF: 8,
      };
      if (posOrder[a.primaryPosition] !== posOrder[b.primaryPosition]) {
        return posOrder[a.primaryPosition] - posOrder[b.primaryPosition];
      }
      return calcPlayerOverall(b) - calcPlayerOverall(a);
    });
  }, [game, userTeam]);

  if (!game || !userTeam) return null;

  // ポジション別人数集計（パワプロ上部バー）
  const countByPos = (pos: Position | Position[]) => {
    const arr = Array.isArray(pos) ? pos : [pos];
    return allTeamPlayers.filter((p) => arr.includes(p.primaryPosition)).length;
  };
  const ichiGunCount = allTeamPlayers.filter((p) => p.rosterStatus === 'ICHI_GUN').length;

  const filteredPlayers = allTeamPlayers
    .filter((p) => (statusFilter === 'ALL' ? true : p.rosterStatus === statusFilter))
    .filter((p) => matchesPosGroup(p.primaryPosition, posGroup));

  const activeDataPlayer: Player | null =
    (selectedPlayerId && game.players[selectedPlayerId]?.teamId === userTeam.id
      ? game.players[selectedPlayerId]
      : null) ??
    filteredPlayers[0] ??
    allTeamPlayers[0] ??
    null;

  const activePitcherPreview: Player | null =
    (previewPitcherId && game.players[previewPitcherId]?.pitcher
      ? game.players[previewPitcherId]
      : null) ??
    (userTeam.rotation[0] ? game.players[userTeam.rotation[0]] : null) ??
    allTeamPlayers.find((p) => p.pitcher) ??
    null;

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

  const handleTapRotationSlot = async (idx: number, pitcherId: string) => {
    setPreviewPitcherId(pitcherId);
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

  const ichiGunList = filteredPlayers.filter((p) => p.rosterStatus === 'ICHI_GUN');
  const niGunList = filteredPlayers.filter((p) => p.rosterStatus === 'NI_GUN');

  return (
    <div className="space-y-4">
      {/* ヘッダー＆自動編成 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black text-white sm:text-xl">チーム編成・選手データ</h1>
          <p className="text-[11px] text-slate-400">
            横スクロール不要の縦一覧・パワプロ風能力シートで選手を確認・起用できます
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
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
        >
          <Sparkles className="h-3.5 w-3.5" />
          自動ベスト編成
        </button>
      </div>

      {/* パワプロ風 ポジション別人数サマリーバー（折り返し対応で横スクロールなし） */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 text-[11px] font-bold tabular-nums">
        <span className="rounded bg-slate-800 px-2 py-0.5 text-white">
          計 {allTeamPlayers.length}/70人
        </span>
        <span className="rounded bg-sky-500/20 px-2 py-0.5 text-sky-300">
          1軍 {ichiGunCount}/31
        </span>
        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-200">
          投 {countByPos('P')}
        </span>
        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-200">
          捕 {countByPos('C')}
        </span>
        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">
          一 {countByPos('1B')}
        </span>
        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">
          二 {countByPos('2B')}
        </span>
        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">
          三 {countByPos('3B')}
        </span>
        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">
          遊 {countByPos('SS')}
        </span>
        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-200">
          外 {countByPos(['LF', 'CF', 'RF'])}
        </span>
      </div>

      {/* メインタブ（4等分グリッド・横はみ出しゼロ） */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {[
          { id: 'DATA' as const, label: '選手データ' },
          { id: 'LINEUP' as const, label: 'スタメン・打順' },
          { id: 'PITCHING' as const, label: '投手起用' },
          { id: 'MANAGE' as const, label: '1・2軍＆練習' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setSelectedOrderIdx(null);
              setSelectedRotIdx(null);
            }}
            className={`min-h-[42px] rounded-xl px-2 py-2 text-xs font-black transition ${
              tab === t.id
                ? 'bg-emerald-500 text-slate-950 shadow'
                : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ================================================================
          タブ1: 選手データ（パワプロ2024風 左リスト＋右能力シート / スマホ縦配置）
         ================================================================ */}
      {tab === 'DATA' && (
        <div className="space-y-3">
          {/* 絞り込みバー（折り返しのみ・横スクロールなし） */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['ALL', 'すべて'],
                  ['P', '投手'],
                  ['C', '捕手'],
                  ['IF', '内野'],
                  ['OF', '外野'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setPosGroup(val)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                    posGroup === val
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-900 text-slate-300 ring-1 ring-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-1">
              {(
                [
                  ['ALL', '全軍'],
                  ['ICHI_GUN', '1軍'],
                  ['NI_GUN', '2軍'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStatusFilter(val)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                    statusFilter === val
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-900 text-slate-300 ring-1 ring-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* マスター＆ディテール（PCでは左リスト＋右シート、スマホでは上シート＋下2列プレート） */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* パワプロ能力シート（スマホ時は上に表示してすぐ見れる） */}
            <div className="order-1 lg:order-2 lg:col-span-8 xl:col-span-9">
              {activeDataPlayer ? (
                <PowerproAbilitySheet
                  key={activeDataPlayer.id}
                  player={activeDataPlayer}
                  team={userTeam}
                  isUserTeam
                  onToggleRoster={togglePlayerRosterStatus}
                  onChangeTrainingFocus={setPlayerTrainingFocus}
                />
              ) : (
                <div className="rounded-2xl border border-slate-800 bg-slate-900 p-10 text-center text-xs text-slate-400">
                  該当する選手がいません
                </div>
              )}
            </div>

            {/* 選手プレート一覧（PCは縦1列リスト、スマホ/タブレットは2〜3列グリッド） */}
            <div className="order-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-2.5 lg:order-1 lg:col-span-4 xl:col-span-3">
              <div className="mb-2 flex items-center justify-between px-1 text-[11px] text-slate-400">
                <span className="font-bold">選手一覧（{filteredPlayers.length}名）</span>
                <span>タップで表示</span>
              </div>
              <div className="grid max-h-[540px] grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3 lg:grid-cols-1">
                {filteredPlayers.map((p) => {
                  const st = getPositionPlateStyle(p.primaryPosition);
                  const isActive = activeDataPlayer?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlayerId(p.id)}
                      className={`flex min-h-[40px] items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-left transition ${st.bg} ${
                        isActive
                          ? 'border-white ring-2 ring-amber-400/90'
                          : `${st.border} opacity-85 hover:opacity-100`
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9px] font-black ${
                            p.rosterStatus === 'ICHI_GUN'
                              ? 'bg-slate-950/75 text-sky-300'
                              : 'bg-slate-950/50 text-slate-400'
                          }`}
                        >
                          {p.rosterStatus === 'ICHI_GUN' ? '1' : '2'}
                        </span>
                        <span className={`truncate text-xs font-black ${st.text}`}>{p.name}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {p.injuryDays > 0 && (
                          <span className="rounded bg-red-600 px-1 text-[9px] font-black text-white">
                            傷
                          </span>
                        )}
                        <ConditionFaceIcon condition={p.condition} size={17} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          タブ2: スタメン・打順（横スクロールゼロのコンパクトカード）
         ================================================================ */}
      {tab === 'LINEUP' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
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
                  ? `${selectedOrderIdx + 1}番を選択中 → 入替先をタップ`
                  : '行タップで選択 → 別の打順やベンチと入替'}
              </span>
            </div>

            <div className="mt-3 space-y-1.5">
              {lineup.map((slot, idx) => {
                const p = game.players[slot.playerId];
                if (!p) return null;
                const st = getPositionPlateStyle(slot.position);
                const isSelected = selectedOrderIdx === idx;
                return (
                  <div
                    key={`${slot.order}_${slot.playerId}`}
                    onClick={() => handleTapOrderSlot(idx)}
                    className={`flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                      isSelected
                        ? 'border-emerald-400 bg-emerald-500/20 ring-1 ring-emerald-400/60'
                        : 'border-slate-800 bg-slate-950/65 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="w-5 text-center text-sm font-black text-emerald-400 tabular-nums">
                        {slot.order}
                      </span>
                      <span
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[11px] font-black ${st.badgeBg}`}
                      >
                        {POSITION_LABELS[slot.position]}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openPlayerModal(p.id);
                        }}
                        className="truncate text-left text-sm font-black text-white hover:text-emerald-300"
                      >
                        {p.name}
                      </button>
                      <ConditionFaceIcon condition={p.condition} size={18} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                      <TrajectoryArrow level={p.batter.trajectory} />
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] text-slate-400">ミ</span>
                        <PowerproRankValue value={p.batter.contact} compact />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] text-slate-400">パ</span>
                        <PowerproRankValue value={p.batter.power} compact />
                      </div>
                      <div className="hidden items-center gap-1.5 sm:flex">
                        <span className="text-[10px] text-slate-400">走</span>
                        <PowerproRankValue value={p.batter.speed} compact />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 1軍控え野手 */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5">
            <h2 className="text-sm font-black text-white">1軍ベンチ控え野手</h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {selectedOrderIdx !== null
                ? 'タップで選択中スタメンと交代'
                : 'タップでパワプロ能力シートを表示'}
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              {benchBatters.map((p) => {
                const st = getPositionPlateStyle(p.primaryPosition);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleTapBenchBatter(p.id)}
                    className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${st.bg} ${st.border} hover:brightness-110`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-black ${st.badgeBg}`}
                        >
                          {POSITION_LABELS[p.primaryPosition]}
                        </span>
                        <span className="truncate text-xs font-black text-white">{p.name}</span>
                        <ConditionFaceIcon condition={p.condition} size={16} />
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-200/80 tabular-nums">
                        率 {formatAvg(p.seasonStats.batting.hits, p.seasonStats.batting.ab)} ・ ミ
                        {p.batter.contact} パ{p.batter.power} 走{p.batter.speed}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          タブ3: 投手起用（パワプロ風 役割帯＋右サイド変化球チャート即プレビュー）
         ================================================================ */}
      {tab === 'PITCHING' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            {/* 先発ローテーション */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5">
              <div className="mb-2.5 flex items-center justify-between rounded-lg bg-rose-600/30 px-3 py-1.5">
                <h2 className="text-xs font-black text-rose-200">先発ローテーション</h2>
                <span className="text-[10px] text-rose-200/80">2名タップで登板順入替</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {userTeam.rotation.map((pid, idx) => {
                  const p = game.players[pid];
                  if (!p || !p.pitcher) return null;
                  const isNext =
                    idx === userTeam.rotationIndex % Math.max(1, userTeam.rotation.length);
                  const isSwapTarget = selectedRotIdx === idx;
                  const isPreviewed = activePitcherPreview?.id === pid;
                  return (
                    <div
                      key={pid}
                      onClick={() => handleTapRotationSlot(idx, pid)}
                      className={`flex min-h-[54px] cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                        isSwapTarget
                          ? 'border-emerald-400 bg-emerald-500/20 ring-1 ring-emerald-400'
                          : isPreviewed
                            ? 'border-amber-400/70 bg-rose-500/20'
                            : 'border-rose-500/30 bg-rose-500/10 hover:border-rose-400/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-black text-rose-300">#{idx + 1}</span>
                          {isNext && (
                            <span className="rounded bg-emerald-500 px-1 py-0.5 text-[9px] font-black text-slate-950">
                              次戦
                            </span>
                          )}
                          <span className="truncate text-xs font-black text-white">{p.name}</span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-300 tabular-nums">
                          {p.pitcher.velocity}km ・ 防
                          {formatEra(
                            p.seasonStats.pitching.earnedRuns,
                            p.seasonStats.pitching.outsPitched,
                          )}{' '}
                          ・ 疲{p.fatigue}%
                        </div>
                      </div>
                      <ConditionFaceIcon condition={p.condition} size={20} />
                    </div>
                  );
                })}
              </div>
            </section>

            {/* ブルペン（中継ぎ・抑え） */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5 space-y-3">
              {[
                {
                  title: '勝ち継投（セットアッパー）',
                  headerCls: 'bg-sky-600/30 text-sky-200',
                  cardCls: 'border-sky-500/30 bg-sky-500/10',
                  ids: userTeam.relieverRoles.setupIds,
                },
                {
                  title: '中継ぎ・ビハインド',
                  headerCls: 'bg-slate-700/60 text-slate-200',
                  cardCls: 'border-slate-700 bg-slate-950/60',
                  ids: userTeam.relieverRoles.middleIds,
                },
                {
                  title: '抑え（クローザー）',
                  headerCls: 'bg-amber-600/30 text-amber-200',
                  cardCls: 'border-amber-500/35 bg-amber-500/10',
                  ids: userTeam.relieverRoles.closerId ? [userTeam.relieverRoles.closerId] : [],
                },
              ].map((group) => (
                <div key={group.title}>
                  <div className={`mb-2 rounded-lg px-3 py-1 text-xs font-black ${group.headerCls}`}>
                    {group.title}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {group.ids.map((pid) => {
                      const p = game.players[pid];
                      if (!p || !p.pitcher) return null;
                      const isPreviewed = activePitcherPreview?.id === pid;
                      return (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => setPreviewPitcherId(pid)}
                          className={`flex min-h-[50px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                            isPreviewed ? 'border-amber-400 bg-slate-800' : group.cardCls
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-black text-white">{p.name}</div>
                            <div className="text-[10px] text-slate-300 tabular-nums">
                              {p.pitcher.velocity}km ・ {p.seasonStats.pitching.games}登板{' '}
                              {p.seasonStats.pitching.saves}S {p.seasonStats.pitching.holds}H
                            </div>
                          </div>
                          <ConditionFaceIcon condition={p.condition} size={18} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>
          </div>

          {/* 右パネル：選択中投手のパワプロ風ミニ能力カード＆変化球チャート */}
          <div className="lg:col-span-5">
            {activePitcherPreview && activePitcherPreview.pitcher && (
              <div className="sticky top-20 rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-xl">
                <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-rose-500/30 border border-rose-400/60 px-2.5 py-1 text-sm font-black text-rose-100">
                      {activePitcherPreview.name}
                    </span>
                    <ConditionFaceIcon condition={activePitcherPreview.condition} size={22} />
                  </div>
                  <button
                    type="button"
                    onClick={() => openPlayerModal(activePitcherPreview.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300 hover:bg-slate-700"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    詳細シート
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-slate-950/80 p-2">
                    <div className="text-[10px] text-slate-400">球速</div>
                    <div className="text-base font-black text-white tabular-nums">
                      {activePitcherPreview.pitcher.velocity}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950/80 p-2">
                    <div className="text-[10px] text-slate-400">コントロール</div>
                    <div className="mt-0.5">
                      <PowerproRankValue value={activePitcherPreview.pitcher.control} compact />
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950/80 p-2">
                    <div className="text-[10px] text-slate-400">スタミナ</div>
                    <div className="mt-0.5">
                      <PowerproRankValue value={activePitcherPreview.pitcher.stamina} compact />
                    </div>
                  </div>
                </div>

                <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/75 p-2">
                  <PitchArsenalChart
                    pitches={activePitcherPreview.pitcher.pitches}
                    throwHand={activePitcherPreview.throwHand}
                    compact
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================
          タブ4: 1・2軍入替＆練習方針（横スクロール完全撤廃のカードグリッド）
         ================================================================ */}
      {tab === 'MANAGE' && (
        <div className="space-y-4">
          {/* フィルタバー */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['ALL', 'すべて'],
                  ['P', '投手'],
                  ['C', '捕手'],
                  ['IF', '内野'],
                  ['OF', '外野'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setPosGroup(val)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                    posGroup === val
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-900 text-slate-300 ring-1 ring-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-1">
              {(
                [
                  ['ALL', '1・2軍すべて'],
                  ['ICHI_GUN', '1軍のみ'],
                  ['NI_GUN', '2軍のみ'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStatusFilter(val)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                    statusFilter === val
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-900 text-slate-300 ring-1 ring-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {[
            {
              title: `1軍（登録 ${ichiGunCount} / 31名）`,
              badgeCls: 'bg-sky-500 text-slate-950',
              list: ichiGunList,
              show: statusFilter !== 'NI_GUN',
            },
            {
              title: `2軍ファーム（${allTeamPlayers.length - ichiGunCount}名）`,
              badgeCls: 'bg-slate-600 text-white',
              list: niGunList,
              show: statusFilter !== 'ICHI_GUN',
            },
          ]
            .filter((sec) => sec.show)
            .map((sec) => (
              <section key={sec.title} className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <span className={`rounded-md px-2.5 py-0.5 text-xs font-black ${sec.badgeCls}`}>
                    {sec.title}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                  {sec.list.map((p) => {
                    const st = getPositionPlateStyle(p.primaryPosition);
                    const isP = p.primaryPosition === 'P' && Boolean(p.pitcher);
                    return (
                      <div
                        key={p.id}
                        className="flex flex-col justify-between gap-2.5 rounded-xl border border-slate-800 bg-slate-900/85 p-3"
                      >
                        {/* 上段：ポジション色プレート + 調子 + 年齢 */}
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => openPlayerModal(p.id)}
                            className={`flex min-w-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-left ${st.bg} ${st.border}`}
                          >
                            <span
                              className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-black ${st.badgeBg}`}
                            >
                              {POSITION_LABELS[p.primaryPosition]}
                            </span>
                            <span className={`truncate text-xs font-black ${st.text}`}>
                              {p.name}
                            </span>
                          </button>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {p.awakened && (
                              <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-black text-amber-300">
                                覚醒
                              </span>
                            )}
                            {p.injuryDays > 0 && (
                              <span className="rounded bg-red-500/25 px-1.5 py-0.5 text-[10px] font-black text-red-300">
                                傷{p.injuryDays}日
                              </span>
                            )}
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {p.age}歳
                            </span>
                            <ConditionFaceIcon condition={p.condition} size={18} />
                          </div>
                        </div>

                        {/* 中段：主要能力コンパクト表示（横はみ出しゼロ） */}
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/70 px-2.5 py-1.5 text-xs tabular-nums">
                          {isP && p.pitcher ? (
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="font-black text-white">{p.pitcher.velocity}km</span>
                              <span className="inline-flex items-center gap-1">
                                <span className="text-[10px] text-slate-400">コ</span>
                                <PowerproRankValue value={p.pitcher.control} compact />
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <span className="text-[10px] text-slate-400">ス</span>
                                <PowerproRankValue value={p.pitcher.stamina} compact />
                              </span>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <TrajectoryArrow level={p.batter.trajectory} />
                              <span className="inline-flex items-center gap-0.5">
                                <span className="text-[10px] text-slate-400">ミ</span>
                                <PowerproRankValue value={p.batter.contact} compact />
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <span className="text-[10px] text-slate-400">パ</span>
                                <PowerproRankValue value={p.batter.power} compact />
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <span className="text-[10px] text-slate-400">走</span>
                                <PowerproRankValue value={p.batter.speed} compact />
                              </span>
                            </div>
                          )}
                          <span className="text-[10px] text-slate-400">疲 {p.fatigue}%</span>
                        </div>

                        {/* 下段：練習方針セレクト + 1軍/2軍昇降格ボタン */}
                        <div className="flex items-center justify-between gap-2">
                          <select
                            aria-label={`${p.name}の練習方針`}
                            value={p.trainingFocus}
                            onChange={(e) =>
                              setPlayerTrainingFocus(p.id, e.target.value as TrainingFocus)
                            }
                            className="min-h-[34px] min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 text-[11px] font-semibold text-slate-200"
                          >
                            {(isP ? PITCHER_FOCUSES : BATTER_FOCUSES).map((f) => (
                              <option key={f} value={f}>
                                {TRAINING_FOCUS_LABELS[f]}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={() => togglePlayerRosterStatus(p.id)}
                            className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-[11px] font-bold text-slate-100 hover:border-emerald-400"
                          >
                            <ArrowDownUp className="h-3 w-3 text-emerald-400" />
                            {p.rosterStatus === 'ICHI_GUN' ? '2軍へ' : '1軍へ'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
        </div>
      )}
    </div>
  );
}
