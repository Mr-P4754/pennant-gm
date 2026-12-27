import type { LineupPosition } from './player';

/** リーグID（CU: セントラル・ユニオン DHなし / PF: パシフィック・フロンティア DHあり） */
export type LeagueId = 'CU' | 'PF';

/** 打順スロット */
export interface LineupSlot {
  order: number; // 1〜9
  playerId: string;
  position: LineupPosition;
}

/** 4種の球団設備レベル（各1〜5） */
export interface FacilityLevels {
  training: number;
  medical: number;
  scouting: number;
  stadium: number;
}

/** 収入内訳（万円単位） */
export interface IncomeBreakdown {
  tickets: number;
  sponsors: number;
  broadcasting: number;
  merchandise: number;
}

/** 支出内訳（万円単位） */
export interface ExpenseBreakdown {
  playerSalaries: number;
  staff: number;
  maintenance: number;
  facilityInvestment: number;
  acquisitions: number;
}

/** 球団経営データ */
export interface TeamFinance {
  /** 現在保有資金（万円単位） */
  funds: number;
  /** 平均チケット単価（円：2500〜6000） */
  ticketPrice: number;
  /** ファン数（万人単位） */
  fanCount: number;
  /** スポンサー契約ランク (1〜5) */
  sponsorRank: 1 | 2 | 3 | 4 | 5;
  yearlyIncome: IncomeBreakdown;
  yearlyExpense: ExpenseBreakdown;
  /** 当年ホーム試合累計観客動員数 */
  yearlyAttendance: number;
  yearlyHomeGames: number;
  /** 連続赤字年数 */
  consecutiveDeficitYears: number;
  /** オーナー満足度 (0〜100) */
  ownerSatisfaction: number;
  /** オーナー年間順位目標 (1〜6) */
  targetRank: number;
}

/** リリーフ投手役割設定 */
export interface RelieverRoles {
  closerId: string | null;
  setupIds: string[];
  middleIds: string[];
}

/** 球団エンティティ */
export interface Team {
  id: string;
  name: string;
  shortName: string;
  leagueId: LeagueId;
  primaryColor: string;
  secondaryColor: string;
  stadiumName: string;
  stadiumCapacity: number;
  parkFactorHR: number;
  parkFactorHit: number;
  /** 球団特性ラベル */
  traitDescription: string;

  /** DHなし用オーダー */
  lineupNoDH: LineupSlot[];
  /** DHあり用オーダー */
  lineupDH: LineupSlot[];

  /** 先発ローテーション (5〜6人) */
  rotation: string[];
  /** 次の登板予定ローテインデックス */
  rotationIndex: number;
  relieverRoles: RelieverRoles;

  facilities: FacilityLevels;
  finance: TeamFinance;
}

export function createEmptyIncome(): IncomeBreakdown {
  return {
    tickets: 0,
    sponsors: 0,
    broadcasting: 0,
    merchandise: 0,
  };
}

export function createEmptyExpense(): ExpenseBreakdown {
  return {
    playerSalaries: 0,
    staff: 0,
    maintenance: 0,
    facilityInvestment: 0,
    acquisitions: 0,
  };
}
