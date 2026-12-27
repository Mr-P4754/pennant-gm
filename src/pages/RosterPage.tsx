import { useMemo, useState } from 'react';
import { ArrowDownUp, ArrowUpDown, Eye, Sparkles } from 'lucide-react';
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
import {
  ConditionFaceIcon,
  getDirectionalPitchLevels,
  getPositionPlateStyle,
  PitchArsenalChart,
  PowerproRankLetter,
  PowerproRankValue,
  TrajectoryArrow,
} from '../components/player/PowerproVisuals';

type RosterTab = 'LIST' | 'LINEUP' | 'PITCHING';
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

const BATTER_FOCUSES: TrainingFocus[] = ['BALANCED', 'CONTACT', 'POWER', 'SPEED', 'FIELDING'];
const PITCHER_FOCUSES: TrainingFocus[] = ['BALANCED', 'VELOCITY', 'CONTROL', 'STAMINA', 'BREAKING'];

/** 練習方針の短縮ラベル（一覧行の省スペース表示用） */
const SHORT_FOCUS_LABELS: Record<TrainingFocus, string> = {
  BALANCED: 'バランス',
  CONTACT: 'ミート',
  POWER: 'パワー',
  SPEED: '走力',
  FIELDING: '守備',
  VELOCITY: '球速',
  CONTROL: '制球',
  STAMINA: 'スタミナ',
  BREAKING: '変化球',
};

function matchesCategory(pos: Position, cat: CategoryTab): boolean {
  if (cat === 'P') return pos === 'P';
  if (cat === 'BATTER_ALL') return pos !== 'P';
  if (cat === 'C') return pos === 'C';
  if (cat === 'IF') return pos === '1B' || pos === '2B' || pos === '3B' || pos === 'SS';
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

  const [tab, setTab] = useState<RosterTab>('LIST');
  const [category, setCategory] = useState<CategoryTab>('P');
  const [gunFilter, setGunFilter] = useState<'ALL' | 'ICHI_GUN' | 'NI_GUN'>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('OVR');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);

  const [useDHView, setUseDHView] = useState<boolean>(false);
  const [selectedOrderIdx, setSelectedOrderIdx] = useState<number | null>(null);
  const [selectedRotIdx, setSelectedRotIdx] = useState<number | null>(null);
  const [previewPitcherId, setPreviewPitcherId] = useState<string | null>(null);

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
      // 1軍優先（総合順のとき）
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

  // 上部「現在の能力」バーに表示する選択中選手
  const activePlayer: Player | null =
    (selectedPlayerId ? listPlayers.find((p) => p.id === selectedPlayerId) ?? null : null) ??
    listPlayers[0] ??
    null;

  const isPitcherList = category === 'P';

  const lineup = useDHView ? userTeam.lineupDH : userTeam.lineupNoDH;
  const ichiGunBatters = allTeamPlayers
    .filter((p) => p.primaryPosition !== 'P' && p.rosterStatus === 'ICHI_GUN')
    .sort((a, b) => calcPlayerOverall(b) - calcPlayerOverall(a));
  const lineupPlayerIds = new Set(lineup.map((s) => s.playerId));
  const benchBatters = ichiGunBatters.filter((p) => !lineupPlayerIds.has(p.id));

  const activePitcherPreview: Player | null =
    (previewPitcherId && game.players[previewPitcherId]?.pitcher
      ? game.players[previewPitcherId]
      : null) ??
    (userTeam.rotation[0] ? game.players[userTeam.rotation[0]] : null) ??
    allTeamPlayers.find((p) => p.pitcher) ??
    null;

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

  const handleSwitchCategory = (nextCat: CategoryTab) => {
    setCategory(nextCat);
    setSortKey('OVR');
    setSelectedPlayerId(null);
  };

  return (
    <div className="space-y-2.5">
      {/* 超コンパクト上段バー：モードタブ＋人数サマリー＋自動編成を1〜2行に集約 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
          {[
            { id: 'LIST' as const, label: '能力一覧・練習' },
            { id: 'LINEUP' as const, label: 'スタメン' },
            { id: 'PITCHING' as const, label: '投手起用' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setSelectedOrderIdx(null);
                setSelectedRotIdx(null);
              }}
              className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-black transition ${
                tab === t.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold tabular-nums">
          <span className="rounded bg-slate-900 px-2 py-1 text-slate-200 ring-1 ring-slate-800">
            1軍 <strong className="text-sky-300">{ichiGunCount}</strong>/31 ・ 計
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
              setSelectedOrderIdx(null);
              setSelectedRotIdx(null);
              showToast('ベストオーダー・ローテを自動編成しました');
            }}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25"
          >
            <Sparkles className="h-3.5 w-3.5" />
            おまかせ
          </button>
        </div>
      </div>

      {/* ========================================================================
          タブ1: パワプロ式「能力一覧・練習」（上部固定能力バー ＋ 高密度1行一覧）
         ======================================================================== */}
      {tab === 'LIST' && (
        <div className="space-y-2">
          {/* 上部固定：選択中選手の「現在の能力」バー（パワプロ春季キャンプ準拠） */}
          {activePlayer && (
            <section className="rounded-xl border-2 border-sky-500/50 bg-slate-900/95 p-2.5 shadow-lg">
              {/* 1段目：選手名・基本情報・操作ボタン */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  {(() => {
                    const st = getPositionPlateStyle(activePlayer.primaryPosition);
                    return (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-sm font-black ${st.bg} ${st.border} ${st.text}`}
                      >
                        <span>{POSITION_LABELS[activePlayer.primaryPosition]}</span>
                        <span>{activePlayer.name}</span>
                      </span>
                    );
                  })()}
                  <ConditionFaceIcon condition={activePlayer.condition} size={20} />
                  <span className="text-[11px] font-bold text-slate-300 tabular-nums">
                    {activePlayer.rosterStatus === 'ICHI_GUN' ? '1軍' : '2軍'} ・{' '}
                    {activePlayer.age}歳 ・{' '}
                    {activePlayer.throwHand === 'R' ? '右' : '左'}
                    {activePlayer.batHand === 'R' ? '右' : activePlayer.batHand === 'L' ? '左' : '両'}{' '}
                    ・ 疲{activePlayer.fatigue}%
                  </span>
                  {activePlayer.injuryDays > 0 && (
                    <span className="rounded bg-red-500/25 px-1.5 py-0.5 text-[10px] font-black text-red-300">
                      負傷 残{activePlayer.injuryDays}日
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    aria-label="選択中選手の個人練習"
                    value={activePlayer.trainingFocus}
                    onChange={(e) =>
                      setPlayerTrainingFocus(activePlayer.id, e.target.value as TrainingFocus)
                    }
                    className="h-8 rounded-lg border border-fuchsia-400/50 bg-fuchsia-950/50 px-2 text-[11px] font-bold text-fuchsia-200"
                  >
                    {(activePlayer.primaryPosition === 'P' ? PITCHER_FOCUSES : BATTER_FOCUSES).map(
                      (f) => (
                        <option key={f} value={f} className="bg-slate-900 text-white">
                          練習: {TRAINING_FOCUS_LABELS[f]}
                        </option>
                      ),
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => togglePlayerRosterStatus(activePlayer.id)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-[11px] font-bold text-white hover:border-emerald-400"
                  >
                    <ArrowDownUp className="h-3 w-3 text-emerald-400" />
                    {activePlayer.rosterStatus === 'ICHI_GUN' ? '2軍へ' : '1軍へ'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openPlayerModal(activePlayer.id)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-sky-500 px-2.5 text-[11px] font-black text-slate-950 hover:bg-sky-400"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    詳細シート
                  </button>
                </div>
              </div>

              {/* 2段目：現在の能力（数値付きフル表示・折り返し対応で横スクロールなし） */}
              <div className="mt-2">
                {activePlayer.primaryPosition === 'P' && activePlayer.pitcher ? (
                  (() => {
                    const dirs = getDirectionalPitchLevels(
                      activePlayer.pitcher.pitches,
                      activePlayer.throwHand,
                    );
                    const fmtDir = (arr: number[]) => (arr.length > 0 ? arr.join(' ') : '-');
                    return (
                      <div className="grid grid-cols-4 gap-1.5 text-center sm:grid-cols-8">
                        <div className="rounded bg-slate-950/80 px-1.5 py-1">
                          <div className="text-[9px] text-slate-400">球速</div>
                          <div className="text-sm font-black tabular-nums text-white">
                            {activePlayer.pitcher.velocity}
                            <span className="text-[9px] font-normal text-slate-400">km</span>
                          </div>
                        </div>
                        <div className="rounded bg-slate-950/80 px-1.5 py-1">
                          <div className="text-[9px] text-slate-400">コントロール</div>
                          <PowerproRankValue value={activePlayer.pitcher.control} compact />
                        </div>
                        <div className="rounded bg-slate-950/80 px-1.5 py-1">
                          <div className="text-[9px] text-slate-400">スタミナ</div>
                          <PowerproRankValue value={activePlayer.pitcher.stamina} compact />
                        </div>
                        <div className="rounded bg-slate-950/80 px-1.5 py-1">
                          <div className="text-[9px] text-sky-400">←</div>
                          <div className="text-xs font-black tabular-nums text-sky-200">
                            {fmtDir(dirs.left)}
                          </div>
                        </div>
                        <div className="rounded bg-slate-950/80 px-1.5 py-1">
                          <div className="text-[9px] text-sky-400">↙</div>
                          <div className="text-xs font-black tabular-nums text-sky-200">
                            {fmtDir(dirs.downLeft)}
                          </div>
                        </div>
                        <div className="rounded bg-slate-950/80 px-1.5 py-1">
                          <div className="text-[9px] text-sky-400">↓</div>
                          <div className="text-xs font-black tabular-nums text-sky-200">
                            {fmtDir(dirs.down)}
                          </div>
                        </div>
                        <div className="rounded bg-slate-950/80 px-1.5 py-1">
                          <div className="text-[9px] text-sky-400">↘</div>
                          <div className="text-xs font-black tabular-nums text-sky-200">
                            {fmtDir(dirs.downRight)}
                          </div>
                        </div>
                        <div className="rounded bg-slate-950/80 px-1.5 py-1">
                          <div className="text-[9px] text-sky-400">→</div>
                          <div className="text-xs font-black tabular-nums text-sky-200">
                            {fmtDir(dirs.right)}
                          </div>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="grid grid-cols-4 gap-1.5 text-center sm:grid-cols-7">
                    <div className="rounded bg-slate-950/80 px-1.5 py-1">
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
                      { label: '守備力', val: activePlayer.batter.fielding },
                      { label: '捕球', val: activePlayer.batter.catching },
                    ].map((s) => (
                      <div key={s.label} className="rounded bg-slate-950/80 px-1.5 py-1">
                        <div className="text-[9px] text-slate-400">{s.label}</div>
                        <PowerproRankValue value={s.val} compact />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* パワプロ式 区分タブ（投手/野手/捕手/内野手/外野手）＋ 1・2軍 ＋ 並び替え */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap gap-1">
              {[
                { id: 'P' as const, label: '投手', activeCls: 'bg-rose-600 text-white' },
                { id: 'BATTER_ALL' as const, label: '野手', activeCls: 'bg-blue-600 text-white' },
                { id: 'C' as const, label: '捕手', activeCls: 'bg-sky-500 text-slate-950' },
                { id: 'IF' as const, label: '内野手', activeCls: 'bg-amber-500 text-slate-950' },
                { id: 'OF' as const, label: '外野手', activeCls: 'bg-emerald-500 text-slate-950' },
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSwitchCategory(c.id)}
                  className={`min-h-[34px] rounded-t-lg px-3 py-1 text-xs font-black transition ${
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
                    className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                      gunFilter === val ? 'bg-slate-700 text-white' : 'text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1">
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
                        コントロール順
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
                        守備力順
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
            </div>
          </div>

          {/* パワプロ式 高密度1行一覧（横スクロール完全ゼロ・ビューポート内スクロールで縦も最小） */}
          <section className="overflow-hidden rounded-xl border-2 border-slate-700/90 bg-slate-900/90 shadow-lg">
            {/* 固定列見出し */}
            {isPitcherList ? (
              <div className="grid grid-cols-[20px_minmax(0,1fr)_22px_36px_24px_24px_56px] items-center gap-1 border-b border-slate-800 bg-slate-950/90 px-2 py-1.5 text-center text-[10px] font-bold text-slate-400 sm:grid-cols-[24px_minmax(0,1.4fr)_24px_34px_42px_28px_28px_22px_22px_22px_22px_22px_78px]">
                <span>軍</span>
                <span className="text-left pl-1">名前</span>
                <span>調</span>
                <span className="hidden sm:inline">投打</span>
                <span>球速</span>
                <span>コ</span>
                <span>ス</span>
                <span className="sm:hidden">変化球</span>
                <span className="hidden text-sky-400 sm:inline">←</span>
                <span className="hidden text-sky-400 sm:inline">↙</span>
                <span className="hidden text-sky-400 sm:inline">↓</span>
                <span className="hidden text-sky-400 sm:inline">↘</span>
                <span className="hidden text-sky-400 sm:inline">→</span>
                <span className="hidden sm:inline">練習</span>
              </div>
            ) : (
              <div className="grid grid-cols-[18px_minmax(0,1fr)_20px_20px_22px_22px_22px_22px_22px_22px] items-center gap-0.5 border-b border-slate-800 bg-slate-950/90 px-2 py-1.5 text-center text-[10px] font-bold text-slate-400 sm:grid-cols-[24px_minmax(0,1.4fr)_24px_34px_26px_28px_28px_28px_28px_28px_28px_78px] sm:gap-1">
                <span>軍</span>
                <span className="text-left pl-1">名前</span>
                <span>調</span>
                <span className="hidden sm:inline">投打</span>
                <span>弾</span>
                <span>ミ</span>
                <span>パ</span>
                <span>走</span>
                <span>肩</span>
                <span>守</span>
                <span>捕</span>
                <span className="hidden sm:inline">練習</span>
              </div>
            )}

            {/* スリム1行リスト本体（高さ固定コンテナでページ全体の縦伸びを防止） */}
            <div className="max-h-[calc(100dvh-310px)] min-h-[280px] divide-y divide-slate-800/70 overflow-y-auto">
              {listPlayers.map((p) => {
                const st = getPositionPlateStyle(p.primaryPosition);
                const isSelected = activePlayer?.id === p.id;
                const handStr = `${p.throwHand === 'R' ? '右' : '左'}${
                  p.batHand === 'R' ? '右' : p.batHand === 'L' ? '左' : '両'
                }`;

                if (isPitcherList && p.pitcher) {
                  const dirs = getDirectionalPitchLevels(p.pitcher.pitches, p.throwHand);
                  const compactPitches = p.pitcher.pitches
                    .slice(0, 3)
                    .map((pt) => pt.level)
                    .join('-');
                  return (
                    <div
                      key={p.id}
                      onClick={() => setSelectedPlayerId(p.id)}
                      onDoubleClick={() => openPlayerModal(p.id)}
                      className={`grid cursor-pointer grid-cols-[20px_minmax(0,1fr)_22px_36px_24px_24px_56px] items-center gap-1 px-2 py-1 text-center tabular-nums transition sm:grid-cols-[24px_minmax(0,1.4fr)_24px_34px_42px_28px_28px_22px_22px_22px_22px_22px_78px] ${
                        isSelected
                          ? 'bg-sky-500/20 ring-1 ring-inset ring-amber-400/90'
                          : 'hover:bg-slate-800/60'
                      }`}
                    >
                      <span
                        className={`text-xs font-black ${
                          p.rosterStatus === 'ICHI_GUN' ? 'text-sky-300' : 'text-slate-500'
                        }`}
                      >
                        {p.rosterStatus === 'ICHI_GUN' ? '1' : '2'}
                      </span>

                      <div
                        className={`flex min-w-0 items-center justify-between gap-1 rounded border px-1.5 py-0.5 text-left ${st.bg} ${st.border}`}
                      >
                        <span className={`truncate text-xs font-black ${st.text}`}>{p.name}</span>
                        {p.injuryDays > 0 && (
                          <span className="shrink-0 rounded bg-red-600 px-1 text-[9px] font-black text-white">
                            傷
                          </span>
                        )}
                      </div>

                      <div className="flex justify-center">
                        <ConditionFaceIcon condition={p.condition} size={18} />
                      </div>

                      <span className="hidden text-[10px] font-bold text-slate-300 sm:inline">
                        {handStr}
                      </span>

                      <span className="text-xs font-black text-white">{p.pitcher.velocity}</span>
                      <PowerproRankLetter value={p.pitcher.control} />
                      <PowerproRankLetter value={p.pitcher.stamina} />

                      {/* スマホ用 変化量要約 */}
                      <span className="truncate text-[10px] font-bold text-sky-300 sm:hidden">
                        {compactPitches || '-'}
                      </span>

                      {/* タブレット/PC用 5方向変化量 */}
                      <span className="hidden text-xs font-black text-sky-200 sm:inline">
                        {dirs.left.join('') || ''}
                      </span>
                      <span className="hidden text-xs font-black text-sky-200 sm:inline">
                        {dirs.downLeft.join('') || ''}
                      </span>
                      <span className="hidden text-xs font-black text-sky-200 sm:inline">
                        {dirs.down.join('') || ''}
                      </span>
                      <span className="hidden text-xs font-black text-sky-200 sm:inline">
                        {dirs.downRight.join('') || ''}
                      </span>
                      <span className="hidden text-xs font-black text-sky-200 sm:inline">
                        {dirs.right.join('') || ''}
                      </span>

                      <span className="hidden truncate rounded border border-fuchsia-500/40 bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-200 sm:inline">
                        {SHORT_FOCUS_LABELS[p.trainingFocus]}
                      </span>
                    </div>
                  );
                }

                // 野手1行
                return (
                  <div
                    key={p.id}
                    onClick={() => setSelectedPlayerId(p.id)}
                    onDoubleClick={() => openPlayerModal(p.id)}
                    className={`grid cursor-pointer grid-cols-[18px_minmax(0,1fr)_20px_20px_22px_22px_22px_22px_22px_22px] items-center gap-0.5 px-2 py-1 text-center tabular-nums transition sm:grid-cols-[24px_minmax(0,1.4fr)_24px_34px_26px_28px_28px_28px_28px_28px_28px_78px] sm:gap-1 ${
                      isSelected
                        ? 'bg-sky-500/20 ring-1 ring-inset ring-amber-400/90'
                        : 'hover:bg-slate-800/60'
                    }`}
                  >
                    <span
                      className={`text-xs font-black ${
                        p.rosterStatus === 'ICHI_GUN' ? 'text-sky-300' : 'text-slate-500'
                      }`}
                    >
                      {p.rosterStatus === 'ICHI_GUN' ? '1' : '2'}
                    </span>

                    <div
                      className={`flex min-w-0 items-center justify-between gap-1 rounded border px-1.5 py-0.5 text-left ${st.bg} ${st.border}`}
                    >
                      <span className={`truncate text-xs font-black ${st.text}`}>{p.name}</span>
                      {p.injuryDays > 0 && (
                        <span className="shrink-0 rounded bg-red-600 px-1 text-[9px] font-black text-white">
                          傷
                        </span>
                      )}
                    </div>

                    <div className="flex justify-center">
                      <ConditionFaceIcon condition={p.condition} size={17} />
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

                    <span className="hidden truncate rounded border border-fuchsia-500/40 bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-200 sm:inline">
                      {SHORT_FOCUS_LABELS[p.trainingFocus]}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* ========================================================================
          タブ2: スタメン・打順（9人が1画面にスッキリ収まる超スリム1行レイアウト）
         ======================================================================== */}
      {tab === 'LINEUP' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5 lg:col-span-7">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setUseDHView(false);
                    setSelectedOrderIdx(null);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-bold ${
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
                  className={`rounded-md px-2.5 py-1 text-xs font-bold ${
                    useDHView ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  DHあり
                </button>
              </div>
              <span className="text-[11px] text-slate-400">
                {selectedOrderIdx !== null
                  ? `${selectedOrderIdx + 1}番を選択中 → 入替先をタップ`
                  : 'タップで選択 → 別の打順や控えと入替'}
              </span>
            </div>

            <div className="space-y-1">
              {lineup.map((slot, idx) => {
                const p = game.players[slot.playerId];
                if (!p) return null;
                const st = getPositionPlateStyle(slot.position);
                const isSelected = selectedOrderIdx === idx;
                return (
                  <div
                    key={`${slot.order}_${slot.playerId}`}
                    onClick={() => handleTapOrderSlot(idx)}
                    className={`grid cursor-pointer grid-cols-[18px_22px_minmax(0,1fr)_20px_20px_22px_22px_22px_22px] items-center gap-1 rounded-lg border px-2 py-1 text-center tabular-nums transition ${
                      isSelected
                        ? 'border-emerald-400 bg-emerald-500/20 ring-1 ring-emerald-400'
                        : 'border-slate-800/90 bg-slate-950/65 hover:border-slate-700'
                    }`}
                  >
                    <span className="text-xs font-black text-emerald-400">{slot.order}</span>
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-black ${st.badgeBg}`}
                    >
                      {POSITION_LABELS[slot.position]}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openPlayerModal(p.id);
                      }}
                      className="truncate text-left text-xs font-black text-white hover:text-emerald-300"
                    >
                      {p.name}
                    </button>
                    <div className="flex justify-center">
                      <ConditionFaceIcon condition={p.condition} size={17} />
                    </div>
                    <span className="text-xs font-black text-amber-300">{p.batter.trajectory}</span>
                    <PowerproRankLetter value={p.batter.contact} />
                    <PowerproRankLetter value={p.batter.power} />
                    <PowerproRankLetter value={p.batter.speed} />
                    <PowerproRankLetter value={p.batter.fielding} />
                  </div>
                );
              })}
            </div>
            <div className="mt-1.5 flex justify-end gap-2 pr-1 text-[10px] text-slate-500">
              <span>列順：弾 / ミ / パ / 走 / 守</span>
            </div>
          </div>

          {/* 1軍ベンチ控え野手（スリム一覧） */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5 lg:col-span-5">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-black text-white">1軍ベンチ控え（{benchBatters.length}名）</h2>
              <span className="text-[10px] text-slate-400">
                {selectedOrderIdx !== null ? 'タップでスタメン交代' : 'タップで能力シート'}
              </span>
            </div>
            <div className="max-h-[380px] space-y-1 overflow-y-auto pr-0.5">
              {benchBatters.map((p) => {
                const st = getPositionPlateStyle(p.primaryPosition);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleTapBenchBatter(p.id)}
                    className={`grid w-full grid-cols-[22px_minmax(0,1fr)_20px_22px_22px_22px_40px] items-center gap-1 rounded-lg border px-2 py-1 text-center tabular-nums transition ${st.bg} ${st.border} hover:brightness-110`}
                  >
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-black ${st.badgeBg}`}
                    >
                      {POSITION_LABELS[p.primaryPosition]}
                    </span>
                    <span className="truncate text-left text-xs font-black text-white">
                      {p.name}
                    </span>
                    <div className="flex justify-center">
                      <ConditionFaceIcon condition={p.condition} size={16} />
                    </div>
                    <PowerproRankLetter value={p.batter.contact} />
                    <PowerproRankLetter value={p.batter.power} />
                    <PowerproRankLetter value={p.batter.speed} />
                    <span className="text-[10px] text-slate-200/90">
                      {formatAvg(p.seasonStats.batting.hits, p.seasonStats.batting.ab)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================
          タブ3: 投手起用（パワプロ式 先発・中継ぎ・抑え＋右変化球チャート）
         ======================================================================== */}
      {tab === 'PITCHING' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <section className="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5">
              <div className="mb-2 flex items-center justify-between rounded bg-rose-600/30 px-2.5 py-1">
                <h2 className="text-xs font-black text-rose-200">先発ローテーション</h2>
                <span className="text-[10px] text-rose-200/80">2名タップで登板順入替</span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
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
                      className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 transition ${
                        isSwapTarget
                          ? 'border-emerald-400 bg-emerald-500/20'
                          : isPreviewed
                            ? 'border-amber-400/80 bg-rose-500/20'
                            : 'border-rose-500/30 bg-rose-500/10 hover:border-rose-400/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] font-black text-rose-300">#{idx + 1}</span>
                          {isNext && (
                            <span className="rounded bg-emerald-500 px-1 text-[9px] font-black text-slate-950">
                              次
                            </span>
                          )}
                          <span className="truncate text-xs font-black text-white">{p.name}</span>
                        </div>
                        <div className="text-[10px] text-slate-300 tabular-nums">
                          {p.pitcher.velocity}km 防
                          {formatEra(
                            p.seasonStats.pitching.earnedRuns,
                            p.seasonStats.pitching.outsPitched,
                          )}{' '}
                          疲{p.fatigue}%
                        </div>
                      </div>
                      <ConditionFaceIcon condition={p.condition} size={18} />
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5 space-y-2.5">
              {[
                {
                  title: '勝ち継投',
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
                  title: '抑え',
                  headerCls: 'bg-amber-600/30 text-amber-200',
                  cardCls: 'border-amber-500/35 bg-amber-500/10',
                  ids: userTeam.relieverRoles.closerId ? [userTeam.relieverRoles.closerId] : [],
                },
              ].map((group) => (
                <div key={group.title}>
                  <div className={`mb-1.5 rounded px-2.5 py-0.5 text-[11px] font-black ${group.headerCls}`}>
                    {group.title}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {group.ids.map((pid) => {
                      const p = game.players[pid];
                      if (!p || !p.pitcher) return null;
                      const isPreviewed = activePitcherPreview?.id === pid;
                      return (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => setPreviewPitcherId(pid)}
                          className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-left transition ${
                            isPreviewed ? 'border-amber-400 bg-slate-800' : group.cardCls
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-black text-white">{p.name}</div>
                            <div className="text-[10px] text-slate-300 tabular-nums">
                              {p.pitcher.velocity}km {p.seasonStats.pitching.saves}S{' '}
                              {p.seasonStats.pitching.holds}H
                            </div>
                          </div>
                          <ConditionFaceIcon condition={p.condition} size={17} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>
          </div>

          <div className="lg:col-span-5">
            {activePitcherPreview && activePitcherPreview.pitcher && (
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 shadow-xl">
                <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded border border-rose-400/60 bg-rose-500/30 px-2 py-0.5 text-xs font-black text-rose-100">
                      {activePitcherPreview.name}
                    </span>
                    <ConditionFaceIcon condition={activePitcherPreview.condition} size={20} />
                  </div>
                  <button
                    type="button"
                    onClick={() => openPlayerModal(activePitcherPreview.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-black text-slate-950 hover:bg-sky-400"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    詳細シート
                  </button>
                </div>

                <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded bg-slate-950/80 p-1.5">
                    <div className="text-[9px] text-slate-400">球速</div>
                    <div className="text-sm font-black text-white tabular-nums">
                      {activePitcherPreview.pitcher.velocity}km
                    </div>
                  </div>
                  <div className="rounded bg-slate-950/80 p-1.5">
                    <div className="text-[9px] text-slate-400">コントロール</div>
                    <PowerproRankValue value={activePitcherPreview.pitcher.control} compact />
                  </div>
                  <div className="rounded bg-slate-950/80 p-1.5">
                    <div className="text-[9px] text-slate-400">スタミナ</div>
                    <PowerproRankValue value={activePitcherPreview.pitcher.stamina} compact />
                  </div>
                </div>

                <div className="mt-2 rounded-lg border border-slate-800 bg-slate-950/75 p-1.5">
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
    </div>
  );
}
