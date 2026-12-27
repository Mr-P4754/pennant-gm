import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  FastForward,
  Pause,
  Play,
  SkipForward,
  StepForward,
  Swords,
  UserRoundPen,
} from 'lucide-react';
import { DiamondView } from '../components/match/DiamondView';
import { ConditionBadge, RankBadge, TeamChip } from '../components/common/RankBadge';
import { SpecialAbilityBadges } from '../components/common/SpecialAbilityBadges';
import {
  calcBatterOverall,
  calcPitcherOverall,
  formatAvg,
  formatInnings,
  POSITION_LABELS,
} from '../engine/rank';
import { createLiveUserMatchSession } from '../engine/seasonRunner';
import type { MatchSession } from '../engine/matchEngine';
import { useGameStore } from '../store/useGameStore';
import { useUIStore } from '../store/useUIStore';
import type { ManagerCommand, MatchLiveSnapshot } from '../types/match';

type SubModalType = null | 'PINCH_HIT' | 'PINCH_RUN' | 'CHANGE_PITCHER';

/**
 * 1試合テキスト速報・ミニ球場観戦・簡易采配画面（Phase 2コア）
 */
export function MatchPage() {
  const navigate = useNavigate();
  const game = useGameStore((s) => s.game);
  const commitWatchedMatch = useGameStore((s) => s.commitWatchedMatch);
  const openPlayerModal = useUIStore((s) => s.openPlayerModal);
  const showToast = useUIStore((s) => s.showToast);

  const sessionRef = useRef<MatchSession | null>(null);
  const [snapshot, setSnapshot] = useState<MatchLiveSnapshot | null>(null);
  const [manualMode, setManualMode] = useState<boolean>(true);
  const [autoPlaying, setAutoPlaying] = useState<boolean>(false);
  const [speedMs, setSpeedMs] = useState<number>(800); // 1x=800ms, 2x=400ms, 4x=160ms
  const [subModal, setSubModal] = useState<SubModalType>(null);
  const [pinchRunBase, setPinchRunBase] = useState<1 | 2 | 3>(1);
  const [committing, setCommitting] = useState<boolean>(false);

  // 初回マウント時に本日の自球団試合セッションを生成
  useEffect(() => {
    if (!game) return;
    if (sessionRef.current) return;
    const prepared = createLiveUserMatchSession(game, true);
    if (!prepared) {
      showToast('本日開催される自球団の試合がありません');
      navigate('/home', { replace: true });
      return;
    }
    sessionRef.current = prepared.session;
    setSnapshot(prepared.session.getLiveSnapshot());
  }, [game, navigate, showToast]);

  // 手動/オート切替をエンジンへ同期
  useEffect(() => {
    if (!sessionRef.current || !game) return;
    sessionRef.current.setManualDefenseTeam(manualMode ? game.userTeamId : null);
  }, [manualMode, game]);

  // オート再生タイマー
  useEffect(() => {
    if (!autoPlaying || !sessionRef.current || snapshot?.finished) return;
    const timer = window.setInterval(() => {
      const s = sessionRef.current;
      if (!s || s.finished) {
        setAutoPlaying(false);
        return;
      }
      s.step();
      const nextSnap = s.getLiveSnapshot();
      setSnapshot(nextSnap);
      if (nextSnap.finished) {
        setAutoPlaying(false);
      }
    }, speedMs);
    return () => window.clearInterval(timer);
  }, [autoPlaying, speedMs, snapshot?.finished]);

  if (!game || !snapshot) return null;

  const homeTeam = game.teams[snapshot.homeTeamId];
  const awayTeam = game.teams[snapshot.awayTeamId];
  const offenseTeam = game.teams[snapshot.offenseTeamId];
  const currentBatter = game.players[snapshot.currentBatterId];
  const currentPitcher = game.players[snapshot.currentPitcherId];
  const isUserOffense = snapshot.offenseTeamId === game.userTeamId;
  const isUserDefense = snapshot.defenseTeamId === game.userTeamId;
  const maxInnings = Math.max(9, snapshot.homeInnings.length, snapshot.awayInnings.length);

  const runCommand = (cmd?: ManagerCommand) => {
    const s = sessionRef.current;
    if (!s || s.finished) return;
    s.step(cmd);
    setSnapshot(s.getLiveSnapshot());
  };

  const skipHalfInning = () => {
    const s = sessionRef.current;
    if (!s || s.finished) return;
    setAutoPlaying(false);
    s.stepHalfInning();
    setSnapshot(s.getLiveSnapshot());
  };

  const skipToEnd = () => {
    const s = sessionRef.current;
    if (!s || s.finished) return;
    setAutoPlaying(false);
    s.setManualDefenseTeam(null);
    s.runToEnd();
    setSnapshot(s.getLiveSnapshot());
  };

  const handleFinishAndCommit = async () => {
    const s = sessionRef.current;
    if (!s || committing) return;
    setCommitting(true);
    const finalBox = s.getFinalBoxScore();
    await commitWatchedMatch(finalBox, s.getSeed());
    showToast(`試合結果を確定しました（${awayTeam.shortName} ${finalBox.awayScore} - ${finalBox.homeScore} ${homeTeam.shortName}）`);
    navigate('/home');
  };

  const canSteal = Boolean(snapshot.bases[0] && !snapshot.bases[1]);
  const canBunt = Boolean(snapshot.outs < 2 && (snapshot.bases[0] || snapshot.bases[1]));
  const canSqueeze = Boolean(snapshot.outs < 2 && snapshot.bases[2]);
  const occupiedBases = ([1, 2, 3] as const).filter((b) => Boolean(snapshot.bases[b - 1]));

  return (
    <div className="space-y-4">
      {/* ヘッダー */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {!snapshot.finished && (
            <button
              type="button"
              onClick={() => navigate('/home')}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white"
              title="中断して戻る（結果は破棄されます）"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div>
            <h1 className="text-base font-black text-white sm:text-lg">
              {snapshot.dateLabel} ライブ観戦・采配
            </h1>
            <p className="text-[11px] text-slate-400">
              {snapshot.stadiumName} ・ 観衆 {snapshot.attendance.toLocaleString()}人
            </p>
          </div>
        </div>

        {/* 手動采配 / オート観戦 切替 */}
        {!snapshot.finished && (
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => {
                setManualMode(true);
                setAutoPlaying(false);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                manualMode ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              手動采配
            </button>
            <button
              type="button"
              onClick={() => setManualMode(false)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                !manualMode ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              オート観戦
            </button>
          </div>
        )}
      </div>

      {/* イニングスコアボード */}
      <section className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/90 p-3 shadow-lg">
        <table className="w-full min-w-[480px] text-center text-xs tabular-nums">
          <thead className="border-b border-slate-800 text-slate-400">
            <tr>
              <th className="py-1.5 pl-2 text-left">チーム</th>
              {Array.from({ length: maxInnings }, (_, i) => (
                <th
                  key={i}
                  className={`w-7 py-1.5 ${
                    !snapshot.finished && snapshot.inning === i + 1 ? 'text-emerald-300 font-black' : ''
                  }`}
                >
                  {i + 1}
                </th>
              ))}
              <th className="w-10 border-l border-slate-800 py-1.5 font-black text-white">R</th>
              <th className="w-9 py-1.5">H</th>
              <th className="w-9 py-1.5">E</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {[
              {
                team: awayTeam,
                innings: snapshot.awayInnings,
                r: snapshot.awayScore,
                h: snapshot.awayHits,
                e: snapshot.awayErrors,
                active: !snapshot.finished && snapshot.half === 'TOP',
              },
              {
                team: homeTeam,
                innings: snapshot.homeInnings,
                r: snapshot.homeScore,
                h: snapshot.homeHits,
                e: snapshot.homeErrors,
                active: !snapshot.finished && snapshot.half === 'BOTTOM',
              },
            ].map((row) => (
              <tr key={row.team.id} className={row.active ? 'bg-emerald-500/10' : ''}>
                <td className="py-2 pl-2 text-left">
                  <TeamChip
                    shortName={row.team.shortName}
                    color={row.team.primaryColor}
                    name={row.team.name}
                  />
                </td>
                {Array.from({ length: maxInnings }, (_, i) => (
                  <td key={i} className="py-2 text-slate-300">
                    {row.innings[i] !== undefined ? row.innings[i] : ''}
                  </td>
                ))}
                <td className="border-l border-slate-800 py-2 text-base font-black text-emerald-300">
                  {row.r}
                </td>
                <td className="py-2 text-slate-200">{row.h}</td>
                <td className="py-2 text-slate-400">{row.e}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* 試合終了確定バナー */}
      {snapshot.finished && (
        <section className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-emerald-400/50 bg-emerald-500/15 p-4 sm:flex-row">
          <div>
            <div className="text-xs font-bold text-emerald-300">GAME SET</div>
            <div className="text-lg font-black text-white tabular-nums">
              {awayTeam.name} {snapshot.awayScore} - {snapshot.homeScore} {homeTeam.name}
            </div>
          </div>
          <button
            type="button"
            disabled={committing}
            onClick={handleFinishAndCommit}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-3 text-sm font-black text-slate-950 shadow-lg hover:bg-emerald-400 disabled:opacity-50 sm:w-auto"
          >
            <CheckCircle2 className="h-5 w-5" />
            {committing ? '結果を保存中...' : '試合結果を確定してホームへ'}
          </button>
        </section>
      )}

      {/* メイン2カラム（Tablet/Desktopは左右、Mobileは縦） */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 左カラム：ミニ球場＋投打マッチアップ */}
        <div className="space-y-4 lg:col-span-5">
          <DiamondView
            inning={snapshot.inning}
            half={snapshot.half}
            outs={snapshot.outs}
            bases={snapshot.bases}
            offenseTeamName={offenseTeam.name}
            offenseColor={offenseTeam.primaryColor}
            finished={snapshot.finished}
          />

          {/* 投打マッチアップカード */}
          {currentPitcher && currentBatter && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {/* 投手 */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                    登板中投手
                  </span>
                  <span className="text-xs font-bold text-slate-300 tabular-nums">
                    {snapshot.currentPitcherPitches}球 ・ 失点{' '}
                    {snapshot.currentPitcherBox?.runsAllowed ?? 0}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openPlayerModal(currentPitcher.id)}
                    className="truncate text-sm font-black text-white hover:text-emerald-300"
                  >
                    {currentPitcher.name}
                    <span className="ml-1.5 text-xs font-normal text-slate-400">
                      ({currentPitcher.throwHand === 'R' ? '右' : '左'})
                    </span>
                  </button>
                  <ConditionBadge condition={currentPitcher.condition} />
                </div>
                {currentPitcher.pitcher && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-slate-200 tabular-nums">
                      {currentPitcher.pitcher.velocity}km/h
                    </span>
                    <span className="text-slate-400">制球</span>
                    <RankBadge value={currentPitcher.pitcher.control} showNumber={false} />
                    <span className="text-slate-400">スタ</span>
                    <RankBadge value={currentPitcher.pitcher.stamina} showNumber={false} />
                  </div>
                )}
                <div className="mt-2">
                  <SpecialAbilityBadges ids={currentPitcher.specialAbilities} compact />
                </div>
              </div>

              {/* 打者 */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                    {snapshot.currentBatterOrder}番打者
                  </span>
                  <span className="text-xs font-bold text-slate-300 tabular-nums">
                    今日 {snapshot.currentBatterBox?.ab ?? 0}打数{' '}
                    {snapshot.currentBatterBox?.hits ?? 0}安打 ・ 今季{' '}
                    {formatAvg(
                      currentBatter.seasonStats.batting.hits,
                      currentBatter.seasonStats.batting.ab,
                    )}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openPlayerModal(currentBatter.id)}
                    className="truncate text-sm font-black text-white hover:text-emerald-300"
                  >
                    {currentBatter.name}
                    <span className="ml-1.5 text-xs font-normal text-slate-400">
                      ({currentBatter.batHand === 'R' ? '右' : currentBatter.batHand === 'L' ? '左' : '両'})
                    </span>
                  </button>
                  <ConditionBadge condition={currentBatter.condition} />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-400">弾{currentBatter.batter.trajectory}</span>
                  <span className="text-slate-400">ミ</span>
                  <RankBadge value={currentBatter.batter.contact} showNumber={false} />
                  <span className="text-slate-400">パ</span>
                  <RankBadge value={currentBatter.batter.power} showNumber={false} />
                  <span className="text-slate-400">走</span>
                  <RankBadge value={currentBatter.batter.speed} showNumber={false} />
                </div>
                <div className="mt-2">
                  <SpecialAbilityBadges ids={currentBatter.specialAbilities} compact />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 右カラム：采配パネル＋進行コントロール＋実況ログ */}
        <div className="space-y-4 lg:col-span-7">
          {/* 進行＆采配パネル */}
          {!snapshot.finished && (
            <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 space-y-3">
              {/* 再生・スキップバー */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAutoPlaying((v) => !v)}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-black transition ${
                      autoPlaying
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    }`}
                  >
                    {autoPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" /> 一時停止
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 fill-current" /> 自動再生
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAutoPlaying(false);
                      runCommand({ type: 'AUTO' });
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-bold text-white hover:border-emerald-400"
                  >
                    <StepForward className="h-3.5 w-3.5" />
                    1打席
                  </button>
                  <button
                    type="button"
                    onClick={skipHalfInning}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-bold text-slate-200 hover:border-sky-400"
                  >
                    <FastForward className="h-3.5 w-3.5" />
                    半回スキップ
                  </button>
                  <button
                    type="button"
                    onClick={skipToEnd}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 text-xs font-bold text-amber-200 hover:bg-amber-500/20"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    結果へ
                  </button>
                </div>

                {/* 再生速度 */}
                <div className="flex items-center gap-1 text-[11px]">
                  {[
                    { label: '1x', ms: 850 },
                    { label: '2x', ms: 420 },
                    { label: '4x', ms: 160 },
                  ].map((sp) => (
                    <button
                      key={sp.label}
                      type="button"
                      onClick={() => setSpeedMs(sp.ms)}
                      className={`rounded-lg px-2 py-1 font-bold ${
                        speedMs === sp.ms
                          ? 'bg-slate-700 text-emerald-300'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 手動采配コマンドボタン群 */}
              {manualMode && (
                <div>
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-black text-emerald-300">
                    <Swords className="h-3.5 w-3.5" />
                    {isUserOffense ? '攻撃采配指示' : isUserDefense ? '守備・継投采配' : '観戦中'}
                  </div>

                  {isUserOffense ? (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <button
                        type="button"
                        onClick={() => runCommand({ type: 'SWING', mode: 'NORMAL' })}
                        className="min-h-[44px] rounded-xl bg-emerald-500/20 px-3 py-2 text-xs font-black text-emerald-200 ring-1 ring-emerald-400/50 hover:bg-emerald-500/30"
                      >
                        おまかせ打撃
                      </button>
                      <button
                        type="button"
                        onClick={() => runCommand({ type: 'SWING', mode: 'POWER' })}
                        className="min-h-[44px] rounded-xl bg-red-500/15 px-3 py-2 text-xs font-bold text-red-200 ring-1 ring-red-400/40 hover:bg-red-500/25"
                      >
                        強振（長打狙い）
                      </button>
                      <button
                        type="button"
                        onClick={() => runCommand({ type: 'SWING', mode: 'CONTACT' })}
                        className="min-h-[44px] rounded-xl bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 ring-1 ring-sky-400/40 hover:bg-sky-500/25"
                      >
                        ミート（軽打）
                      </button>
                      <button
                        type="button"
                        disabled={!canSteal}
                        onClick={() => runCommand({ type: 'STEAL' })}
                        className="min-h-[44px] rounded-xl bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-500/25 disabled:opacity-35"
                      >
                        盗塁指示
                      </button>
                      <button
                        type="button"
                        disabled={!canBunt}
                        onClick={() => runCommand({ type: 'BUNT' })}
                        className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:border-emerald-400 disabled:opacity-35"
                      >
                        送りバント
                      </button>
                      <button
                        type="button"
                        disabled={!canSqueeze}
                        onClick={() => runCommand({ type: 'SQUEEZE' })}
                        className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:border-amber-400 disabled:opacity-35"
                      >
                        スクイズ
                      </button>
                      <button
                        type="button"
                        disabled={snapshot.availableBenchBatterIds.length === 0}
                        onClick={() => setSubModal('PINCH_HIT')}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:border-emerald-400 disabled:opacity-35"
                      >
                        <UserRoundPen className="h-3.5 w-3.5 text-emerald-400" />
                        代打起用
                      </button>
                      <button
                        type="button"
                        disabled={
                          occupiedBases.length === 0 || snapshot.availableBenchBatterIds.length === 0
                        }
                        onClick={() => {
                          setPinchRunBase(occupiedBases[0] ?? 1);
                          setSubModal('PINCH_RUN');
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:border-sky-400 disabled:opacity-35"
                      >
                        <UserRoundPen className="h-3.5 w-3.5 text-sky-400" />
                        代走起用
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <button
                        type="button"
                        onClick={() => runCommand({ type: 'AUTO' })}
                        className="min-h-[44px] rounded-xl bg-emerald-500/20 px-3 py-2 text-xs font-black text-emerald-200 ring-1 ring-emerald-400/50 hover:bg-emerald-500/30"
                      >
                        通常投球
                      </button>
                      <button
                        type="button"
                        disabled={!snapshot.bases[2]}
                        onClick={() => runCommand({ type: 'INFIELD_IN' })}
                        className="min-h-[44px] rounded-xl bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 ring-1 ring-sky-400/40 hover:bg-sky-500/25 disabled:opacity-35"
                      >
                        前進守備
                      </button>
                      <button
                        type="button"
                        onClick={() => runCommand({ type: 'INTENTIONAL_WALK' })}
                        className="min-h-[44px] rounded-xl bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-500/25"
                      >
                        申告敬遠
                      </button>
                      <button
                        type="button"
                        disabled={snapshot.availableBullpenPitcherIds.length === 0}
                        onClick={() => setSubModal('CHANGE_PITCHER')}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-emerald-400/50 bg-slate-800 px-3 py-2 text-xs font-black text-white hover:bg-slate-700 disabled:opacity-35"
                      >
                        <UserRoundPen className="h-3.5 w-3.5 text-emerald-400" />
                        投手交代
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 実況プレイバイプレイログ */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-white">テキスト実況ログ</h2>
              <span className="text-[11px] text-slate-400 tabular-nums">
                全 {snapshot.events.length} プレイ
              </span>
            </div>

            <div className="mt-3 max-h-[380px] space-y-1.5 overflow-y-auto pr-1">
              {snapshot.events.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  「自動再生」または采配ボタンでプレイボール！
                </p>
              ) : (
                [...snapshot.events].reverse().map((ev, idx) => {
                  const isHR = ev.resultType === 'HR';
                  const isScore = ev.runsScored > 0;
                  const isSub = ev.resultType === 'SUBSTITUTION';
                  return (
                    <div
                      key={`${snapshot.events.length - idx}_${ev.batterId}`}
                      className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                        isHR
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-100'
                          : isScore
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
                            : isSub
                              ? 'border-sky-500/30 bg-sky-500/10 text-sky-200'
                              : 'border-slate-800/80 bg-slate-950/60 text-slate-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="mr-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                          {ev.inning}{ev.half === 'TOP' ? '表' : '裏'}
                        </span>
                        <span className={isHR || isScore ? 'font-bold' : ''}>{ev.description}</span>
                      </div>
                      <span className="shrink-0 text-[11px] font-bold tabular-nums text-slate-400">
                        {ev.awayScoreAfter}-{ev.homeScoreAfter}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>

      {/* 選手交代ピッカーモーダル（代打・代走・投手交代） */}
      {subModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setSubModal(null)}
        >
          <div
            className="max-h-[82dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-black text-white">
              {subModal === 'CHANGE_PITCHER'
                ? 'リリーフ投手を選択'
                : subModal === 'PINCH_HIT'
                  ? '代打選手を選択'
                  : '代走選手を選択'}
            </h3>

            {subModal === 'PINCH_RUN' && occupiedBases.length > 1 && (
              <div className="mt-3 flex gap-2">
                {occupiedBases.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setPinchRunBase(b)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                      pinchRunBase === b
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {b}塁走者（{snapshot.bases[b - 1]?.name}）
                  </button>
                ))}
              </div>
            )}

            <div className="mt-3 space-y-2 pb-safe">
              {subModal === 'CHANGE_PITCHER'
                ? snapshot.availableBullpenPitcherIds
                    .map((id) => game.players[id])
                    .filter(Boolean)
                    .sort((a, b) => calcPitcherOverall(b) - calcPitcherOverall(a))
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          runCommand({ type: 'CHANGE_PITCHER', bullpenPlayerId: p.id });
                          setSubModal(null);
                        }}
                        className="flex min-h-[54px] w-full items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-left hover:border-emerald-400"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-white">{p.name}</span>
                            <ConditionBadge condition={p.condition} />
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                            {p.pitcher?.velocity}km/h ・ 疲労 {p.fatigue}% ・ 今季{' '}
                            {formatInnings(p.seasonStats.pitching.outsPitched)}回
                          </div>
                        </div>
                        <RankBadge value={calcPitcherOverall(p)} />
                      </button>
                    ))
                : snapshot.availableBenchBatterIds
                    .map((id) => game.players[id])
                    .filter(Boolean)
                    .sort((a, b) =>
                      subModal === 'PINCH_RUN'
                        ? b.batter.speed - a.batter.speed
                        : calcBatterOverall(b) - calcBatterOverall(a),
                    )
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          if (subModal === 'PINCH_HIT') {
                            runCommand({ type: 'PINCH_HIT', benchPlayerId: p.id });
                          } else {
                            runCommand({
                              type: 'PINCH_RUN',
                              base: pinchRunBase,
                              benchPlayerId: p.id,
                            });
                          }
                          setSubModal(null);
                        }}
                        className="flex min-h-[54px] w-full items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-left hover:border-emerald-400"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                              {POSITION_LABELS[p.primaryPosition]}
                            </span>
                            <span className="text-sm font-bold text-white">{p.name}</span>
                            <ConditionBadge condition={p.condition} />
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                            ミート{p.batter.contact} パワー{p.batter.power} 走力{p.batter.speed}
                          </div>
                        </div>
                        <RankBadge value={calcBatterOverall(p)} />
                      </button>
                    ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
