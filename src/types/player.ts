/** 守備ポジション */
export type Position = 'P' | 'C' | '1B' | '2B' | '3B' | 'SS' | 'LF' | 'CF' | 'RF';

/** 打席時のポジション（DH含む） */
export type LineupPosition = Position | 'DH';

/** 投打の利き手 */
export type ThrowHand = 'R' | 'L';
export type BatHand = 'R' | 'L' | 'S'; // S = 両打ち

/** 成長タイプ（パワプロ準拠5段階：超早熟〜超晩成） */
export type GrowthType = 'SUPER_EARLY' | 'EARLY' | 'NORMAL' | 'LATE' | 'SUPER_LATE';

/** パワプロペナント準拠：選手の能力タイプ（投手4種・野手6種） */
export type PitcherAbilityType = 'FASTBALL' | 'CONTROL' | 'ORTHODOX' | 'FINESSE';
export type BatterAbilityType =
  | 'BALANCE'
  | 'CONTACT'
  | 'POWER'
  | 'SPEED'
  | 'DEFENSE'
  | 'ATHLETE';
export type AbilityType = PitcherAbilityType | BatterAbilityType;

/** 潜在能力アイテムの状態 */
export type PotentialItemStatus = 'LOCKED' | 'UNLOCKED' | 'FAILED';

/** 潜在能力の解放条件種別 */
export type PotentialTriggerType =
  | 'FIRST_HIT'
  | 'FIRST_HR'
  | 'SEASON_HITS'
  | 'SEASON_HR'
  | 'SEASON_RBI'
  | 'SEASON_SB'
  | 'SEASON_PA'
  | 'SEASON_GAMES_B'
  | 'CAREER_HITS'
  | 'CAREER_HR'
  | 'FIRST_WIN'
  | 'FIRST_SAVE_HOLD'
  | 'SEASON_IP'
  | 'SEASON_SO'
  | 'SEASON_WINS'
  | 'SEASON_SAVE_HOLD'
  | 'SEASON_GAMES_P'
  | 'CAREER_SO'
  | 'CAREER_WINS';

/** 潜在能力で上昇する能力系統（クリア前から種類は可視、上昇量は開花後に開示） */
export type PotentialRewardStat =
  | 'CONTACT'
  | 'POWER'
  | 'SPEED'
  | 'ARM'
  | 'FIELDING'
  | 'CATCHING'
  | 'TRAJECTORY'
  | 'VELOCITY'
  | 'CONTROL'
  | 'STAMINA'
  | 'BREAKING';

/** パワプロ2026準拠：潜在能力アイテム（年齢/年数期限・隠れ潜在対応） */
export interface PotentialItem {
  id: string;
  label: string;
  rewardStat: PotentialRewardStat;
  /** 開花時の能力上昇量（未開花時はUI非公開） */
  rewardAmount: number;
  triggerType: PotentialTriggerType;
  /** 143試合基準の目標値（60試合制時は自動スケーリング） */
  targetValue: number;
  conditionLabel: string;
  /** 年齢制限（この年齢を超えると失敗扱い） */
  maxAge?: number;
  /** プロ年数制限（この年数を超えると失敗扱い） */
  maxProYears?: number;
  status: PotentialItemStatus;
  /** 隠れ潜在（重ねアイテム）：開花時に追加報酬または上位潜在を展開 */
  hasHiddenChain?: boolean;
  hiddenBonusStat?: PotentialRewardStat;
  hiddenBonusAmount?: number;
  /** 開花時に表示する結果サマリー */
  unlockedSummary?: string;
}

/** 個人練習方針 */
export type TrainingFocus =
  | 'BALANCED'
  | 'AUTO_WEAKNESS'
  | 'AUTO_STRENGTH'
  | 'AUTO_AVERAGE'
  | 'CONTACT'
  | 'POWER'
  | 'SPEED'
  | 'FIELDING'
  | 'SUB_POSITION'
  | 'VELOCITY'
  | 'CONTROL'
  | 'STAMINA'
  | 'BREAKING'
  | 'PITCH_LEARN'
  | 'COACH_ABILITY';

/** サブポジ・コンバート練習の指定先（外野は共通で 'OF'） */
export type TrainingTargetPosition = Exclude<Position, 'P'> | 'OF';

/** 1軍・2軍ステータス */
export type RosterStatus = 'ICHI_GUN' | 'NI_GUN';

/** 変化球種別 */
export type PitchCategory =
  | 'SLIDER'
  | 'CURVE'
  | 'FORK'
  | 'CHANGEUP'
  | 'SINKER'
  | 'CUTTER'
  | 'SCHUT';

export interface PitchEntry {
  type: PitchCategory;
  /** 変化量（1〜7） */
  level: number;
}

/** 野手基礎能力（0〜100、弾道のみ1〜4） */
export interface BatterAbilities {
  trajectory: 1 | 2 | 3 | 4;
  contact: number;
  power: number;
  speed: number;
  arm: number;
  fielding: number;
  catching: number;
}

/** 投手基礎能力 */
export interface PitcherAbilities {
  /** 球速 km/h (128〜165) */
  velocity: number;
  /** コントロール (0〜100) */
  control: number;
  /** スタミナ (0〜100) */
  stamina: number;
  /** 保有変化球（最大5球種） */
  pitches: PitchEntry[];
  /** 先発・中継ぎ・抑え適性 (0〜100) */
  starterFit: number;
  relieverFit: number;
  closerFit: number;
}

/** 打撃成績（シーズン・通算共通） */
export interface BattingStats {
  games: number;
  pa: number; // 打席
  ab: number; // 打数
  hits: number; // 安打
  doubles: number; // 二塁打
  triples: number; // 三塁打
  hr: number; // 本塁打
  rbi: number; // 打点
  runs: number; // 得点
  bb: number; // 四死球
  so: number; // 三振
  sb: number; // 盗塁
  cs: number; // 盗塁死
  sh: number; // 犠打
  sf: number; // 犠飛
  gidp: number; // 併殺打
  errors: number; // 失策
}

/** 投手成績（シーズン・通算共通） */
export interface PitchingStats {
  games: number;
  gamesStarted: number;
  wins: number;
  losses: number;
  saves: number;
  holds: number;
  /** 投球回をアウト数（1イニング=3アウト）で保持して誤差を防ぐ */
  outsPitched: number;
  hitsAllowed: number;
  hrAllowed: number;
  bbAllowed: number;
  so: number;
  runsAllowed: number;
  earnedRuns: number;
  pitchesThrown: number;
}

export interface PlayerStatsBundle {
  batting: BattingStats;
  pitching: PitchingStats;
}

/** 年度別成績レコード */
export interface YearlyStatRecord {
  year: number;
  teamId: string;
  batting: BattingStats;
  pitching: PitchingStats;
}

/** 開始時能力スナップショット（パワプロ風「成長表」比較用） */
export interface InitialAbilitySnapshot {
  recordedYear: number;
  batter: BatterAbilities;
  pitcher?: {
    velocity: number;
    control: number;
    stamina: number;
    pitches: PitchEntry[];
  };
}

/** 選手エンティティ */
export interface Player {
  id: string;
  name: string;
  teamId: string | null;
  isForeign: boolean;
  isRetired: boolean;
  uniformNumber: number;
  age: number;
  proYears: number;
  throwHand: ThrowHand;
  batHand: BatHand;
  primaryPosition: Position;
  /** 各ポジション適性 (0〜100) */
  positionFit: Partial<Record<Position, number>>;

  batter: BatterAbilities;
  pitcher?: PitcherAbilities;
  /** 入団・ゲーム開始時の初期能力（成長表比較用・既存セーブでは読込時に自動補完） */
  initialAbilities?: InitialAbilitySnapshot;

  /** 特殊能力ID（Phase 2で本格拡張） */
  specialAbilities: string[];
  /** 調子: -2(絶不調) 〜 +2(絶好調) */
  condition: -2 | -1 | 0 | 1 | 2;
  /** 疲労度 (0〜100) */
  fatigue: number;
  /** ケガ離脱残日数 (0 = 健康) */
  injuryDays: number;

  growthType: GrowthType;
  /** 能力タイプ（練習効率補正＆潜在能力の出現傾向に影響） */
  abilityType?: AbilityType;
  /** 潜在能力アイテム一覧（条件達成で開花、期限超過で失敗） */
  potentials?: PotentialItem[];
  /** 潜在能力スキーマ世代（2 = 初期ランク別5〜18個仕様） */
  potentialsVersion?: number;
  potential: number;
  trainingFocus: TrainingFocus;
  /** サブポジ／守備適性アップ練習の指定ポジション */
  trainingTargetPosition?: TrainingTargetPosition;
  /** 指定変化球の習得・強化練習の対象球種 */
  trainingTargetPitch?: PitchCategory;
  /** コーチ特能練習の習得対象特殊能力ID */
  trainingTargetAbilityId?: string;
  awakened: boolean;
  /** ウィンターリーグ参加済みフラグ（生涯1回） */
  winterLeagueDone?: boolean;

  /** 年俸（万円単位） */
  salary: number;
  contractYearsLeft: number;
  /** 人気度 (0〜100) */
  popularity: number;
  faPoints: number;

  rosterStatus: RosterStatus;
  seasonStats: PlayerStatsBundle;
  careerStats: PlayerStatsBundle;
  yearlyHistory: YearlyStatRecord[];
  /** 獲得タイトル履歴（Phase 4：年間表彰・殿堂入り審査に使用） */
  awardsHistory?: Array<{ year: number; title: string }>;
}

export function createEmptyBattingStats(): BattingStats {
  return {
    games: 0,
    pa: 0,
    ab: 0,
    hits: 0,
    doubles: 0,
    triples: 0,
    hr: 0,
    rbi: 0,
    runs: 0,
    bb: 0,
    so: 0,
    sb: 0,
    cs: 0,
    sh: 0,
    sf: 0,
    gidp: 0,
    errors: 0,
  };
}

export function createEmptyPitchingStats(): PitchingStats {
  return {
    games: 0,
    gamesStarted: 0,
    wins: 0,
    losses: 0,
    saves: 0,
    holds: 0,
    outsPitched: 0,
    hitsAllowed: 0,
    hrAllowed: 0,
    bbAllowed: 0,
    so: 0,
    runsAllowed: 0,
    earnedRuns: 0,
    pitchesThrown: 0,
  };
}

export function createEmptyStatsBundle(): PlayerStatsBundle {
  return {
    batting: createEmptyBattingStats(),
    pitching: createEmptyPitchingStats(),
  };
}
