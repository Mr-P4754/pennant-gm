import type { GameState } from '../types/game';
import type { Team } from '../types/team';
import { createEmptyExpense, createEmptyIncome } from '../types/team';
import { clamp, PRNG } from './prng';
import { computeLeagueStandings } from './standings';

/**
 * 1試合（ホーム開催）の観客動員数を算出する
 */
export function calculateAttendance(
  homeTeam: Team,
  teamRank: number,
  isInterleague: boolean,
  isPostseason: boolean,
  rng: PRNG,
): number {
  const maxCap = homeTeam.stadiumCapacity + (homeTeam.facilities.stadium - 1) * 2500;
  // ファン数基準（150万人->0.60, 260万人->0.82）
  const fanRate = clamp(0.32 + homeTeam.finance.fanCount * 0.002, 0.35, 0.88);
  // 順位ボーナス（1位 +0.12, 6位 -0.08）
  const rankBonus = (3.5 - teamRank) * 0.035;
  // チケット価格弾力性（3500円を基準）
  const priceEffect = (3500 - homeTeam.finance.ticketPrice) * 0.00008;
  const specialBonus = (isInterleague ? 0.05 : 0) + (isPostseason ? 0.25 : 0);
  const noise = rng.normal(0, 0.035);

  const occupancy = clamp(fanRate + rankBonus + priceEffect + specialBonus + noise, 0.28, 1.0);
  return Math.round(maxCap * occupancy);
}

/**
 * ホーム1試合のチケット＆グッズ収入を計上する（60試合モード時は年間収支整合のため自動スケーリング）
 */
export function recordHomeGameRevenue(
  team: Team,
  attendance: number,
  gamesPerSeason: 60 | 143,
): void {
  const scale = 143 / gamesPerSeason;
  // チケット収入（万円）：動員 × 単価(円) / 10000
  const ticketIncome = Math.round(((attendance * team.finance.ticketPrice) / 10000) * scale);
  // グッズ・飲食収入（万円）：1人あたり平均1,100円 + 球場Lv補正
  const merchPerFan = 1100 * (1 + (team.facilities.stadium - 1) * 0.1);
  const merchIncome = Math.round(((attendance * merchPerFan) / 10000) * scale);

  team.finance.yearlyIncome.tickets += ticketIncome;
  team.finance.yearlyIncome.merchandise += merchIncome;
  team.finance.funds += ticketIncome + merchIncome;
  team.finance.yearlyAttendance += attendance;
  team.finance.yearlyHomeGames += 1;
}

/**
 * 年末決算：スポンサー・放映権収入と、選手年俸・スタッフ・維持費を一括精算し、
 * 赤字ペナルティ／オーナー評価を更新する。
 */
export function settleSeasonFinances(state: GameState): {
  userNetIncome: number;
  userBankrupt: boolean;
} {
  const cuStandings = computeLeagueStandings(state, 'CU');
  const pfStandings = computeLeagueStandings(state, 'PF');
  const rankMap = new Map<string, number>();
  for (const r of [...cuStandings, ...pfStandings]) {
    rankMap.set(r.teamId, r.rank);
  }

  let userNetIncome = 0;
  let userBankrupt = false;

  for (const team of Object.values(state.teams)) {
    const rank = rankMap.get(team.id) ?? 4;
    const fin = team.finance;

    // スポンサー収入（ランク×3.5億円 + 順位目標達成ボーナス1.5億円）
    const sponsorBase = fin.sponsorRank * 35000;
    const goalBonus = rank <= fin.targetRank ? 15000 : 0;
    const sponsorIncome = sponsorBase + goalBonus;

    // 放映権収入（一律5億円 + 上位補正）
    const broadcastIncome = 50000 + (7 - rank) * 5000;

    fin.yearlyIncome.sponsors = sponsorIncome;
    fin.yearlyIncome.broadcasting = broadcastIncome;

    // 支出：年俸総額 + スタッフ費 + 設備維持費
    const rosterSalaries = Object.values(state.players)
      .filter((p) => p.teamId === team.id && !p.isRetired)
      .reduce((sum, p) => sum + p.salary, 0);
    const staffCost = 45000; // 4.5億円
    const facilitySum =
      team.facilities.training +
      team.facilities.medical +
      team.facilities.scouting +
      team.facilities.stadium;
    const maintenanceCost = 35000 + facilitySum * 6000;

    fin.yearlyExpense.playerSalaries = rosterSalaries;
    fin.yearlyExpense.staff = staffCost;
    fin.yearlyExpense.maintenance = maintenanceCost;

    // まだ資金に反映していない年末収支を計上（チケット・グッズは試合ごとに加算済み）
    const yearEndDelta =
      sponsorIncome + broadcastIncome - (rosterSalaries + staffCost + maintenanceCost);
    fin.funds += yearEndDelta;

    const totalIncome =
      fin.yearlyIncome.tickets +
      fin.yearlyIncome.merchandise +
      fin.yearlyIncome.sponsors +
      fin.yearlyIncome.broadcasting;
    const totalExpense =
      fin.yearlyExpense.playerSalaries +
      fin.yearlyExpense.staff +
      fin.yearlyExpense.maintenance +
      fin.yearlyExpense.facilityInvestment +
      fin.yearlyExpense.acquisitions;

    const netIncome = totalIncome - totalExpense;
    if (team.id === state.userTeamId) {
      userNetIncome = netIncome;
    }

    // ファン数増減（Aクラス入りで増加、最下位付近で微減）
    const fanDelta = Math.round((3.5 - rank) * 4 + (team.facilities.stadium - 1) * 2);
    fin.fanCount = clamp(fin.fanCount + fanDelta, 60, 450);

    // オーナー満足度＆連続赤字カウンタ更新
    if (fin.funds < 0 || netIncome < 0) {
      fin.consecutiveDeficitYears = fin.funds < 0 ? fin.consecutiveDeficitYears + 1 : 0;
    } else {
      fin.consecutiveDeficitYears = 0;
    }

    const rankSatisfaction = rank <= fin.targetRank ? 10 : -8;
    const financeSatisfaction = netIncome >= 0 ? 5 : -10;
    fin.ownerSatisfaction = clamp(
      fin.ownerSatisfaction + rankSatisfaction + financeSatisfaction,
      10,
      100,
    );

    if (
      team.id === state.userTeamId &&
      state.config.bankruptcyMode === 'gameover' &&
      (fin.consecutiveDeficitYears >= 2 || fin.funds < -100000)
    ) {
      userBankrupt = true;
    }
  }

  return { userNetIncome, userBankrupt };
}

/** 翌シーズン向けに年間収支カウンタをリセット */
export function resetYearlyFinanceCounters(team: Team, playersSalaryTotal: number): void {
  team.finance.yearlyIncome = createEmptyIncome();
  team.finance.yearlyExpense = {
    ...createEmptyExpense(),
    playerSalaries: playersSalaryTotal,
  };
  team.finance.yearlyAttendance = 0;
  team.finance.yearlyHomeGames = 0;
}

/** 資金不足（赤字ペナルティ中）かどうか */
export function isInDeficitPenalty(team: Team): boolean {
  return team.finance.funds < 0;
}
