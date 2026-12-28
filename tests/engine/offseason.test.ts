import { describe, expect, it } from 'vitest';
import { getTeamPlayers } from '../../src/engine/aiManager';
import { createNewGameState } from '../../src/engine/generator';
import {
  awardSeasonPerformanceAbilities,
  ensureTeamCoaches,
  getCoachLearnableAbilitiesForPlayer,
  grantSpecialAbility,
} from '../../src/engine/growth';
import {
  advanceOffseasonStage,
  assessTradeProposal,
  ensureOffseasonState,
  evaluateTradeValue,
  executeTradeProposal,
  finishDraftConference,
  negotiateFaSigning,
  negotiatePlayerContract,
  refreshForeignCandidates,
  releaseUserPlayer,
  renewAllRemainingContracts,
  signForeignCandidate,
  signFreeAgentPlayer,
  submitUserDraftPick,
} from '../../src/engine/offseason';
import { PRNG } from '../../src/engine/prng';
import { startNextSeason } from '../../src/engine/seasonRunner';

describe('Phase 3: オフシーズン補強（ドラフト・契約更改・FA・トレード・助っ人外国人）', () => {
  it('ドラフト会議（1位入札/抽選〜選択終了）で新人が入団し契約金が精算される', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'p3_draft_1',
      20261101,
    );
    state.phase = 'OFF_SEASON';
    state.teams.HRS.finance.funds = 400000;
    const off = ensureOffseasonState(state, true);

    expect(off.draftProspects.length).toBe(64);
    expect(off.draftRound).toBe(1);

    const beforeCount = getTeamPlayers('HRS', state.players).length;
    // 1位指名（万一抽選に外れたら外れ1位を指名して2巡目へ進む）
    let picked = false;
    for (let attempt = 0; attempt < 5 && state.offseason!.draftRound === 1; attempt++) {
      const nextCand = state.offseason!.draftProspects.find((p) => !p.draftedByTeamId)!;
      const res = submitUserDraftPick(state, nextCand.id);
      expect(res.ok).toBe(true);
      if (res.wonLottery) picked = true;
    }
    expect(picked).toBe(true);
    expect(state.offseason!.draftRound).toBe(2);
    expect(getTeamPlayers('HRS', state.players).length).toBe(beforeCount + 1);

    // 2位指名して選択終了
    const secondCand = state.offseason!.draftProspects.find((p) => !p.draftedByTeamId)!;
    const res2 = submitUserDraftPick(state, secondCand.id);
    expect(res2.ok).toBe(true);
    expect(getTeamPlayers('HRS', state.players).length).toBe(beforeCount + 2);

    finishDraftConference(state);
    expect(state.offseason!.draftCompleted).toBe(true);
  });

  it('契約更改・戦力外通告・自由契約獲得・FA交渉が一連のフローで正常動作する', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'TKY',
      'p3_contract_fa',
      20261102,
    );
    state.phase = 'OFF_SEASON';
    state.teams.TKY.finance.funds = 600000;
    const off = ensureOffseasonState(state, true);

    const roster = getTeamPlayers('TKY', state.players);
    const p0 = roster[0];
    const p1 = roster[roster.length - 1];

    // 1. 要求通りなら即合意して年俸反映
    const req0 = off.contracts[p0.id].demandedSalary;
    const negRes = negotiatePlayerContract(state, p0.id, req0);
    expect(negRes.ok).toBe(true);
    expect(negRes.agreed).toBe(true);
    expect(state.players[p0.id].salary).toBe(req0);

    // 2. 戦力外通告 → 自由契約市場へ移動し、再獲得も可能
    const relRes = releaseUserPlayer(state, p1.id);
    expect(relRes.ok).toBe(true);
    expect(state.players[p1.id].teamId).toBeNull();
    expect(off.freeAgentPoolIds.includes(p1.id)).toBe(true);

    const freeRes = signFreeAgentPlayer(state, p1.id);
    expect(freeRes.ok).toBe(true);
    expect(state.players[p1.id].teamId).toBe('TKY');

    // 3. 残りを一括更改
    const bulkCount = renewAllRemainingContracts(state);
    expect(bulkCount).toBeGreaterThan(30);
    expect(off.contractsCompleted).toBe(true);

    // 4. FA交渉（大幅上乗せで獲得または流出のどちらかで決着）
    expect(off.faMarket.length).toBeGreaterThan(0);
    const fa0 = off.faMarket[0];
    const faRes = negotiateFaSigning(state, fa0.playerId, Math.round(fa0.demandedSalary * 1.3));
    expect(faRes.ok).toBe(true);
    expect(fa0.signedByTeamId).not.toBeNull();

    // 5. 翌シーズン開幕へ移行してもユーザーの更改年俸が維持され、翌年のシーズン中補強市場が初期化される
    const nextState = startNextSeason(state);
    expect(nextState.year).toBe(2027);
    expect(nextState.phase).toBe('REGULAR_SEASON');
    expect(nextState.offseason?.year).toBe(2027);
    expect(nextState.offseason?.foreignCandidates.length).toBe(10);
    expect(nextState.players[p0.id].salary).toBe(req0);
  });

  it('トレード査定・成立および助っ人外国人獲得・候補更新が正常動作する', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'OSK',
      'p3_trade_foreign',
      20261103,
    );
    state.teams.OSK.finance.funds = 500000;
    const off = ensureOffseasonState(state);

    // 助っ人獲得＆リスト更新
    expect(off.foreignCandidates.length).toBe(10);
    const firstForeign = off.foreignCandidates[0];
    const beforeCount = getTeamPlayers('OSK', state.players).length;
    const signRes = signForeignCandidate(state, firstForeign.id);
    expect(signRes.ok).toBe(true);
    expect(firstForeign.signed).toBe(true);
    expect(getTeamPlayers('OSK', state.players).length).toBe(beforeCount + 1);

    const refreshRes = refreshForeignCandidates(state);
    expect(refreshRes.ok).toBe(true);
    expect(state.offseason!.foreignCandidates.every((c) => !c.signed)).toBe(true);

    // トレード査定：格上選手2名を差し出せば成立濃厚になる
    const mySorted = getTeamPlayers('OSK', state.players).sort(
      (a, b) => evaluateTradeValue(b) - evaluateTradeValue(a),
    );
    const oppTeamId = 'TKY';
    const oppSorted = getTeamPlayers(oppTeamId, state.players).sort(
      (a, b) => evaluateTradeValue(a) - evaluateTradeValue(b),
    );
    const offer2 = [mySorted[0], mySorted[1]];
    const targetLow = oppSorted[0];
    const assess = assessTradeProposal(offer2, targetLow);
    expect(assess.verdict).toBe('LIKELY');

    const tradeRes = executeTradeProposal(
      state,
      [mySorted[0].id, mySorted[1].id],
      oppTeamId,
      targetLow.id,
    );
    expect(tradeRes.ok).toBe(true);
    if (tradeRes.accepted) {
      expect(state.players[targetLow.id].teamId).toBe('OSK');
      expect(state.players[mySorted[0].id].teamId).toBe(oppTeamId);
    }
  });

  it('ストーブリーグの不可逆スケジュール進行・コーチ特能練習・シーズン成績による青特自動取得が正常動作する', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'p3_stove_ability',
      20261201,
    );
    state.phase = 'OFF_SEASON';
    const off = ensureOffseasonState(state, true);
    expect(off.stage).toBe('DRAFT');

    // 不可逆進行：DRAFT -> CONTRACTS -> FA -> FREE_AGENTS -> FOREIGN_PLAYERS -> WINTER_LEAGUE -> SPRING_CAMP
    expect(advanceOffseasonStage(state).nextStage).toBe('CONTRACTS');
    expect(state.offseason!.draftCompleted).toBe(true);
    expect(advanceOffseasonStage(state).nextStage).toBe('FA');
    expect(state.offseason!.contractsCompleted).toBe(true);
    expect(advanceOffseasonStage(state).nextStage).toBe('FREE_AGENTS');
    expect(state.offseason!.faMarket.every((f) => f.signedByTeamId !== null)).toBe(true);
    expect(advanceOffseasonStage(state).nextStage).toBe('FOREIGN_PLAYERS');
    expect(advanceOffseasonStage(state).nextStage).toBe('WINTER_LEAGUE');
    expect(advanceOffseasonStage(state).nextStage).toBe('SPRING_CAMP');
    // 最終ステージ以降は進めない
    expect(advanceOffseasonStage(state).ok).toBe(false);

    // コーチ特能練習：コーチが持つ青特が未習得リストとして抽出され、対立赤特を消しつつ付与できる
    const team = state.teams.HRS;
    ensureTeamCoaches(team);
    const batter = getTeamPlayers('HRS', state.players).find((p) => p.primaryPosition !== 'P')!;
    batter.specialAbilities = ['CLUTCH_DOWN'];
    const learnable = getCoachLearnableAbilitiesForPlayer(team, batter);
    expect(learnable.length).toBeGreaterThan(0);

    expect(grantSpecialAbility(batter, 'CLUTCH_UP')).toBe(true);
    expect(batter.specialAbilities.includes('CLUTCH_UP')).toBe(true);
    expect(batter.specialAbilities.includes('CLUTCH_DOWN')).toBe(false);

    // シーズン成績による青特自動取得（60試合制での強打者成績 → パワーヒッター取得）
    batter.batter.power = 82;
    batter.specialAbilities = [];
    batter.seasonStats.batting.hr = 22;
    batter.seasonStats.batting.rbi = 55;
    batter.seasonStats.batting.pa = 220;
    batter.seasonStats.batting.ab = 200;
    batter.seasonStats.batting.hits = 68;
    const newsTitles: string[] = [];
    awardSeasonPerformanceAbilities(state, new PRNG(555), (n) => newsTitles.push(n.title));
    expect(batter.specialAbilities.includes('POWER_HITTER')).toBe(true);
    expect(batter.specialAbilities.includes('AVERAGE_HITTER')).toBe(true);
    expect(newsTitles.length).toBeGreaterThanOrEqual(2);
  });
});
