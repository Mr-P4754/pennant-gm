import { describe, expect, it } from 'vitest';
import { createNewGameState } from '../../src/engine/generator';
import { applyOffseasonGrowthAndAging } from '../../src/engine/growth';
import { PRNG } from '../../src/engine/prng';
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
});
