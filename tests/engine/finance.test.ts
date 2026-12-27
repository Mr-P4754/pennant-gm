import { describe, expect, it } from 'vitest';
import { createNewGameState } from '../../src/engine/generator';
import { isInDeficitPenalty, settleSeasonFinances } from '../../src/engine/finance';

describe('球団経営・赤字ペナルティルール検証', () => {
  it('デフォルト(penalty)では資金マイナスでもゲームオーバーにならずペナルティ継続となる', () => {
    const state = createNewGameState(
      {
        gamesPerSeason: 60,
        bankruptcyMode: 'penalty',
        autoRosterForUser: true,
      },
      'STM',
      'fin_test_1',
      42,
    );
    state.teams.STM.finance.funds = -150000;
    state.teams.STM.finance.consecutiveDeficitYears = 2;

    const { userBankrupt } = settleSeasonFinances(state);
    expect(userBankrupt).toBe(false);
    expect(isInDeficitPenalty(state.teams.STM)).toBe(true);
  });

  it('ハードモード(gameover)では債務超過ライン超過で破綻判定となる', () => {
    const state = createNewGameState(
      {
        gamesPerSeason: 60,
        bankruptcyMode: 'gameover',
        autoRosterForUser: true,
      },
      'STM',
      'fin_test_2',
      42,
    );
    state.teams.STM.finance.funds = -250000;
    state.teams.STM.finance.consecutiveDeficitYears = 2;

    const { userBankrupt } = settleSeasonFinances(state);
    expect(userBankrupt).toBe(true);
  });
});
