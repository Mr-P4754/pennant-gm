import { describe, expect, it } from 'vitest';
import {
  assignPitcherRoleInTeam,
  swapIchiNiGunInTeam,
  swapPitcherUsageInTeam,
  toggleRosterStatusInTeam,
} from '../../src/engine/aiManager';
import { createNewGameState } from '../../src/engine/generator';
import {
  applyOffseasonGrowthAndAging,
  checkWinterLeagueEligibility,
  convertMainPosition,
  dispatchPlayerToWinterLeague,
  ensureTeamCoaches,
  getPlayerGrowthPhase,
  trainCoachAbroadInTeam,
  trainPositionFit,
  trainSpecificPitch,
  upgradeTeamFacility,
} from '../../src/engine/growth';
import { PRNG } from '../../src/engine/prng';
import {
  getConsolidatedPositionFits,
  getEffectivePositionFit,
  getPitcherRoleColorGroups,
  getPlayerColorGroups,
} from '../../src/engine/rank';
import {
  commitLiveUserMatch,
  createLiveUserMatchSession,
} from '../../src/engine/seasonRunner';

describe('Phase 2: ライブ観戦・簡易采配・特殊能力・育成検証', () => {
  it('初期生成選手に特殊能力が付与されている', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'TKY',
      'p2_test_1',
      20260202,
    );
    const withAbilities = Object.values(state.players).filter(
      (p) => p.specialAbilities.length > 0,
    );
    expect(withAbilities.length).toBeGreaterThan(100);
  });

  it('ライブ試合セッションで代打・投手交代・半回スキップ・確定反映(同日6試合消化)が正常動作する', () => {
    const initial = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'TKY',
      'p2_test_2',
      20260303,
    );

    const prepared = createLiveUserMatchSession(initial, true);
    expect(prepared).not.toBeNull();
    const { session } = prepared!;

    const snap0 = session.getLiveSnapshot();
    expect(snap0.inning).toBe(1);
    expect(snap0.finished).toBe(false);

    // 代打コマンドテスト
    if (snap0.availableBenchBatterIds.length > 0) {
      const benchId = snap0.availableBenchBatterIds[0];
      const subEv = session.step({ type: 'PINCH_HIT', benchPlayerId: benchId });
      expect(subEv?.resultType).toBe('SUBSTITUTION');
      expect(session.getLiveSnapshot().currentBatterId).toBe(benchId);
    }

    // 強振スイングコマンドテスト
    session.step({ type: 'SWING', mode: 'POWER' });

    // 投手交代コマンドテスト
    const snap1 = session.getLiveSnapshot();
    if (snap1.availableBullpenPitcherIds.length > 0) {
      const rpId = snap1.availableBullpenPitcherIds[0];
      const changeEv = session.step({ type: 'CHANGE_PITCHER', bullpenPlayerId: rpId });
      expect(changeEv?.resultType).toBe('SUBSTITUTION');
      expect(session.getLiveSnapshot().currentPitcherId).toBe(rpId);
    }

    // 半回スキップ→試合終了まで完走
    session.stepHalfInning();
    const finalBox = session.runToEnd();
    expect(session.finished).toBe(true);

    // 試合結果を確定反映し、同日6試合すべてが消化されて日付が1日進むこと
    const { state: nextState, newBoxScores } = commitLiveUserMatch(
      initial,
      finalBox,
      session.getSeed(),
    );
    expect(nextState.currentDateIndex).toBe(1);
    expect(newBoxScores.length).toBe(6);
    const day0Played = nextState.schedule.filter((g) => g.dateIndex === 0 && g.played);
    expect(day0Played.length).toBe(6);
  });

  it('練習方針(POWER)を設定した若手野手がオフシーズンにパワー成長する', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'p2_test_3',
      20260404,
    );
    const youngBatter = Object.values(state.players).find(
      (p) => p.teamId === 'HRS' && p.primaryPosition !== 'P' && p.age <= 21,
    )!;
    youngBatter.trainingFocus = 'POWER';
    const powerBefore = youngBatter.batter.power;

    applyOffseasonGrowthAndAging(youngBatter, 3, new PRNG(777));
    expect(youngBatter.batter.power).toBeGreaterThan(powerBefore);
  });

  it('外野適性は左・中・右で統一評価され、サブポジション区分は最大3色にまとまる', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'TKY',
      'p2_test_4',
      20260505,
    );
    const sample = Object.values(state.players).find((p) => p.primaryPosition === 'LF')!;
    // 左翼のみに設定された既存セーブ相当でも LF/CF/RF すべて共通の「外」適性として機能する
    sample.positionFit = { LF: 100, '1B': 75, C: 65, P: 50 };

    expect(getEffectivePositionFit(sample, 'LF')).toBe(100);
    expect(getEffectivePositionFit(sample, 'CF')).toBe(100);
    expect(getEffectivePositionFit(sample, 'RF')).toBe(100);

    // 統合適性リストでは外野は「外」1件にまとまる
    const consolidated = getConsolidatedPositionFits(sample);
    const ofEntries = consolidated.filter((e) => e.label === '外');
    expect(ofEntries.length).toBe(1);
    expect(ofEntries[0].fit).toBe(100);

    // 4区分持っていても最大3色（メインOF先頭）に制限される
    const groups = getPlayerColorGroups(sample);
    expect(groups.length).toBe(3);
    expect(groups[0]).toBe('OF');
  });

  it('守備適性アップ・コンバートおよび投手の指定変化球習得・強化が正常動作する', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'p2_test_5',
      20260606,
    );

    // 野手：未習得の捕手適性を練習して取得→65以上でコンバート成功
    const batter = Object.values(state.players).find(
      (p) => p.teamId === 'HRS' && p.primaryPosition === '1B',
    )!;
    batter.positionFit = { '1B': 100 };

    // 適性不足ではコンバート不可
    expect(convertMainPosition(batter, 'C').ok).toBe(false);

    const r1 = trainPositionFit(batter, 'C', 2);
    expect(r1.acquiredNew).toBe(true);
    expect(r1.newFit).toBeGreaterThanOrEqual(45);

    // さらに練習して65以上へ
    trainPositionFit(batter, 'C', 5);
    expect(batter.positionFit.C).toBeGreaterThanOrEqual(65);
    expect(convertMainPosition(batter, 'C').ok).toBe(true);
    expect(batter.primaryPosition).toBe('C');

    // 投手：未習得変化球の習得と強化
    const pitcher = Object.values(state.players).find(
      (p) => p.teamId === 'HRS' && p.primaryPosition === 'P' && p.pitcher,
    )!;
    pitcher.pitcher!.pitches = [{ type: 'SLIDER', level: 3 }];

    const learnRes = trainSpecificPitch(pitcher, 'FORK');
    expect(learnRes.learnedNew).toBe(true);
    expect(pitcher.pitcher!.pitches.find((pt) => pt.type === 'FORK')?.level).toBe(1);

    const upRes = trainSpecificPitch(pitcher, 'FORK');
    expect(upRes.leveledUp).toBe(true);
    expect(pitcher.pitcher!.pitches.find((pt) => pt.type === 'FORK')?.level).toBe(2);

    // 成長表用：初期能力スナップショットは成長後も開始時の値を保持する
    expect(pitcher.initialAbilities).toBeDefined();
    expect(pitcher.initialAbilities!.pitcher).toBeDefined();
    expect(pitcher.initialAbilities!.recordedYear).toBe(2026);
  });

  it('1・2軍の直接入替（満員時スワップ・ローテ枠引継ぎ・スタメン補完）と昇降格制限が正常動作する', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'p2_test_6',
      20260707,
    );
    const team = state.teams.HRS;
    const ichiCountBefore = Object.values(state.players).filter(
      (p) => p.teamId === 'HRS' && p.rosterStatus === 'ICHI_GUN',
    ).length;
    expect(ichiCountBefore).toBe(31);

    // 満員（31名）状態では2軍選手の単独昇格はエラーになる
    const niPitcher = Object.values(state.players).find(
      (p) => p.teamId === 'HRS' && p.primaryPosition === 'P' && p.rosterStatus === 'NI_GUN',
    )!;
    expect(toggleRosterStatusInTeam(team, state.players, niPitcher.id).ok).toBe(false);

    // 満員状態でも先発ローテ投手と2軍投手を直接スワップでき、ローテ枠を引き継ぐ
    const starterId = team.rotation[0];
    const swapPitcherRes = swapIchiNiGunInTeam(team, state.players, starterId, niPitcher.id);
    expect(swapPitcherRes.ok).toBe(true);
    expect(state.players[starterId].rosterStatus).toBe('NI_GUN');
    expect(state.players[niPitcher.id].rosterStatus).toBe('ICHI_GUN');
    expect(team.rotation[0]).toBe(niPitcher.id);

    // ケガ中の2軍選手は入替できない
    const injuredNiBatter = Object.values(state.players).find(
      (p) => p.teamId === 'HRS' && p.primaryPosition !== 'P' && p.rosterStatus === 'NI_GUN',
    )!;
    const starterBatterId = team.lineupNoDH.find((s) => s.position !== 'P')!.playerId;
    injuredNiBatter.injuryDays = 5;
    expect(swapIchiNiGunInTeam(team, state.players, starterBatterId, injuredNiBatter.id).ok).toBe(
      false,
    );

    // 健康な2軍野手とスタメン野手を直接スワップするとスタメン枠も自動差し替えされる
    injuredNiBatter.injuryDays = 0;
    const swapBatterRes = swapIchiNiGunInTeam(
      team,
      state.players,
      starterBatterId,
      injuredNiBatter.id,
    );
    expect(swapBatterRes.ok).toBe(true);
    expect(state.players[starterBatterId].rosterStatus).toBe('NI_GUN');
    expect(state.players[injuredNiBatter.id].rosterStatus).toBe('ICHI_GUN');
    expect(team.lineupNoDH.some((s) => s.playerId === injuredNiBatter.id)).toBe(true);

    // 1名降格して30名にすれば空き枠ができて単独昇格できる
    const demoteRes = toggleRosterStatusInTeam(team, state.players, niPitcher.id);
    expect(demoteRes.ok).toBe(true);
    expect(demoteRes.newStatus).toBe('NI_GUN');
    expect(team.rotation.includes(niPitcher.id)).toBe(false);

    const promoteRes = toggleRosterStatusInTeam(team, state.players, starterId);
    expect(promoteRes.ok).toBe(true);
    expect(promoteRes.newStatus).toBe('ICHI_GUN');
    expect(team.relieverRoles.middleIds.includes(starterId)).toBe(true);
  });

  it('投手起用で先発↔リリーフ・リリーフ同士の入替および役割移動（抑え押し出し含む）が正常動作する', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'p2_test_7',
      20260808,
    );
    const team = state.teams.HRS;
    const starter0 = team.rotation[0];
    const setup0 = team.relieverRoles.setupIds[0];
    const middle0 = team.relieverRoles.middleIds[0];
    const closer0 = team.relieverRoles.closerId!;

    // 先発 ↔ 勝ち継投の入替
    expect(swapPitcherUsageInTeam(team, state.players, starter0, setup0).ok).toBe(true);
    expect(team.rotation[0]).toBe(setup0);
    expect(team.relieverRoles.setupIds[0]).toBe(starter0);

    // 勝ち継投 ↔ 抑えの入替
    expect(swapPitcherUsageInTeam(team, state.players, starter0, closer0).ok).toBe(true);
    expect(team.relieverRoles.closerId).toBe(starter0);
    expect(team.relieverRoles.setupIds[0]).toBe(closer0);

    // 中継ぎ投手を「抑え」へ役割変更すると、元抑えが勝ち継投へ自動退避される
    expect(assignPitcherRoleInTeam(team, state.players, middle0, 'CLOSER').ok).toBe(true);
    expect(team.relieverRoles.closerId).toBe(middle0);
    expect(team.relieverRoles.setupIds.includes(starter0)).toBe(true);
    expect(team.relieverRoles.middleIds.includes(middle0)).toBe(false);

    // 勝ち継投の投手を「先発」へ移動（6→7名）
    expect(assignPitcherRoleInTeam(team, state.players, closer0, 'ROTATION').ok).toBe(true);
    expect(team.rotation.includes(closer0)).toBe(true);
    expect(team.rotation.length).toBe(7);

    // 先発7名の状態でさらに先発追加しようとすると上限ガード
    expect(assignPitcherRoleInTeam(team, state.players, starter0, 'ROTATION').ok).toBe(false);
  });

  it('投手登板適性色分け・5段階成長フェーズ判定・コーチ留学・設備投資・ウィンターリーグが正常動作する', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'p2_test_8',
      20260909,
    );
    const team = state.teams.HRS;
    team.finance.funds = 500000;

    // 1. 投手登板適性カラー区分（メイン先頭・60以上を最大3色）
    const pSample = Object.values(state.players).find(
      (p) => p.teamId === 'HRS' && p.primaryPosition === 'P' && p.pitcher,
    )!;
    pSample.pitcher!.starterFit = 90;
    pSample.pitcher!.relieverFit = 72;
    pSample.pitcher!.closerFit = 30;
    expect(getPitcherRoleColorGroups(pSample)).toEqual(['STARTER', 'RELIEVER']);

    pSample.pitcher!.closerFit = 80;
    expect(getPitcherRoleColorGroups(pSample)).toEqual(['STARTER', 'CLOSER', 'RELIEVER']);

    // 2. パワプロ準拠5段階成長フェーズ判定
    expect(getPlayerGrowthPhase({ age: 19, growthType: 'LATE' }).phase).toBe('PRE_GROWTH');
    expect(getPlayerGrowthPhase({ age: 25, growthType: 'LATE' }).phase).toBe('GROWTH');
    expect(getPlayerGrowthPhase({ age: 25, growthType: 'LATE' }).efficiencyLevel).toBe(5);
    expect(getPlayerGrowthPhase({ age: 30, growthType: 'NORMAL' }).phase).toBe('PEAK');
    expect(getPlayerGrowthPhase({ age: 33, growthType: 'NORMAL' }).phase).toBe('DECLINE_EARLY');
    expect(getPlayerGrowthPhase({ age: 37, growthType: 'NORMAL' }).phase).toBe('DECLINE_LATE');

    // 3. 設備投資（Lv1 -> Lv2）
    const facRes = upgradeTeamFacility(team, 'training');
    expect(facRes.ok).toBe(true);
    expect(team.facilities.training).toBe(2);

    // 4. 監督・コーチ海外留学（育成/分析ランクUP・特能追加・再留学不可）
    const coaches = ensureTeamCoaches(team);
    expect(coaches.length).toBe(5);
    const c0 = coaches[0];
    const abRes = trainCoachAbroadInTeam(team, c0.id, new PRNG(42));
    expect(abRes.ok).toBe(true);
    expect(c0.abroadTrained).toBe(true);
    expect(trainCoachAbroadInTeam(team, c0.id, new PRNG(43)).ok).toBe(false);

    // 5. ウィンターリーグ派遣（適格若手・生涯1回・成長反映）
    const youngCandidate = Object.values(state.players).find(
      (p) => p.teamId === 'HRS' && checkWinterLeagueEligibility(p).eligible,
    )!;
    expect(youngCandidate).toBeDefined();
    youngCandidate.fatigue = 0;
    const wlRes = dispatchPlayerToWinterLeague(team, youngCandidate, 'ASIA', 2026, new PRNG(100));
    expect(wlRes.ok).toBe(true);
    expect(youngCandidate.winterLeagueDone).toBe(true);
    expect(team.winterLeagueUsedCount).toBe(1);
    // 2回目は不可
    expect(checkWinterLeagueEligibility(youngCandidate).eligible).toBe(false);
  });
});
