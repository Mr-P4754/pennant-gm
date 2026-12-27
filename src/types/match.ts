import type { LineupPosition } from './player';

/** 試合種別 */
export type GameType =
  | 'REGULAR'
  | 'INTERLEAGUE'
  | 'CLIMAX_FIRST'
  | 'CLIMAX_FINAL'
  | 'JAPAN_SERIES';

/** 日程テーブル上の軽量試合サマリー */
export interface ScheduleGame {
  id: string;
  year: number;
  /** シーズン開始日からの経過日数インデックス（0始まり） */
  dateIndex: number;
  /** 表示用日付文字列（例: "4/12"） */
  dateLabel: string;
  gameType: GameType;
  homeTeamId: string;
  awayTeamId: string;
  useDH: boolean;
  played: boolean;
  homeScore: number;
  awayScore: number;
  innings: number;
  winningPitcherId: string | null;
  losingPitcherId: string | null;
  savePitcherId: string | null;
  attendance: number;
}

/** 1試合における打者ボックススコア行 */
export interface BatterBoxLine {
  playerId: string;
  playerName: string;
  order: number;
  position: LineupPosition;
  ab: number;
  runs: number;
  hits: number;
  doubles: number;
  triples: number;
  hr: number;
  rbi: number;
  bb: number;
  so: number;
  sb: number;
}

/** 1試合における投手ボックススコア行 */
export interface PitcherBoxLine {
  playerId: string;
  playerName: string;
  outsPitched: number;
  hitsAllowed: number;
  hrAllowed: number;
  bbAllowed: number;
  so: number;
  runsAllowed: number;
  earnedRuns: number;
  pitchesThrown: number;
  decision?: 'W' | 'L' | 'S' | 'H';
}

/** 1打席ごとの実況ログイベント（Phase 2観戦画面でもそのまま活用） */
export interface PlayByPlayEvent {
  inning: number;
  half: 'TOP' | 'BOTTOM';
  outsBefore: number;
  batterId: string;
  batterName: string;
  pitcherId: string;
  pitcherName: string;
  resultType:
    | 'SO'
    | 'BB'
    | 'SINGLE'
    | 'DOUBLE'
    | 'TRIPLE'
    | 'HR'
    | 'GROUND_OUT'
    | 'FLY_OUT'
    | 'GIDP'
    | 'SAC_FLY'
    | 'SAC_BUNT'
    | 'SQUEEZE_SUCCESS'
    | 'SQUEEZE_FAIL'
    | 'ERROR'
    | 'STEAL_SUCCESS'
    | 'STEAL_CAUGHT'
    | 'SUBSTITUTION';
  runsScored: number;
  rbi: number;
  homeScoreAfter: number;
  awayScoreAfter: number;
  description: string;
}

/** 詳細ボックススコア（IndexedDB gameLogs テーブルに分離保存） */
export interface GameBoxScore {
  /** IndexedDB 主キー: `${saveId}:${gameId}` */
  id: string;
  saveId: string;
  gameId: string;
  year: number;
  dateIndex: number;
  dateLabel: string;
  gameType: GameType;
  homeTeamId: string;
  awayTeamId: string;
  stadiumName: string;
  attendance: number;
  useDH: boolean;
  homeScore: number;
  awayScore: number;
  homeInnings: number[];
  awayInnings: number[];
  homeHits: number;
  awayHits: number;
  homeErrors: number;
  awayErrors: number;
  homeBatters: BatterBoxLine[];
  awayBatters: BatterBoxLine[];
  homePitchers: PitcherBoxLine[];
  awayPitchers: PitcherBoxLine[];
  winningPitcherId: string | null;
  losingPitcherId: string | null;
  savePitcherId: string | null;
  highlights: string[];
}

/** 試合中采配コマンド */
export type ManagerCommand =
  | { type: 'AUTO' }
  | { type: 'SWING'; mode: 'NORMAL' | 'POWER' | 'CONTACT' }
  | { type: 'BUNT' }
  | { type: 'SQUEEZE' }
  | { type: 'STEAL' }
  | { type: 'INTENTIONAL_WALK' }
  | { type: 'INFIELD_IN' }
  | { type: 'PINCH_HIT'; benchPlayerId: string }
  | { type: 'PINCH_RUN'; base: 1 | 2 | 3; benchPlayerId: string }
  | { type: 'CHANGE_PITCHER'; bullpenPlayerId: string };

/** 観戦・采配画面へ描画するための試合ライブスナップショット */
export interface MatchLiveSnapshot {
  gameId: string;
  dateLabel: string;
  stadiumName: string;
  attendance: number;
  inning: number;
  half: 'TOP' | 'BOTTOM';
  outs: number;
  finished: boolean;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
  homeInnings: number[];
  awayInnings: number[];
  homeHits: number;
  awayHits: number;
  homeErrors: number;
  awayErrors: number;
  bases: [
    { playerId: string; name: string } | null,
    { playerId: string; name: string } | null,
    { playerId: string; name: string } | null,
  ];
  currentBatterId: string;
  currentBatterOrder: number;
  currentBatterBox: BatterBoxLine | null;
  currentPitcherId: string;
  currentPitcherPitches: number;
  currentPitcherBox: PitcherBoxLine | null;
  offenseTeamId: string;
  defenseTeamId: string;
  /** 利用可能な控え野手（現在攻撃中のチーム） */
  availableBenchBatterIds: string[];
  /** 利用可能なリリーフ投手（現在守備中のチーム） */
  availableBullpenPitcherIds: string[];
  /** 実況ログ（最新が末尾） */
  events: PlayByPlayEvent[];
  highlights: string[];
}
