import type { LeagueId, Team } from './team';
import type { Player } from './player';
import type { ScheduleGame } from './match';

/** シーズン進行フェーズ */
export type SeasonPhase =
  | 'REGULAR_SEASON'
  | 'CLIMAX_FIRST'
  | 'CLIMAX_FINAL'
  | 'JAPAN_SERIES'
  | 'OFF_SEASON'
  | 'GAME_OVER';

/** ニューゲーム設定 */
export interface GameConfig {
  /** シーズン試合数（60: 短縮 / 143: スタンダード） */
  gamesPerSeason: 60 | 143;
  /** 赤字ペナルティ方針（penalty: 継続可能 / gameover: 破綻あり） */
  bankruptcyMode: 'penalty' | 'gameover';
  /** 自球団の1軍・2軍入れ替えを自動で行うか */
  autoRosterForUser: boolean;
}

/** リーグニュース */
export interface NewsItem {
  id: string;
  year: number;
  dateLabel: string;
  category: 'GAME' | 'RECORD' | 'FINANCE' | 'POSTSEASON' | 'SYSTEM';
  title: string;
  detail?: string;
}

/** ポストシーズン対戦カード状態 */
export interface PostseasonSeries {
  id: string;
  stage: 'CLIMAX_FIRST' | 'CLIMAX_FINAL' | 'JAPAN_SERIES';
  leagueId?: LeagueId;
  higherSeedTeamId: string;
  lowerSeedTeamId: string;
  winsNeeded: number;
  higherSeedWins: number;
  lowerSeedWins: number;
  finished: boolean;
  winnerTeamId: string | null;
}

/** タイトル受賞者1件分（引退・移籍後も名前と成績を保持） */
export interface AwardWinner {
  playerId: string;
  playerName: string;
  teamId: string;
  statLabel: string;
}

/** 1リーグ分の年間個人タイトル */
export interface LeagueAwards {
  leagueId: LeagueId;
  mvp: AwardWinner | null;
  rookie: AwardWinner | null;
  battingAvg: AwardWinner | null;
  homeRuns: AwardWinner | null;
  rbi: AwardWinner | null;
  hits: AwardWinner | null;
  stolenBases: AwardWinner | null;
  era: AwardWinner | null;
  wins: AwardWinner | null;
  strikeouts: AwardWinner | null;
  saves: AwardWinner | null;
  holds: AwardWinner | null;
  bestNine: Array<{ positionLabel: string; winner: AwardWinner }>;
}

/** 1シーズン全体の表彰結果 */
export interface SeasonAwards {
  year: number;
  sawamura: AwardWinner | null;
  cu: LeagueAwards;
  pf: LeagueAwards;
}

/** 殿堂入りレジェンド記録 */
export interface HallOfFameEntry {
  playerId: string;
  playerName: string;
  primaryPosition: Player['primaryPosition'];
  lastTeamId: string | null;
  inductedYear: number;
  retiredAge: number;
  careerSummary: string;
  reason: string;
  awardCount: number;
}

/** 年度別球団史・リーグ結果サマリー */
export interface SeasonHistory {
  year: number;
  cuChampionId: string;
  pfChampionId: string;
  japanSeriesChampionId: string;
  userTeamRank: number;
  userTeamWins: number;
  userTeamLosses: number;
  userTeamDraws: number;
  userTeamNetIncome: number;
  userTeamEndFunds: number;
  /** 期末ファン数（万人） */
  userTeamFanCount?: number;
  /** 平均観客動員数 */
  userTeamAvgAttendance?: number;
  /** 年間個人タイトル表彰 */
  awards?: SeasonAwards;
}

/** ドラフト候補生 */
export interface DraftProspect {
  id: string;
  origin: 'HIGH_SCHOOL' | 'UNIVERSITY' | 'INDUSTRIAL';
  nickname: string;
  scoutGrade: 'S' | 'A' | 'B' | 'C';
  player: Player;
  draftedByTeamId: string | null;
  draftRound: number | null;
}

/** 契約更改の個別ステータス */
export interface ContractOfferState {
  playerId: string;
  currentSalary: number;
  demandedSalary: number;
  resolved: boolean;
  decision?: 'RENEWED' | 'RELEASED' | 'RETIRED';
  agreedSalary?: number;
}

/** FA市場の宣言選手 */
export interface FaMarketPlayer {
  playerId: string;
  fromTeamId: string;
  rank: 'A' | 'B' | 'C';
  demandedSalary: number;
  compensationFee: number;
  signedByTeamId: string | null;
}

/** 助っ人外国人候補 */
export interface ForeignCandidate {
  id: string;
  signingFee: number;
  scoutReport: string;
  player: Player;
  signed: boolean;
}

/** パワプロ準拠：不可逆ストーブリーグ進行ステージ（FA・自由契約・外国人を完全分離） */
export type OffseasonStage =
  | 'DRAFT'
  | 'CONTRACTS'
  | 'FA'
  | 'FREE_AGENTS'
  | 'FOREIGN_PLAYERS'
  | 'WINTER_LEAGUE'
  | 'SPRING_CAMP';

/** オフシーズン・補強システムの状態（既存セーブはアクセス時に自動補完） */
export interface OffseasonState {
  year: number;
  /** 現在のストーブリーグ日程ステージ（不可逆進行） */
  stage: OffseasonStage;
  /** 終了済みステージ履歴 */
  completedStages: OffseasonStage[];
  /** 春季キャンプ突入時に発生した「入団前の急成長」イベントログ */
  preEntryGrowthEvents: string[];
  draftProspects: DraftProspect[];
  /** 現在のドラフト巡目（1〜5、完了時は0） */
  draftRound: number;
  draftCompleted: boolean;
  draftLog: string[];
  contracts: Record<string, ContractOfferState>;
  contractsCompleted: boolean;
  faMarket: FaMarketPlayer[];
  freeAgentPoolIds: string[];
  foreignCandidates: ForeignCandidate[];
}

/** ゲーム全体のルート状態 */
export interface GameState {
  saveId: string;
  schemaVersion: number;
  seed: number;
  year: number;
  currentDateIndex: number;
  maxDateIndex: number;
  phase: SeasonPhase;
  userTeamId: string;
  config: GameConfig;

  teams: Record<string, Team>;
  players: Record<string, Player>;
  schedule: ScheduleGame[];
  postseason: PostseasonSeries[];
  news: NewsItem[];
  history: SeasonHistory[];
  /** 殿堂入りレジェンド一覧（Phase 4） */
  hallOfFame?: HallOfFameEntry[];
  /** オフシーズン補強（およびシーズン中トレード・助っ人候補）データ */
  offseason?: OffseasonState;
}

/** セーブスロット一覧表示用メタ情報 */
export interface SaveMeta {
  saveId: string;
  slotName: string;
  userTeamId: string;
  userTeamName: string;
  userTeamColor: string;
  year: number;
  phase: SeasonPhase;
  gamesPerSeason: 60 | 143;
  userWins: number;
  userLosses: number;
  userFunds: number;
  updatedAt: number;
}
