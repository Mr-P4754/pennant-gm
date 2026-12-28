import { describe, expect, it } from 'vitest';
import {
  autoManageTeamRoster,
  getIchiGunForeignStatus,
  getTeamPlayers,
  swapIchiNiGunInTeam,
  toggleRosterStatusInTeam,
} from '../../src/engine/aiManager';
import { createNewGameState } from '../../src/engine/generator';
import {
  applyOffseasonGrowthAndAging,
  ensureTeamCoaches,
  generateCoachCandidates,
  getAbilityDiminishingFactor,
  getCoachBonusForPlayer,
  getPitchLevelDiminishingFactor,
  processDailyConditionAndTraining,
} from '../../src/engine/growth';
import {
  commitContractDecisions,
  ensureOffseasonState,
  executeTradeProposal,
  generateDraftProspects,
  getAcquisitionDeadlineStatus,
  signForeignCandidate,
} from '../../src/engine/offseason';
import {
  evaluatePlayerPotentialsAfterGame,
  expirePotentialsOnSeasonEnd,
  generateInitialPotentials,
  getAbilityTypeTrainingMultiplier,
  rollPotentialCountForRank,
} from '../../src/engine/potential';
import { PRNG } from '../../src/engine/prng';
import type { GameBoxScore } from '../../src/types/match';

describe('2026ペナント新仕様検証（成長幅・潜在能力・能力タイプ・ドラフト・7/31期限・1軍外国人枠）', () => {
  it('① 成長速度：育成力Sコーチ＋成長期＋得意タイプで1年間 基礎約+10 / 変化球約+3、65以上・Lv5以上は明確に鈍化する', () => {
    expect(getAbilityDiminishingFactor(55)).toBe(1.0);
    expect(getAbilityDiminishingFactor(65)).toBeLessThan(0.7);
    expect(getPitchLevelDiminishingFactor(4)).toBe(1.0);
    expect(getPitchLevelDiminishingFactor(5)).toBeLessThan(0.5);

    const baseState = createNewGameState(
      { gamesPerSeason: 143, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'sim_growth_base',
      9000,
    );
    const baseTeam = baseState.teams.HRS;
    baseTeam.facilities.training = 2;
    baseTeam.coaches?.forEach((c) => {
      c.trainingRank = 'S';
    });
    const sampleBatter = getTeamPlayers('HRS', baseState.players).find((p) => p.primaryPosition !== 'P')!;
    const samplePitcher = getTeamPlayers('HRS', baseState.players).find((p) => p.primaryPosition === 'P')!;

    const runAnnualBatterSim = (startPower: number, age: number, trials: number) => {
      let totalGain = 0;
      for (let t = 0; t < trials; t++) {
        const batter = structuredClone(sampleBatter);
        batter.age = age;
        batter.growthType = 'NORMAL'; // 成長期: 19〜28歳、成長期前: 18歳
        batter.abilityType = 'POWER';
        batter.trainingFocus = 'POWER';
        batter.rosterStatus = 'NI_GUN';
        batter.awakened = true; // ランダム覚醒を除外し純粋な練習成長のみ計測
        batter.batter.power = startPower;
        const miniState = { ...baseState, players: { [batter.id]: batter } };
        const rng = new PRNG(10000 + t * 31);

        for (let day = 0; day < 143; day++) {
          processDailyConditionAndTraining(miniState, rng, '5/1', () => {});
        }
        const coach = getCoachBonusForPlayer(baseTeam, batter);
        applyOffseasonGrowthAndAging(batter, baseTeam.facilities.training, rng, coach.trainingMult, baseTeam);
        totalGain += batter.batter.power - startPower;
      }
      return totalGain / trials;
    };

    const avgGrowthLow = runAnnualBatterSim(48, 22, 30);
    const avgGrowthHigh = runAnnualBatterSim(70, 22, 30);
    const avgPreGrowth = runAnnualBatterSim(48, 18, 30);

    // 成長期・能力48・Sコーチ・得意能力で年間 +7〜+13（+10前後）
    expect(avgGrowthLow).toBeGreaterThanOrEqual(7);
    expect(avgGrowthLow).toBeLessThanOrEqual(13.5);
    // ランクC65以上＆成長期前は明確に鈍化
    expect(avgGrowthHigh).toBeLessThan(avgGrowthLow);
    expect(avgPreGrowth).toBeLessThan(avgGrowthLow);

    // 変化球（軟投派＋Sコーチ＋成長期で Lv1→年間 約+3、Lv5→鈍化）
    const runAnnualPitchSim = (startLv: number, trials: number) => {
      let totalGain = 0;
      for (let t = 0; t < trials; t++) {
        const pitcher = structuredClone(samplePitcher);
        pitcher.age = 22;
        pitcher.growthType = 'NORMAL';
        pitcher.abilityType = 'FINESSE';
        pitcher.trainingFocus = 'PITCH_LEARN';
        pitcher.trainingTargetPitch = 'SLIDER';
        pitcher.rosterStatus = 'NI_GUN';
        pitcher.awakened = true;
        pitcher.pitcher!.pitches = [{ type: 'SLIDER', level: startLv }];
        const miniState = { ...baseState, players: { [pitcher.id]: pitcher } };
        const rng = new PRNG(30000 + t * 37);

        for (let day = 0; day < 143; day++) {
          processDailyConditionAndTraining(miniState, rng, '5/1', () => {});
        }
        const coach = getCoachBonusForPlayer(baseTeam, pitcher);
        applyOffseasonGrowthAndAging(pitcher, baseTeam.facilities.training, rng, coach.trainingMult, baseTeam);
        totalGain += pitcher.pitcher!.pitches[0].level - startLv;
      }
      return totalGain / trials;
    };

    const avgPitchLow = runAnnualPitchSim(1, 30);
    const avgPitchHigh = runAnnualPitchSim(5, 30);
    console.log(
      `[成長速度実測(30試行平均)] 基礎(48->): +${avgGrowthLow.toFixed(1)} | 基礎(70->): +${avgGrowthHigh.toFixed(1)} | 成長期前: +${avgPreGrowth.toFixed(1)} | 変化球(Lv1->): +${avgPitchLow.toFixed(2)} | 変化球(Lv5->): +${avgPitchHigh.toFixed(2)}`,
    );
    expect(avgPitchLow).toBeGreaterThanOrEqual(1.8);
    expect(avgPitchLow).toBeLessThanOrEqual(4.2);
    expect(avgPitchHigh).toBeLessThan(avgPitchLow);
  });

  it('②③ 能力タイプ補正・潜在能力開花（隠れ潜在含む）・期限超過失敗が正しく動作する', () => {
    const state = createNewGameState(
      { gamesPerSeason: 143, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'TKY',
      'pot_test',
      20260707,
    );
    const batter = getTeamPlayers('TKY', state.players).find((p) => p.primaryPosition !== 'P')!;
    expect(batter.abilityType).toBeDefined();
    expect(getAbilityTypeTrainingMultiplier({ primaryPosition: 'SS', abilityType: 'POWER' }, 'POWER')).toBe(1.25);
    expect(getAbilityTypeTrainingMultiplier({ primaryPosition: 'P', abilityType: 'FINESSE' }, 'PITCH_LEARN')).toBe(1.25);

    const beforePower = batter.batter.power;
    const beforeSpeed = batter.batter.speed;
    batter.age = 21;
    batter.proYears = 2;
    batter.potentials = [
      {
        id: 'pot_1',
        label: '大砲の第一歩',
        rewardStat: 'POWER',
        rewardAmount: 8,
        triggerType: 'FIRST_HR',
        targetValue: 1,
        conditionLabel: 'プロ初本塁打',
        maxAge: 25,
        status: 'LOCKED',
        hasHiddenChain: true,
        hiddenBonusStat: 'SPEED',
        hiddenBonusAmount: 5,
      },
      {
        id: 'pot_expire',
        label: '早期ブレイク',
        rewardStat: 'CONTACT',
        rewardAmount: 7,
        triggerType: 'SEASON_HITS',
        targetValue: 100,
        conditionLabel: 'シーズン100安打',
        maxAge: 21,
        status: 'LOCKED',
      },
    ];
    batter.seasonStats.batting.hr = 1;
    batter.careerStats.batting.hr = 1;

    const news: string[] = [];
    const dummyBox = {
      gameId: 'G1',
      saveId: state.saveId,
      year: state.year,
      dateLabel: '4/10',
      homeTeamId: 'TKY',
      awayTeamId: 'OSK',
      homeScore: 3,
      awayScore: 1,
      homeInnings: [3],
      awayInnings: [1],
      useDH: false,
      attendance: 30000,
      winningPitcherId: null,
      losingPitcherId: null,
      savePitcherId: null,
      homeBatters: [{ playerId: batter.id } as GameBoxScore['homeBatters'][number]],
      awayBatters: [],
      homePitchers: [],
      awayPitchers: [],
      playLog: [],
    } as unknown as GameBoxScore;

    evaluatePlayerPotentialsAfterGame(state, dummyBox, new PRNG(123), (n) => news.push(n.title));

    expect(batter.potentials[0].status).toBe('UNLOCKED');
    expect(batter.batter.power).toBe(Math.min(99, beforePower + 8));
    expect(batter.batter.speed).toBe(Math.min(99, beforeSpeed + 5));
    expect(news.some((t) => t.includes('潜在開花'))).toBe(true);

    // 加齢して22歳になると maxAge: 21 の未達成潜在が FAILED に変化
    batter.age = 22;
    expirePotentialsOnSeasonEnd(batter);
    expect(batter.potentials[1].status).toBe('FAILED');
  });

  it('④ ドラフト候補は64名生成され、評価Sは10年平均で2〜3年に1〜2人ペースに抑えられる', () => {
    const state = createNewGameState(
      { gamesPerSeason: 143, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'draft_bal',
      20260808,
    );
    let totalS = 0;
    const years = 12;
    for (let y = 0; y < years; y++) {
      const list = generateDraftProspects(state, new PRNG(5000 + y * 997), 64);
      expect(list.length).toBe(64);
      const sCount = list.filter((p) => p.scoutGrade === 'S').length;
      expect(sCount).toBeLessThanOrEqual(2);
      totalS += sCount;
    }
    const avgS = totalS / years;
    // 2〜3年に1〜2人（年平均 0.25〜1.25人）の範囲
    expect(avgS).toBeGreaterThanOrEqual(0.25);
    expect(avgS).toBeLessThanOrEqual(1.25);
  });

  it('⑦ 7月31日補強期限：8月1日以降はトレード・新外国人獲得がブロックされる', () => {
    const state = createNewGameState(
      { gamesPerSeason: 143, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'OSK',
      'deadline_test',
      20260909,
    );
    state.teams.OSK.finance.funds = 500000;
    const off = ensureOffseasonState(state);

    // 7月中の試合日 → 補強可能
    const julyGame = state.schedule.find((g) => g.dateLabel.startsWith('7/'))!;
    state.currentDateIndex = julyGame.dateIndex;
    expect(getAcquisitionDeadlineStatus(state).allowed).toBe(true);

    // 8月以降の試合日 → 補強期限終了でブロック
    const augGame = state.schedule.find((g) => g.dateLabel.startsWith('8/'))!;
    state.currentDateIndex = augGame.dateIndex;
    expect(getAcquisitionDeadlineStatus(state).allowed).toBe(false);

    const foreignRes = signForeignCandidate(state, off.foreignCandidates[0].id);
    expect(foreignRes.ok).toBe(false);

    const myP = getTeamPlayers('OSK', state.players)[0];
    const oppP = getTeamPlayers('TKY', state.players)[0];
    const tradeRes = executeTradeProposal(state, [myP.id], 'TKY', oppP.id);
    expect(tradeRes.ok).toBe(false);
  });

  it('⑧ 1軍外国人枠上限（計4名・投手最大3・野手最大3）が昇格・入替・自動編成で厳守される', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'TKY',
      'foreign_limit',
      20261010,
    );
    const team = state.teams.TKY;
    // 初期自動編成でも外国人枠が守られていること
    const initStatus = getIchiGunForeignStatus('TKY', state.players);
    expect(initStatus.total).toBeLessThanOrEqual(4);
    expect(initStatus.pitchers).toBeLessThanOrEqual(3);
    expect(initStatus.batters).toBeLessThanOrEqual(3);

    // テスト用に1軍外国人をちょうど4名（投2・野2）に揃える
    const teamAll = getTeamPlayers('TKY', state.players);
    const ichiAll = teamAll.filter((p) => p.rosterStatus === 'ICHI_GUN');
    for (const p of teamAll) p.isForeign = false;
    const ichiPs = ichiAll.filter((p) => p.primaryPosition === 'P');
    const ichiBs = ichiAll.filter((p) => p.primaryPosition !== 'P');
    ichiPs[0].isForeign = true;
    ichiPs[1].isForeign = true;
    ichiBs[0].isForeign = true;
    ichiBs[1].isForeign = true;

    const niPitchers = teamAll.filter((p) => p.primaryPosition === 'P' && p.rosterStatus === 'NI_GUN');
    const niBatters = teamAll.filter((p) => p.primaryPosition !== 'P' && p.rosterStatus === 'NI_GUN');

    // 1軍に空き枠を作る（1軍日本人野手を2名降格）
    const ichiJpBatters = ichiBs.filter((p) => !p.isForeign);
    toggleRosterStatusInTeam(team, state.players, ichiJpBatters[0].id);
    toggleRosterStatusInTeam(team, state.players, ichiJpBatters[1].id);

    // 既に1軍外国人4名（投2・野2）なので、5人目の外国人昇格はブロックされる
    const extraForeignP = niPitchers[0];
    extraForeignP.isForeign = true;
    const block5th = toggleRosterStatusInTeam(team, state.players, extraForeignP.id);
    expect(block5th.ok).toBe(false);
    expect(block5th.reason).toContain('外国人枠');

    // 1軍外国人野手2名を降格させ、外国人投手3人目まではOKだが4人目（投4・野0）はブロック！
    const ichiForeignBatters = getTeamPlayers('TKY', state.players).filter(
      (p) => p.primaryPosition !== 'P' && p.rosterStatus === 'ICHI_GUN' && p.isForeign,
    );
    for (const fb of ichiForeignBatters) {
      toggleRosterStatusInTeam(team, state.players, fb.id);
    }
    const ok3rdPitcher = toggleRosterStatusInTeam(team, state.players, extraForeignP.id);
    expect(ok3rdPitcher.ok).toBe(true);

    const fourthForeignP = niPitchers[1];
    fourthForeignP.isForeign = true;
    const block4thPitcher = toggleRosterStatusInTeam(team, state.players, fourthForeignP.id);
    expect(block4thPitcher.ok).toBe(false);
    expect(block4thPitcher.reason).toContain('最大3名');

    // しかし4人目が外国人野手なら（投3・野1 = 計4）昇格OK！
    const ok4thBatter = toggleRosterStatusInTeam(team, state.players, ichiForeignBatters[0].id);
    expect(ok4thBatter.ok).toBe(true);

    // 1・2軍直接入替でも、日本人下げ＋外国人上げによる枠超過はブロックされる
    const extraForeignB = niBatters[0];
    extraForeignB.isForeign = true;
    const swapBlocked = swapIchiNiGunInTeam(team, state.players, ichiJpBatters[2].id, extraForeignB.id);
    expect(swapBlocked.ok).toBe(false);

    // 外国人多数の状態で autoManageTeamRoster を実行しても必ず上限（計4・投<=3・野<=3）を厳守
    autoManageTeamRoster(team, state.players);
    const afterAuto = getIchiGunForeignStatus('TKY', state.players);
    expect(afterAuto.total).toBeLessThanOrEqual(4);
    expect(afterAuto.pitchers).toBeLessThanOrEqual(3);
    expect(afterAuto.batters).toBeLessThanOrEqual(3);
  });

  it('④⑤ AI練習3モード（弱点補強・長所強化・バランス平均）と守備練習による肩力上昇が正常動作する', () => {
    const state = createNewGameState(
      { gamesPerSeason: 143, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'ai_train_arm',
      20261111,
    );
    const team = state.teams.HRS;
    team.facilities.training = 3;
    team.coaches?.forEach((c) => {
      c.trainingRank = 'S';
    });

    const baseBatter = getTeamPlayers('HRS', state.players).find((p) => p.primaryPosition !== 'P')!;

    // 1. 守備練習(FIELDING)で肩力(arm)が確実に上昇する
    const fieldingBatter = structuredClone(baseBatter);
    fieldingBatter.age = 22;
    fieldingBatter.growthType = 'NORMAL';
    fieldingBatter.trainingFocus = 'FIELDING';
    fieldingBatter.rosterStatus = 'NI_GUN';
    fieldingBatter.awakened = true;
    fieldingBatter.batter = { trajectory: 2, contact: 50, power: 50, speed: 50, arm: 45, fielding: 45, catching: 45 };
    const rngF = new PRNG(40001);
    for (let d = 0; d < 143; d++) {
      processDailyConditionAndTraining({ ...state, players: { [fieldingBatter.id]: fieldingBatter } }, rngF, '5/1', () => {});
    }
    expect(fieldingBatter.batter.arm).toBeGreaterThan(45);

    // 2. AI弱点補強(AUTO_WEAKNESS): 最も低い能力(arm=30)が重点的に伸びる
    const weakBatter = structuredClone(baseBatter);
    weakBatter.age = 22;
    weakBatter.growthType = 'NORMAL';
    weakBatter.trainingFocus = 'AUTO_WEAKNESS';
    weakBatter.rosterStatus = 'NI_GUN';
    weakBatter.awakened = true;
    weakBatter.batter = { trajectory: 2, contact: 70, power: 70, speed: 70, arm: 30, fielding: 70, catching: 70 };
    const rngW = new PRNG(40002);
    for (let d = 0; d < 143; d++) {
      processDailyConditionAndTraining({ ...state, players: { [weakBatter.id]: weakBatter } }, rngW, '5/1', () => {});
    }
    expect(weakBatter.batter.arm).toBeGreaterThan(33);
    expect(weakBatter.batter.contact).toBe(70);

    // 3. AI長所強化(AUTO_STRENGTH): 最も高い能力(power=80)がさらに伸びる
    const strongBatter = structuredClone(baseBatter);
    strongBatter.age = 22;
    strongBatter.growthType = 'NORMAL';
    strongBatter.trainingFocus = 'AUTO_STRENGTH';
    strongBatter.rosterStatus = 'NI_GUN';
    strongBatter.awakened = true;
    strongBatter.batter = { trajectory: 3, contact: 50, power: 80, speed: 50, arm: 50, fielding: 50, catching: 50 };
    const rngS = new PRNG(40003);
    for (let d = 0; d < 143; d++) {
      processDailyConditionAndTraining({ ...state, players: { [strongBatter.id]: strongBatter } }, rngS, '5/1', () => {});
    }
    expect(strongBatter.batter.power).toBeGreaterThan(80);
    expect(strongBatter.batter.contact).toBe(50);

    // 4. AIバランス平均(AUTO_AVERAGE): 突出した能力ではなく低い能力が底上げされ分散が縮む
    const avgBatter = structuredClone(baseBatter);
    avgBatter.age = 22;
    avgBatter.growthType = 'NORMAL';
    avgBatter.trainingFocus = 'AUTO_AVERAGE';
    avgBatter.rosterStatus = 'NI_GUN';
    avgBatter.awakened = true;
    avgBatter.batter = { trajectory: 2, contact: 40, power: 80, speed: 42, arm: 75, fielding: 75, catching: 75 };
    const rngA = new PRNG(40004);
    for (let d = 0; d < 143; d++) {
      processDailyConditionAndTraining({ ...state, players: { [avgBatter.id]: avgBatter } }, rngA, '5/1', () => {});
    }
    expect(avgBatter.batter.contact).toBeGreaterThan(40);
    expect(avgBatter.batter.speed).toBeGreaterThan(42);
    expect(avgBatter.batter.power).toBe(80);
  });

  it('③⑤ 初期ランク別潜在個数（S:最大5 / D:基準9 / G:最大18・±2変動）と開幕直後のシーズン中補強が正常動作する', () => {
    const rng = new PRNG(20261229);
    const sCounts = Array.from({ length: 40 }, () => rollPotentialCountForRank('S', rng));
    const dCounts = Array.from({ length: 60 }, () => rollPotentialCountForRank('D', rng));
    const gCounts = Array.from({ length: 40 }, () => rollPotentialCountForRank('G', rng));

    expect(Math.max(...sCounts)).toBeLessThanOrEqual(5);
    expect(Math.min(...sCounts)).toBeGreaterThanOrEqual(1);
    expect(Math.min(...dCounts)).toBeGreaterThanOrEqual(7);
    expect(Math.max(...dCounts)).toBeLessThanOrEqual(11);
    const dAvg = dCounts.reduce((s, n) => s + n, 0) / dCounts.length;
    expect(dAvg).toBeGreaterThanOrEqual(8.2);
    expect(dAvg).toBeLessThanOrEqual(9.8);
    // 同ランクでも±2でバリエーションが発生する
    expect(new Set(dCounts).size).toBeGreaterThanOrEqual(3);
    expect(Math.max(...gCounts)).toBeLessThanOrEqual(18);
    expect(Math.min(...gCounts)).toBeGreaterThanOrEqual(14);

    // 新規ゲーム直後（シーズン開幕初日）にそのまま外国人獲得・トレードが実行可能
    const state = createNewGameState(
      { gamesPerSeason: 143, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'inseason_day1',
      20261230,
    );
    expect(state.offseason).toBeDefined();
    expect(state.offseason!.foreignCandidates.length).toBe(10);

    // ランクGの仮想野手に最大18個まで重複なしで生成できること
    const lowBatter = structuredClone(
      getTeamPlayers('HRS', state.players).find((p) => p.primaryPosition !== 'P')!,
    );
    lowBatter.batter = {
      trajectory: 1,
      contact: 25,
      power: 25,
      speed: 25,
      arm: 25,
      fielding: 25,
      catching: 25,
    };
    const lowPots = generateInitialPotentials(lowBatter, new PRNG(1234), { forceCount: 18 });
    expect(lowPots.length).toBe(18);

    // シーズン初日に新外国人選手獲得がそのまま通る
    state.teams.HRS.finance.funds = 500000;
    const signRes = signForeignCandidate(state, state.offseason!.foreignCandidates[0].id);
    expect(signRes.ok).toBe(true);
  });

  it('契約更改一括確定：監督含む5役職補完と更改・自由契約・監督転身・外部コーチ交代が一括反映される', () => {
    const state = createNewGameState(
      { gamesPerSeason: 60, bankruptcyMode: 'penalty', autoRosterForUser: false },
      'HRS',
      'contract_batch',
      20261231,
    );
    const team = state.teams.HRS;
    team.finance.funds = 500000;

    // 初期状態で監督(MANAGER)含む5役職が揃っている
    expect(team.coaches?.length).toBe(5);
    expect(team.coaches?.some((c) => c.role === 'MANAGER')).toBe(true);

    // 旧セーブ互換：4コーチのみの配列からでも監督が自動補完される
    team.coaches = team.coaches!.filter((c) => c.role !== 'MANAGER');
    expect(team.coaches.length).toBe(4);
    const repaired = ensureTeamCoaches(team, state.year);
    expect(repaired.length).toBe(5);
    expect(repaired[0].role).toBe('MANAGER');

    // ストーブリーグ契約更改フェーズを準備
    state.phase = 'OFF_SEASON';
    const off = ensureOffseasonState(state, true);
    off.stage = 'CONTRACTS';

    const roster = getTeamPlayers('HRS', state.players).filter((p) => !p.isRetired);
    // 支配下36名を下回る大量自由契約は拒否され、1人も消えない
    const tooManyRelease = roster.map((p, idx) => ({
      playerId: p.id,
      action: idx < roster.length - 30 ? ('RELEASE' as const) : ('RENEW' as const),
      offerSalary: p.salary,
    }));
    const blocked = commitContractDecisions(state, tooManyRelease, []);
    expect(blocked.ok).toBe(false);
    expect(getTeamPlayers('HRS', state.players).filter((p) => !p.isRetired).length).toBe(roster.length);

    // 正常な一括プラン：ベテランを監督へ転身＋1名自由契約＋残り全員を十分額で更改＋投手コーチを外部交代
    const veteran = roster[0];
    veteran.age = 34;
    const releaseTarget = roster[1];
    const extPitchingCoach = generateCoachCandidates('PITCHING', 3, 77777, 1)[0];
    const fundsBefore = team.finance.funds;

    const validPlans = roster.map((p) => {
      if (p.id === veteran.id) {
        return { playerId: p.id, action: 'TO_COACH' as const, coachRole: 'MANAGER' as const };
      }
      if (p.id === releaseTarget.id) {
        return { playerId: p.id, action: 'RELEASE' as const };
      }
      return { playerId: p.id, action: 'RENEW' as const, offerSalary: Math.round(p.salary * 1.4) + 500 };
    });

    const committed = commitContractDecisions(state, validPlans, [extPitchingCoach]);
    expect(committed.ok).toBe(true);
    expect(committed.convertedCount).toBe(1);
    expect(committed.releasedCount).toBe(1);
    expect(committed.coachChangedCount).toBe(1);
    expect(committed.holdoutIds.length).toBe(0);
    expect(committed.renewedCount).toBe(roster.length - 2);

    // 転身選手が引退して監督に就任している
    expect(state.players[veteran.id].isRetired).toBe(true);
    expect(team.coaches?.find((c) => c.role === 'MANAGER')?.name).toBe(veteran.name);
    // 外部投手コーチが就任し契約金が差し引かれている
    expect(team.coaches?.find((c) => c.role === 'PITCHING')?.id).toBe(extPitchingCoach.id);
    expect(team.finance.funds).toBe(fundsBefore - Math.round(extPitchingCoach.salary * 0.5));
    // 自由契約選手は自球団を離れている
    expect(state.players[releaseTarget.id].teamId).not.toBe('HRS');
  });
});
