import { describe, expect, it } from 'vitest';
import { getTeamPlayers } from '../../src/engine/aiManager';
import { createNewGameState } from '../../src/engine/generator';
import {
  evaluateHallOfFame,
  getCareerBatterRankings,
  getCareerPitcherRankings,
  getHallOfFameProgress,
  retirePlayerAndOptionalCoach,
} from '../../src/engine/records';
import { advanceDays } from '../../src/engine/seasonRunner';

describe('Phase 4: 年間タイトル表彰・通算記録・殿堂入り・コーチ転身検証', () => {
  it('シーズン終了時に両リーグ個人タイトル・沢村賞・ベストナイン・球団史推移データが自動記録される', () => {
    const initial = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: true },
      'HRS',
      'p4_awards_1',
      20261228,
    );

    const { state: endState } = advanceDays(initial, 'END_OF_SEASON');
    expect(endState.phase).toBe('OFF_SEASON');
    expect(endState.history.length).toBe(1);

    const hist = endState.history[0];
    expect(hist.awards).toBeDefined();
    expect(hist.awards!.cu.mvp).not.toBeNull();
    expect(hist.awards!.pf.mvp).not.toBeNull();
    expect(hist.awards!.cu.homeRuns).not.toBeNull();
    expect(hist.awards!.cu.wins).not.toBeNull();
    expect(hist.awards!.cu.bestNine.length).toBe(9);
    expect(hist.awards!.pf.bestNine.length).toBe(9);
    expect(hist.userTeamFanCount).toBeGreaterThan(0);

    // 受賞選手の awardsHistory にタイトル歴が記録されていること
    const mvpId = hist.awards!.cu.mvp!.playerId;
    expect(endState.players[mvpId].awardsHistory?.some((a) => a.title === 'MVP')).toBe(true);

    // 通算記録ランキング（打撃・投手）が取得できること
    const hitRanks = getCareerBatterRankings(endState, 'HITS', { limit: 10 });
    const winRanks = getCareerPitcherRankings(endState, 'WINS', { limit: 10 });
    expect(hitRanks.length).toBeGreaterThan(5);
    expect(winRanks.length).toBeGreaterThan(5);
    expect(hitRanks[0].player.careerStats.batting.hits).toBeGreaterThanOrEqual(
      hitRanks[1].player.careerStats.batting.hits,
    );
  });

  it('殿堂入り基準を満たしたベテランの引退＆コーチ転身で、殿堂入り登録と青特継承コーチ生成が動作する', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'TKY',
      'p4_hof_1',
      20261229,
    );
    const veteran = getTeamPlayers('TKY', state.players).find((p) => p.primaryPosition !== 'P')!;
    veteran.age = 36;
    veteran.proYears = 15;
    veteran.careerStats.batting.games = 1200;
    veteran.careerStats.batting.hits = 1050; // 60試合制基準(900安打)達成
    veteran.careerStats.batting.hr = 150; // 60試合制基準(125本)達成
    veteran.careerStats.batting.rbi = 550;
    veteran.specialAbilities = ['POWER_HITTER', 'CLUTCH_UP'];
    veteran.awardsHistory = [
      { year: 2022, title: '本塁打王' },
      { year: 2024, title: 'MVP' },
    ];

    expect(getHallOfFameProgress(veteran, 60).pct).toBe(100);
    expect(evaluateHallOfFame(veteran, 2026, 60)).not.toBeNull();

    const res = retirePlayerAndOptionalCoach(state, veteran.id, 'BATTING');
    expect(res.ok).toBe(true);
    expect(res.inducted).toBe(true);
    expect(state.players[veteran.id].isRetired).toBe(true);
    expect(state.hallOfFame?.some((h) => h.playerId === veteran.id)).toBe(true);

    // 打撃コーチへ転身し、現役時の青特を引き継いでいること
    const battingCoach = state.teams.TKY.coaches?.find((c) => c.role === 'BATTING');
    expect(battingCoach?.name).toBe(veteran.name);
    expect(['S', 'A']).toContain(battingCoach?.trainingRank);
    expect(battingCoach?.teachAbilityIds).toContain('POWER_HITTER');
  });
});
