import { describe, expect, it } from 'vitest';
import { createNewGameState } from '../../src/engine/generator';
import { advanceDays, startNextSeason } from '../../src/engine/seasonRunner';
import { getBatterLeaders, getPitcherLeaders } from '../../src/engine/standings';

describe('試合シミュレーション統計バランス＆通年フロー検証', () => {
  it('143試合フルシーズン＋ポストシーズンが高速かつNPBに近い統計バランスで完走する', () => {
    const startMs = performance.now();
    const initial = createNewGameState(
      {
        gamesPerSeason: 143,
        bankruptcyMode: 'penalty',
        autoRosterForUser: true,
      },
      'TKY',
      'test_slot',
      20260401,
    );

    const { state, newBoxScores } = advanceDays(initial, 'END_OF_SEASON');
    const elapsedMs = performance.now() - startMs;

    expect(state.phase).toBe('OFF_SEASON');
    expect(state.history.length).toBe(1);
    expect(newBoxScores.length).toBeGreaterThanOrEqual(858);

    // リーグ全体打率・防御率を集計
    let totalAB = 0;
    let totalHits = 0;
    let totalOuts = 0;
    let totalER = 0;
    let totalHR = 0;

    for (const p of Object.values(state.players)) {
      totalAB += p.seasonStats.batting.ab;
      totalHits += p.seasonStats.batting.hits;
      totalHR += p.seasonStats.batting.hr;
      totalOuts += p.seasonStats.pitching.outsPitched;
      totalER += p.seasonStats.pitching.earnedRuns;
    }

    const leagueAvg = totalHits / totalAB;
    const leagueEra = (totalER * 27) / totalOuts;
    const hrLeader = getBatterLeaders(state, 'HR', 'ALL', 1)[0];
    const avgLeader = getBatterLeaders(state, 'AVG', 'ALL', 1)[0];
    const winsLeader = getPitcherLeaders(state, 'WINS', 'ALL', 1)[0];

    console.log(
      `[143試合検証] 時間: ${Math.round(elapsedMs)}ms | リーグ打率: ${leagueAvg.toFixed(3)} | 防御率: ${leagueEra.toFixed(2)} | 総HR: ${totalHR} | HR王: ${hrLeader.seasonStats.batting.hr}本 | 首位打者: ${(avgLeader.seasonStats.batting.hits / avgLeader.seasonStats.batting.ab).toFixed(3)} | 最多勝: ${winsLeader.seasonStats.pitching.wins}勝`,
    );

    expect(leagueAvg).toBeGreaterThanOrEqual(0.235);
    expect(leagueAvg).toBeLessThanOrEqual(0.275);
    expect(leagueEra).toBeGreaterThanOrEqual(2.8);
    expect(leagueEra).toBeLessThanOrEqual(4.3);
    expect(hrLeader.seasonStats.batting.hr).toBeGreaterThanOrEqual(20);
    expect(hrLeader.seasonStats.batting.hr).toBeLessThanOrEqual(58);
    expect(elapsedMs).toBeLessThan(8000);
  });

  it('60試合短縮モードで1シーズン完走し、翌シーズンへ正常に年次更新できる', () => {
    const initial = createNewGameState(
      {
        gamesPerSeason: 60,
        bankruptcyMode: 'penalty',
        autoRosterForUser: true,
      },
      'HRS',
      'test_short',
      998877,
    );

    const { state: endYear1 } = advanceDays(initial, 'END_OF_SEASON');
    expect(endYear1.phase).toBe('OFF_SEASON');
    expect(endYear1.history.length).toBe(1);

    const year2 = startNextSeason(endYear1);
    expect(year2.year).toBe(2027);
    expect(year2.phase).toBe('REGULAR_SEASON');
    expect(year2.schedule.length).toBe(360); // 12球団×60試合/2
  });
});
