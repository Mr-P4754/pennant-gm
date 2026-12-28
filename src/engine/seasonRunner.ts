import type { GameState, NewsItem } from '../types/game';
import type { GameBoxScore, ScheduleGame } from '../types/match';
import { createEmptyStatsBundle, type Player } from '../types/player';
import type { LeagueId, Team } from '../types/team';
import { autoManageTeamRoster, getTeamPlayers } from './aiManager';
import {
  calculateAttendance,
  recordHomeGameRevenue,
  resetYearlyFinanceCounters,
  settleSeasonFinances,
} from './finance';
import {
  applyOffseasonGrowthAndAging,
  awardSeasonPerformanceAbilities,
  checkPostMatchAbilityGains,
  ensureTeamCoaches,
  getCoachBonusForPlayer,
  processDailyConditionAndTraining,
} from './growth';
import { applyBoxScoreToPlayers, MatchSession } from './matchEngine';
import {
  ensureOffseasonState,
  finishDraftConference,
  getAcquisitionDeadlineStatus,
  renewAllRemainingContracts,
} from './offseason';
import { evaluatePlayerPotentialsAfterGame, expirePotentialsOnSeasonEnd } from './potential';
import {
  computeSeasonAwards,
  processOffseasonAutoRetirements,
  recordSeasonAwardsToPlayers,
} from './records';
import { PRNG } from './prng';
import { calcPlayerOverall, formatMoney } from './rank';
import { formatSeasonDateLabel, generateRegularSeasonSchedule } from './schedule';
import { computeLeagueStandings } from './standings';

export interface SimStepResult {
  state: GameState;
  newBoxScores: GameBoxScore[];
}

/** 先発ローテーションから本日の先発投手を選出し、インデックスを進める */
function pickNextStarter(team: Team, players: Record<string, Player>): string {
  const validRot = team.rotation.filter((id) => {
    const p = players[id];
    return p && p.pitcher && p.rosterStatus === 'ICHI_GUN' && p.injuryDays === 0;
  });

  if (validRot.length > 0) {
    const chosen = validRot[team.rotationIndex % validRot.length];
    team.rotationIndex = (team.rotationIndex + 1) % validRot.length;
    return chosen;
  }

  // ローテ欠員時は1軍投手の中で最も疲労の少ない投手を先発起用
  const fallback = getTeamPlayers(team.id, players)
    .filter((p) => p.primaryPosition === 'P' && p.pitcher)
    .sort((a, b) => a.fatigue - b.fatigue);
  return fallback[0].id;
}

/** 全選手の1日あたりの疲労回復・ケガ判定・2軍育成・覚醒を適用 */
function updateDailyConditions(state: GameState, rng: PRNG, dateLabel: string): void {
  processDailyConditionAndTraining(state, rng, dateLabel, (newsItem) => {
    pushNews(state, newsItem);
  });
}

/** ニュースを先頭に追加（最新80件を保持） */
function pushNews(state: GameState, item: Omit<NewsItem, 'id'>): void {
  state.news.unshift({
    ...item,
    id: `news_${state.year}_${state.news.length}_${Math.floor(Math.random() * 10000)}`,
  });
  if (state.news.length > 80) {
    state.news.length = 80;
  }
}

/** 1試合を実行して GameState を更新し BoxScore を返す */
function simulateSingleScheduleGame(
  state: GameState,
  game: ScheduleGame,
  rng: PRNG,
  rankMap: Map<string, number>,
): GameBoxScore {
  const homeTeam = state.teams[game.homeTeamId];
  const awayTeam = state.teams[game.awayTeamId];

  const homeStarterId = pickNextStarter(homeTeam, state.players);
  const awayStarterId = pickNextStarter(awayTeam, state.players);

  const isPostseason =
    game.gameType === 'CLIMAX_FIRST' ||
    game.gameType === 'CLIMAX_FINAL' ||
    game.gameType === 'JAPAN_SERIES';

  const attendance = calculateAttendance(
    homeTeam,
    rankMap.get(homeTeam.id) ?? 3,
    game.gameType === 'INTERLEAGUE',
    isPostseason,
    rng,
  );

  const session = new MatchSession({
    saveId: state.saveId,
    game,
    homeTeam,
    awayTeam,
    players: state.players,
    rng,
    attendance,
    homeStarterId,
    awayStarterId,
  });

  const box = session.runToEnd();

  game.played = true;
  game.homeScore = box.homeScore;
  game.awayScore = box.awayScore;
  game.innings = Math.max(box.homeInnings.length, box.awayInnings.length);
  game.winningPitcherId = box.winningPitcherId;
  game.losingPitcherId = box.losingPitcherId;
  game.savePitcherId = box.savePitcherId;
  game.attendance = attendance;

  applyBoxScoreToPlayers(box, state.players, !isPostseason);
  checkPostMatchAbilityGains(state, box, rng, (item) => pushNews(state, item));
  evaluatePlayerPotentialsAfterGame(state, box, rng, (item) => pushNews(state, item));
  recordHomeGameRevenue(homeTeam, attendance, state.config.gamesPerSeason);

  return box;
}

/** ペナント終了後に CS ファーストステージを初期化 */
function enterClimaxFirst(state: GameState): void {
  const cu = computeLeagueStandings(state, 'CU');
  const pf = computeLeagueStandings(state, 'PF');

  state.phase = 'CLIMAX_FIRST';
  state.postseason = [
    {
      id: `CS1_CU_${state.year}`,
      stage: 'CLIMAX_FIRST',
      leagueId: 'CU',
      higherSeedTeamId: cu[1].teamId,
      lowerSeedTeamId: cu[2].teamId,
      winsNeeded: 2,
      higherSeedWins: 0,
      lowerSeedWins: 0,
      finished: false,
      winnerTeamId: null,
    },
    {
      id: `CS1_PF_${state.year}`,
      stage: 'CLIMAX_FIRST',
      leagueId: 'PF',
      higherSeedTeamId: pf[1].teamId,
      lowerSeedTeamId: pf[2].teamId,
      winsNeeded: 2,
      higherSeedWins: 0,
      lowerSeedWins: 0,
      finished: false,
      winnerTeamId: null,
    },
  ];

  pushNews(state, {
    year: state.year,
    dateLabel: 'ペナント終了',
    category: 'POSTSEASON',
    title: `ペナント優勝は ${cu[0].teamName}（CU）・${pf[0].teamName}（PF）！`,
    detail: 'クライマックスシリーズ ファーストステージが開幕します。',
  });
}

/** CSファイナルを初期化（1位球団に1勝アドバンテージ） */
function enterClimaxFinal(state: GameState): void {
  const cu = computeLeagueStandings(state, 'CU');
  const pf = computeLeagueStandings(state, 'PF');
  const cs1CuWinner = state.postseason.find((s) => s.leagueId === 'CU')?.winnerTeamId ?? cu[1].teamId;
  const cs1PfWinner = state.postseason.find((s) => s.leagueId === 'PF')?.winnerTeamId ?? pf[1].teamId;

  state.phase = 'CLIMAX_FINAL';
  state.postseason.push(
    {
      id: `CSF_CU_${state.year}`,
      stage: 'CLIMAX_FINAL',
      leagueId: 'CU',
      higherSeedTeamId: cu[0].teamId,
      lowerSeedTeamId: cs1CuWinner,
      winsNeeded: 4,
      higherSeedWins: 1, // 1位アドバンテージ
      lowerSeedWins: 0,
      finished: false,
      winnerTeamId: null,
    },
    {
      id: `CSF_PF_${state.year}`,
      stage: 'CLIMAX_FINAL',
      leagueId: 'PF',
      higherSeedTeamId: pf[0].teamId,
      lowerSeedTeamId: cs1PfWinner,
      winsNeeded: 4,
      higherSeedWins: 1, // 1位アドバンテージ
      lowerSeedWins: 0,
      finished: false,
      winnerTeamId: null,
    },
  );
}

/** 日本シリーズを初期化 */
function enterJapanSeries(state: GameState): void {
  const cuChamp =
    state.postseason.find((s) => s.stage === 'CLIMAX_FINAL' && s.leagueId === 'CU')?.winnerTeamId ??
    computeLeagueStandings(state, 'CU')[0].teamId;
  const pfChamp =
    state.postseason.find((s) => s.stage === 'CLIMAX_FINAL' && s.leagueId === 'PF')?.winnerTeamId ??
    computeLeagueStandings(state, 'PF')[0].teamId;

  state.phase = 'JAPAN_SERIES';
  // 偶数年はCUホーム開始、奇数年はPFホーム開始
  const cuFirst = state.year % 2 === 0;
  state.postseason.push({
    id: `JS_${state.year}`,
    stage: 'JAPAN_SERIES',
    higherSeedTeamId: cuFirst ? cuChamp : pfChamp,
    lowerSeedTeamId: cuFirst ? pfChamp : cuChamp,
    winsNeeded: 4,
    higherSeedWins: 0,
    lowerSeedWins: 0,
    finished: false,
    winnerTeamId: null,
  });

  pushNews(state, {
    year: state.year,
    dateLabel: '日本シリーズ',
    category: 'POSTSEASON',
    title: `日本シリーズ決定！ ${state.teams[cuChamp].name} vs ${state.teams[pfChamp].name}`,
  });
}

/** ポストシーズンを1日分（各アクティブシリーズ1試合ずつ）進行する */
function advancePostseasonOneDay(
  state: GameState,
  rng: PRNG,
  newBoxScores: GameBoxScore[],
): void {
  const activeSeries = state.postseason.filter(
    (s) => s.stage === state.phase && !s.finished,
  );
  const rankMap = new Map<string, number>();
  for (const r of [...computeLeagueStandings(state, 'CU'), ...computeLeagueStandings(state, 'PF')]) {
    rankMap.set(r.teamId, r.rank);
  }

  for (const series of activeSeries) {
    const gameNumber = series.higherSeedWins + series.lowerSeedWins + 1;
    let homeId = series.higherSeedTeamId;
    let awayId = series.lowerSeedTeamId;

    // 日本シリーズは第3〜5戦が相手ホーム
    if (series.stage === 'JAPAN_SERIES' && gameNumber >= 3 && gameNumber <= 5) {
      homeId = series.lowerSeedTeamId;
      awayId = series.higherSeedTeamId;
    }

    const homeTeam = state.teams[homeId];
    const useDH = homeTeam.leagueId === 'PF';

    const psGame: ScheduleGame = {
      id: `PS_${series.id}_G${gameNumber}`,
      year: state.year,
      dateIndex: state.currentDateIndex,
      dateLabel:
        series.stage === 'JAPAN_SERIES'
          ? `日本S 第${gameNumber}戦`
          : series.stage === 'CLIMAX_FINAL'
            ? `CS-F 第${gameNumber}戦`
            : `CS-1 第${gameNumber}戦`,
      gameType: series.stage,
      homeTeamId: homeId,
      awayTeamId: awayId,
      useDH,
      played: false,
      homeScore: 0,
      awayScore: 0,
      innings: 9,
      winningPitcherId: null,
      losingPitcherId: null,
      savePitcherId: null,
      attendance: 0,
    };

    state.schedule.push(psGame);
    const box = simulateSingleScheduleGame(state, psGame, rng, rankMap);
    newBoxScores.push(box);

    const winnerId = box.homeScore >= box.awayScore ? homeId : awayId;
    if (winnerId === series.higherSeedTeamId) {
      series.higherSeedWins += 1;
    } else {
      series.lowerSeedWins += 1;
    }

    if (series.higherSeedWins >= series.winsNeeded) {
      series.finished = true;
      series.winnerTeamId = series.higherSeedTeamId;
    } else if (series.lowerSeedWins >= series.winsNeeded) {
      series.finished = true;
      series.winnerTeamId = series.lowerSeedTeamId;
    }
  }

  state.currentDateIndex += 1;
  updateDailyConditions(state, rng, getCurrentDateLabel(state));

  // 全アクティブシリーズが終了したか確認
  const stillRunning = state.postseason.some((s) => s.stage === state.phase && !s.finished);
  if (!stillRunning) {
    if (state.phase === 'CLIMAX_FIRST') {
      enterClimaxFinal(state);
    } else if (state.phase === 'CLIMAX_FINAL') {
      enterJapanSeries(state);
    } else if (state.phase === 'JAPAN_SERIES') {
      finalizeSeasonToOffseason(state);
    }
  }
}

/** 日本シリーズ終了後の決算・球団史記録・オフシーズン遷移 */
function finalizeSeasonToOffseason(state: GameState): void {
  const cu = computeLeagueStandings(state, 'CU');
  const pf = computeLeagueStandings(state, 'PF');
  const js = state.postseason.find((s) => s.stage === 'JAPAN_SERIES');
  const jsChampId = js?.winnerTeamId ?? cu[0].teamId;

  const { userNetIncome, userBankrupt } = settleSeasonFinances(state);
  const userStanding = [...cu, ...pf].find((r) => r.teamId === state.userTeamId)!;
  const userTeam = state.teams[state.userTeamId];

  // リーグ優勝・日本一フラグを記録（ウィンターリーグ解放条件などに活用）
  if (state.teams[cu[0].teamId]) state.teams[cu[0].teamId].hasWonLeague = true;
  if (state.teams[pf[0].teamId]) state.teams[pf[0].teamId].hasWonLeague = true;
  if (state.teams[jsChampId]) state.teams[jsChampId].hasWonJapanSeries = true;

  // ④ シーズン成績条件達成による青特・金特の自動取得表彰
  const awardRng = new PRNG(state.seed ^ 0x51a7c3);
  awardSeasonPerformanceAbilities(state, awardRng, (item) => pushNews(state, item));
  state.seed = awardRng.getSeed();

  // Phase 4: 年間タイトル表彰（MVP・新人王・沢村賞・打撃5冠・投手5冠・ベストナイン）
  const seasonAwards = computeSeasonAwards(state);
  recordSeasonAwardsToPlayers(state, seasonAwards, (item) => pushNews(state, item));
  const avgAtt =
    userTeam.finance.yearlyHomeGames > 0
      ? Math.round(userTeam.finance.yearlyAttendance / userTeam.finance.yearlyHomeGames)
      : 0;

  state.history.push({
    year: state.year,
    cuChampionId: cu[0].teamId,
    pfChampionId: pf[0].teamId,
    japanSeriesChampionId: jsChampId,
    userTeamRank: userStanding.rank,
    userTeamWins: userStanding.wins,
    userTeamLosses: userStanding.losses,
    userTeamDraws: userStanding.draws,
    userTeamNetIncome: userNetIncome,
    userTeamEndFunds: userTeam.finance.funds,
    userTeamFanCount: userTeam.finance.fanCount,
    userTeamAvgAttendance: avgAtt,
    awards: seasonAwards,
  });

  pushNews(state, {
    year: state.year,
    dateLabel: '日本一決定',
    category: 'POSTSEASON',
    title: `${state.year}年 日本一は ${state.teams[jsChampId].name}！`,
    detail: `自球団決算：${userNetIncome >= 0 ? '+' : ''}${formatMoney(userNetIncome)}（残高 ${formatMoney(userTeam.finance.funds)}）`,
  });

  if (userBankrupt) {
    state.phase = 'GAME_OVER';
    pushNews(state, {
      year: state.year,
      dateLabel: '決算',
      category: 'FINANCE',
      title: '球団経営が破綻しました（ハードモード）',
      detail: '債務超過によりオーナー会議で解散が決定しました。',
    });
  } else {
    state.phase = 'OFF_SEASON';
    // オフシーズン補強（ドラフト・契約更改・FA・自由契約・助っ人）データを自動生成
    ensureOffseasonState(state, true);
  }
}

/**
 * 1日分（またはポストシーズン1試合日）を進行する
 */
export function advanceOneDay(inputState: GameState): SimStepResult {
  const state: GameState = structuredClone(inputState);
  const rng = new PRNG(state.seed);
  const newBoxScores: GameBoxScore[] = [];

  if (state.phase === 'OFF_SEASON' || state.phase === 'GAME_OVER') {
    return { state, newBoxScores };
  }

  if (state.phase === 'REGULAR_SEASON') {
    const todaysGames = state.schedule.filter(
      (g) => g.dateIndex === state.currentDateIndex && !g.played,
    );

    const rankMap = new Map<string, number>();
    for (const r of [...computeLeagueStandings(state, 'CU'), ...computeLeagueStandings(state, 'PF')]) {
      rankMap.set(r.teamId, r.rank);
    }

    // 7日ごとにAI球団（および自動管理ON時の自球団）の1/2軍・スタメンを最適化
    if (state.currentDateIndex > 0 && state.currentDateIndex % 7 === 0) {
      for (const team of Object.values(state.teams)) {
        if (team.id === state.userTeamId && !state.config.autoRosterForUser) continue;
        autoManageTeamRoster(team, state.players);
      }
    }

    for (const game of todaysGames) {
      const box = simulateSingleScheduleGame(state, game, rng, rankMap);
      newBoxScores.push(box);
    }

    const wasDeadlineOpen = getAcquisitionDeadlineStatus(state).allowed;
    updateDailyConditions(state, rng, todaysGames[0]?.dateLabel ?? `${state.year}年`);
    state.currentDateIndex += 1;

    if (wasDeadlineOpen && !getAcquisitionDeadlineStatus(state).allowed) {
      pushNews(state, {
        year: state.year,
        dateLabel: todaysGames[0]?.dateLabel ?? '7/31',
        category: 'SYSTEM',
        title: '【補強期限終了】今季のトレード・新外国人獲得期限が終了しました',
        detail:
          state.config.gamesPerSeason === 143
            ? '7月31日をもって今季のトレードおよび新外国人・自由契約の獲得は締め切られました。'
            : '7月31日相当の補強期限（45試合消化）を過ぎたため、今季の補強は締め切られました。',
      });
    }

    // 公式戦全日程終了チェック
    const remainingRegular = state.schedule.some(
      (g) => !g.played && (g.gameType === 'REGULAR' || g.gameType === 'INTERLEAGUE'),
    );
    if (!remainingRegular) {
      enterClimaxFirst(state);
    }
  } else {
    advancePostseasonOneDay(state, rng, newBoxScores);
  }

  state.seed = rng.getSeed();
  return { state, newBoxScores };
}

/**
 * 指定日数（またはシーズン終了まで）一括高速進行する
 */
export function advanceDays(
  inputState: GameState,
  days: number | 'END_OF_REGULAR' | 'END_OF_SEASON',
): SimStepResult {
  let state: GameState = structuredClone(inputState);
  const rng = new PRNG(state.seed);
  const allBoxScores: GameBoxScore[] = [];

  const maxSteps = typeof days === 'number' ? days : 260;

  for (let i = 0; i < maxSteps; i++) {
    if (state.phase === 'OFF_SEASON' || state.phase === 'GAME_OVER') break;
    if (days === 'END_OF_REGULAR' && state.phase !== 'REGULAR_SEASON') break;

    state.seed = rng.getSeed();
    const res = advanceOneDayInPlace(state, rng);
    allBoxScores.push(...res);
  }

  state.seed = rng.getSeed();
  return { state, newBoxScores: allBoxScores };
}

/** 大量スキップ時の高速実行用（clone を繰り返さない内部実装） */
function advanceOneDayInPlace(state: GameState, rng: PRNG): GameBoxScore[] {
  const newBoxScores: GameBoxScore[] = [];

  if (state.phase === 'REGULAR_SEASON') {
    const todaysGames = state.schedule.filter(
      (g) => g.dateIndex === state.currentDateIndex && !g.played,
    );

    const rankMap = new Map<string, number>();
    for (const r of [...computeLeagueStandings(state, 'CU'), ...computeLeagueStandings(state, 'PF')]) {
      rankMap.set(r.teamId, r.rank);
    }

    if (state.currentDateIndex > 0 && state.currentDateIndex % 7 === 0) {
      for (const team of Object.values(state.teams)) {
        if (team.id === state.userTeamId && !state.config.autoRosterForUser) continue;
        autoManageTeamRoster(team, state.players);
      }
    }

    for (const game of todaysGames) {
      const box = simulateSingleScheduleGame(state, game, rng, rankMap);
      newBoxScores.push(box);
    }

    const wasDeadlineOpen = getAcquisitionDeadlineStatus(state).allowed;
    updateDailyConditions(state, rng, todaysGames[0]?.dateLabel ?? `${state.year}年`);
    state.currentDateIndex += 1;

    if (wasDeadlineOpen && !getAcquisitionDeadlineStatus(state).allowed) {
      pushNews(state, {
        year: state.year,
        dateLabel: todaysGames[0]?.dateLabel ?? '7/31',
        category: 'SYSTEM',
        title: '【補強期限終了】今季のトレード・新外国人獲得期限が終了しました',
        detail:
          state.config.gamesPerSeason === 143
            ? '7月31日をもって今季のトレードおよび新外国人・自由契約の獲得は締め切られました。'
            : '7月31日相当の補強期限（45試合消化）を過ぎたため、今季の補強は締め切られました。',
      });
    }

    const remainingRegular = state.schedule.some(
      (g) => !g.played && (g.gameType === 'REGULAR' || g.gameType === 'INTERLEAGUE'),
    );
    if (!remainingRegular) {
      enterClimaxFirst(state);
    }
  } else if (
    state.phase === 'CLIMAX_FIRST' ||
    state.phase === 'CLIMAX_FINAL' ||
    state.phase === 'JAPAN_SERIES'
  ) {
    advancePostseasonOneDay(state, rng, newBoxScores);
  }

  return newBoxScores;
}

/**
 * オフシーズン年次更新（Phase 1 MVP 簡易版：成績アーカイブ・加齢・基本成長/衰え・年俸更新・翌季日程生成）
 * Phase 3 でドラフト・契約更改・FA・トレードの各インタラクティブ画面へ拡張される。
 */
export function startNextSeason(inputState: GameState): GameState {
  const state: GameState = structuredClone(inputState);
  // ドラフト・契約更改が未了のまま次シーズンへ進む場合は自動完了させる
  if (state.offseason) {
    if (!state.offseason.draftCompleted) {
      finishDraftConference(state);
    }
    if (!state.offseason.contractsCompleted) {
      renewAllRemainingContracts(state);
    }
  }
  const userRenewedIds = new Set(
    Object.values(state.offseason?.contracts ?? {})
      .filter((c) => c.resolved && c.decision === 'RENEWED')
      .map((c) => c.playerId),
  );
  const rng = new PRNG(state.seed);
  const prevYear = state.year;
  const nextYear = prevYear + 1;

  for (const player of Object.values(state.players)) {
    if (player.isRetired || !player.teamId) continue;

    // 年度別履歴へ退避
    if (
      player.seasonStats.batting.games > 0 ||
      player.seasonStats.pitching.games > 0
    ) {
      player.yearlyHistory.push({
        year: prevYear,
        teamId: player.teamId,
        batting: structuredClone(player.seasonStats.batting),
        pitching: structuredClone(player.seasonStats.pitching),
      });
    }

    // 加齢＆簡易成長/衰え
    player.age += 1;
    player.proYears += 1;
    expirePotentialsOnSeasonEnd(player);
    player.fatigue = 0;
    player.condition = 0;
    player.seasonStats = createEmptyStatsBundle();

    const team = state.teams[player.teamId];
    const trainLv = team?.facilities.training ?? 1;
    const coachBonus = getCoachBonusForPlayer(team, player);

    // 成長タイプ・練習方針・練習施設Lv・コーチ育成力に応じたオフ成長/衰え
    applyOffseasonGrowthAndAging(player, trainLv, rng, coachBonus.trainingMult, team);
    player.injuryDays = 0;

    // 年俸の簡易自動改定（ユーザーが契約更改済みの選手は合意年俸を維持）
    if (!userRenewedIds.has(player.id)) {
      const ovr = calcPlayerOverall(player);
      const targetSalary = Math.max(
        500,
        Math.round((Math.pow(Math.max(0, ovr - 35), 2.15) * 4.2) / 50) * 50,
      );
      player.salary = Math.round((player.salary * 0.65 + targetSalary * 0.35) / 50) * 50;
    }
  }

  // Phase 4: 高齢・限界選手の自然引退と殿堂入り自動審査
  processOffseasonAutoRetirements(state);

  // 全12球団の収支リセット・コーチ年次更新・ウィンターリーグ枠リセットと編成見直し
  for (const team of Object.values(state.teams)) {
    const totalSalaries = getTeamPlayers(team.id, state.players).reduce(
      (sum, p) => sum + p.salary,
      0,
    );
    resetYearlyFinanceCounters(team, totalSalaries);
    team.winterLeagueUsedCount = 0;
    const coaches = ensureTeamCoaches(team);
    for (const c of coaches) {
      c.age += 1;
      c.yearsInTeam += 1;
    }
    if (team.id !== state.userTeamId || state.config.autoRosterForUser) {
      autoManageTeamRoster(team, state.players);
    }
  }

  const nextSchedule = generateRegularSeasonSchedule(
    nextYear,
    state.config.gamesPerSeason,
    rng,
  );

  state.year = nextYear;
  state.currentDateIndex = 0;
  state.maxDateIndex = nextSchedule.reduce((m, g) => Math.max(m, g.dateIndex), 0);
  state.phase = 'REGULAR_SEASON';
  state.schedule = nextSchedule;
  state.postseason = [];
  state.offseason = undefined;
  state.seed = rng.getSeed();
  // 新シーズン開幕と同時にシーズン中トレード・新外国人獲得市場を初期化
  ensureOffseasonState(state);

  pushNews(state, {
    year: nextYear,
    dateLabel: formatSeasonDateLabel(nextYear, 0),
    category: 'SYSTEM',
    title: `${nextYear}年シーズン開幕！`,
    detail: `新たなペナントレース（${state.config.gamesPerSeason}試合制）がスタートしました。`,
  });

  return state;
}

/** 現在の表示用日付ラベルを取得 */
export function getCurrentDateLabel(state: GameState): string {
  if (state.phase === 'OFF_SEASON') return `${state.year}年 オフシーズン`;
  if (state.phase === 'GAME_OVER') return `${state.year}年 経営破綻`;
  if (state.phase === 'CLIMAX_FIRST') return `${state.year}年 CSファースト`;
  if (state.phase === 'CLIMAX_FINAL') return `${state.year}年 CSファイナル`;
  if (state.phase === 'JAPAN_SERIES') return `${state.year}年 日本シリーズ`;

  const nextGame = state.schedule.find((g) => g.dateIndex === state.currentDateIndex);
  return nextGame
    ? `${state.year}年 ${nextGame.dateLabel}`
    : `${state.year}年 ペナント終盤`;
}

/** リーグ名ヘルパー（unused回避用 export） */
export function getLeagueChampionId(state: GameState, leagueId: LeagueId): string {
  return computeLeagueStandings(state, leagueId)[0].teamId;
}

/**
 * 本日の自球団試合（公式戦またはポストシーズン）のライブ観戦・采配セッションを生成する。
 * 対象試合がない場合は null を返す。
 */
export function createLiveUserMatchSession(
  inputState: GameState,
  manualControl: boolean,
): { session: MatchSession; game: ScheduleGame; isPostseason: boolean } | null {
  if (inputState.phase === 'OFF_SEASON' || inputState.phase === 'GAME_OVER') {
    return null;
  }

  const rng = new PRNG(inputState.seed);
  const rankMap = new Map<string, number>();
  for (const r of [
    ...computeLeagueStandings(inputState, 'CU'),
    ...computeLeagueStandings(inputState, 'PF'),
  ]) {
    rankMap.set(r.teamId, r.rank);
  }

  // 公式戦
  if (inputState.phase === 'REGULAR_SEASON') {
    const todaysGame = inputState.schedule.find(
      (g) =>
        g.dateIndex === inputState.currentDateIndex &&
        !g.played &&
        (g.homeTeamId === inputState.userTeamId || g.awayTeamId === inputState.userTeamId),
    );
    if (!todaysGame) return null;

    const homeTeam = inputState.teams[todaysGame.homeTeamId];
    const awayTeam = inputState.teams[todaysGame.awayTeamId];
    const homeStarterId = peekNextStarter(homeTeam, inputState.players);
    const awayStarterId = peekNextStarter(awayTeam, inputState.players);
    const attendance = calculateAttendance(
      homeTeam,
      rankMap.get(homeTeam.id) ?? 3,
      todaysGame.gameType === 'INTERLEAGUE',
      false,
      rng,
    );

    const session = new MatchSession({
      saveId: inputState.saveId,
      game: { ...todaysGame },
      homeTeam,
      awayTeam,
      players: inputState.players,
      rng,
      attendance,
      homeStarterId,
      awayStarterId,
      manualDefenseTeamId: manualControl ? inputState.userTeamId : null,
    });
    return { session, game: todaysGame, isPostseason: false };
  }

  // ポストシーズン（自球団が参加中の未終了シリーズ）
  const userSeries = inputState.postseason.find(
    (s) =>
      s.stage === inputState.phase &&
      !s.finished &&
      (s.higherSeedTeamId === inputState.userTeamId ||
        s.lowerSeedTeamId === inputState.userTeamId),
  );
  if (!userSeries) return null;

  const gameNumber = userSeries.higherSeedWins + userSeries.lowerSeedWins + 1;
  let homeId = userSeries.higherSeedTeamId;
  let awayId = userSeries.lowerSeedTeamId;
  if (userSeries.stage === 'JAPAN_SERIES' && gameNumber >= 3 && gameNumber <= 5) {
    homeId = userSeries.lowerSeedTeamId;
    awayId = userSeries.higherSeedTeamId;
  }

  const homeTeam = inputState.teams[homeId];
  const awayTeam = inputState.teams[awayId];
  const psGame: ScheduleGame = {
    id: `PS_${userSeries.id}_G${gameNumber}`,
    year: inputState.year,
    dateIndex: inputState.currentDateIndex,
    dateLabel:
      userSeries.stage === 'JAPAN_SERIES'
        ? `日本S 第${gameNumber}戦`
        : userSeries.stage === 'CLIMAX_FINAL'
          ? `CS-F 第${gameNumber}戦`
          : `CS-1 第${gameNumber}戦`,
    gameType: userSeries.stage,
    homeTeamId: homeId,
    awayTeamId: awayId,
    useDH: homeTeam.leagueId === 'PF',
    played: false,
    homeScore: 0,
    awayScore: 0,
    innings: 9,
    winningPitcherId: null,
    losingPitcherId: null,
    savePitcherId: null,
    attendance: 0,
  };

  const homeStarterId = peekNextStarter(homeTeam, inputState.players);
  const awayStarterId = peekNextStarter(awayTeam, inputState.players);
  const attendance = calculateAttendance(
    homeTeam,
    rankMap.get(homeTeam.id) ?? 2,
    false,
    true,
    rng,
  );

  const session = new MatchSession({
    saveId: inputState.saveId,
    game: psGame,
    homeTeam,
    awayTeam,
    players: inputState.players,
    rng,
    attendance,
    homeStarterId,
    awayStarterId,
    manualDefenseTeamId: manualControl ? inputState.userTeamId : null,
  });
  return { session, game: psGame, isPostseason: true };
}

/** 先発ローテを破壊せずに次戦先発IDを参照する */
function peekNextStarter(team: Team, players: Record<string, Player>): string {
  const validRot = team.rotation.filter((id) => {
    const p = players[id];
    return p && p.pitcher && p.rosterStatus === 'ICHI_GUN' && p.injuryDays === 0;
  });
  if (validRot.length > 0) {
    return validRot[team.rotationIndex % validRot.length];
  }
  const fallback = getTeamPlayers(team.id, players)
    .filter((p) => p.primaryPosition === 'P' && p.pitcher)
    .sort((a, b) => a.fatigue - b.fatigue);
  return fallback[0].id;
}

/**
 * ライブ観戦・采配で終了した自球団試合（box）を GameState へ確定反映し、
 * 同日の他球団試合を自動消化して1日進める。
 */
export function commitLiveUserMatch(
  inputState: GameState,
  userBox: GameBoxScore,
  postMatchSeed: number,
): SimStepResult {
  const state: GameState = structuredClone(inputState);
  const rng = new PRNG(postMatchSeed);
  const newBoxScores: GameBoxScore[] = [userBox];

  const rankMap = new Map<string, number>();
  for (const r of [
    ...computeLeagueStandings(state, 'CU'),
    ...computeLeagueStandings(state, 'PF'),
  ]) {
    rankMap.set(r.teamId, r.rank);
  }

  if (state.phase === 'REGULAR_SEASON') {
    const todaysGames = state.schedule.filter(
      (g) => g.dateIndex === state.currentDateIndex && !g.played,
    );

    if (state.currentDateIndex > 0 && state.currentDateIndex % 7 === 0) {
      for (const team of Object.values(state.teams)) {
        if (team.id === state.userTeamId && !state.config.autoRosterForUser) continue;
        autoManageTeamRoster(team, state.players);
      }
    }

    for (const game of todaysGames) {
      if (game.id === userBox.gameId) {
        // 観戦済み試合を反映
        const homeTeam = state.teams[game.homeTeamId];
        const awayTeam = state.teams[game.awayTeamId];
        // ローテインデックスを進める
        pickNextStarter(homeTeam, state.players);
        pickNextStarter(awayTeam, state.players);

        game.played = true;
        game.homeScore = userBox.homeScore;
        game.awayScore = userBox.awayScore;
        game.innings = Math.max(userBox.homeInnings.length, userBox.awayInnings.length);
        game.winningPitcherId = userBox.winningPitcherId;
        game.losingPitcherId = userBox.losingPitcherId;
        game.savePitcherId = userBox.savePitcherId;
        game.attendance = userBox.attendance;

        applyBoxScoreToPlayers(userBox, state.players, true);
        checkPostMatchAbilityGains(state, userBox, rng, (item) => pushNews(state, item));
        evaluatePlayerPotentialsAfterGame(state, userBox, rng, (item) => pushNews(state, item));
        recordHomeGameRevenue(homeTeam, userBox.attendance, state.config.gamesPerSeason);
      } else {
        const box = simulateSingleScheduleGame(state, game, rng, rankMap);
        newBoxScores.push(box);
      }
    }

    const wasDeadlineOpen = getAcquisitionDeadlineStatus(state).allowed;
    updateDailyConditions(state, rng, todaysGames[0]?.dateLabel ?? `${state.year}年`);
    state.currentDateIndex += 1;

    if (wasDeadlineOpen && !getAcquisitionDeadlineStatus(state).allowed) {
      pushNews(state, {
        year: state.year,
        dateLabel: todaysGames[0]?.dateLabel ?? '7/31',
        category: 'SYSTEM',
        title: '【補強期限終了】今季のトレード・新外国人獲得期限が終了しました',
        detail:
          state.config.gamesPerSeason === 143
            ? '7月31日をもって今季のトレードおよび新外国人・自由契約の獲得は締め切られました。'
            : '7月31日相当の補強期限（45試合消化）を過ぎたため、今季の補強は締め切られました。',
      });
    }

    const remainingRegular = state.schedule.some(
      (g) => !g.played && (g.gameType === 'REGULAR' || g.gameType === 'INTERLEAGUE'),
    );
    if (!remainingRegular) {
      enterClimaxFirst(state);
    }
  } else if (
    state.phase === 'CLIMAX_FIRST' ||
    state.phase === 'CLIMAX_FINAL' ||
    state.phase === 'JAPAN_SERIES'
  ) {
    const activeSeries = state.postseason.filter((s) => s.stage === state.phase && !s.finished);
    for (const series of activeSeries) {
      const gameNumber = series.higherSeedWins + series.lowerSeedWins + 1;
      const expectedId = `PS_${series.id}_G${gameNumber}`;

      if (expectedId === userBox.gameId) {
        const homeTeam = state.teams[userBox.homeTeamId];
        const awayTeam = state.teams[userBox.awayTeamId];
        pickNextStarter(homeTeam, state.players);
        pickNextStarter(awayTeam, state.players);

        const psGame: ScheduleGame = {
          id: userBox.gameId,
          year: state.year,
          dateIndex: state.currentDateIndex,
          dateLabel: userBox.dateLabel,
          gameType: series.stage,
          homeTeamId: userBox.homeTeamId,
          awayTeamId: userBox.awayTeamId,
          useDH: userBox.useDH,
          played: true,
          homeScore: userBox.homeScore,
          awayScore: userBox.awayScore,
          innings: Math.max(userBox.homeInnings.length, userBox.awayInnings.length),
          winningPitcherId: userBox.winningPitcherId,
          losingPitcherId: userBox.losingPitcherId,
          savePitcherId: userBox.savePitcherId,
          attendance: userBox.attendance,
        };
        state.schedule.push(psGame);
        applyBoxScoreToPlayers(userBox, state.players, false);
        recordHomeGameRevenue(homeTeam, userBox.attendance, state.config.gamesPerSeason);

        const winnerId =
          userBox.homeScore >= userBox.awayScore ? userBox.homeTeamId : userBox.awayTeamId;
        if (winnerId === series.higherSeedTeamId) series.higherSeedWins += 1;
        else series.lowerSeedWins += 1;
      } else {
        // 他リーグの同日ポストシーズン試合を自動実行
        let homeId = series.higherSeedTeamId;
        let awayId = series.lowerSeedTeamId;
        if (series.stage === 'JAPAN_SERIES' && gameNumber >= 3 && gameNumber <= 5) {
          homeId = series.lowerSeedTeamId;
          awayId = series.higherSeedTeamId;
        }
        const homeTeam = state.teams[homeId];
        const psGame: ScheduleGame = {
          id: expectedId,
          year: state.year,
          dateIndex: state.currentDateIndex,
          dateLabel:
            series.stage === 'JAPAN_SERIES'
              ? `日本S 第${gameNumber}戦`
              : series.stage === 'CLIMAX_FINAL'
                ? `CS-F 第${gameNumber}戦`
                : `CS-1 第${gameNumber}戦`,
          gameType: series.stage,
          homeTeamId: homeId,
          awayTeamId: awayId,
          useDH: homeTeam.leagueId === 'PF',
          played: false,
          homeScore: 0,
          awayScore: 0,
          innings: 9,
          winningPitcherId: null,
          losingPitcherId: null,
          savePitcherId: null,
          attendance: 0,
        };
        state.schedule.push(psGame);
        const box = simulateSingleScheduleGame(state, psGame, rng, rankMap);
        newBoxScores.push(box);

        const winnerId = box.homeScore >= box.awayScore ? homeId : awayId;
        if (winnerId === series.higherSeedTeamId) series.higherSeedWins += 1;
        else series.lowerSeedWins += 1;
      }

      if (series.higherSeedWins >= series.winsNeeded) {
        series.finished = true;
        series.winnerTeamId = series.higherSeedTeamId;
      } else if (series.lowerSeedWins >= series.winsNeeded) {
        series.finished = true;
        series.winnerTeamId = series.lowerSeedTeamId;
      }
    }

    state.currentDateIndex += 1;
    updateDailyConditions(state, rng, getCurrentDateLabel(state));

    const stillRunning = state.postseason.some((s) => s.stage === state.phase && !s.finished);
    if (!stillRunning) {
      if (state.phase === 'CLIMAX_FIRST') enterClimaxFinal(state);
      else if (state.phase === 'CLIMAX_FINAL') enterJapanSeries(state);
      else if (state.phase === 'JAPAN_SERIES') finalizeSeasonToOffseason(state);
    }
  }

  state.seed = rng.getSeed();
  return { state, newBoxScores };
}
