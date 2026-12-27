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
