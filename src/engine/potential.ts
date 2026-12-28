import type { GameState, NewsItem } from '../types/game';
import type { GameBoxScore } from '../types/match';
import type {
  AbilityType,
  BatterAbilityType,
  PitcherAbilityType,
  Player,
  PotentialItem,
  PotentialRewardStat,
  PotentialTriggerType,
  TrainingFocus,
} from '../types/player';
import { clamp, PRNG } from './prng';
import { calcPlayerOverall, PITCH_LABELS, toRank, type AbilityRank } from './rank';

/** 潜在能力スキーマ世代（2 = 初期ランク別 最低最大18〜D基準9〜最高最大5、±2変動） */
export const CURRENT_POTENTIALS_VERSION = 2;

export interface AbilityTypeMeta {
  id: AbilityType;
  label: string;
  shortLabel: string;
  role: 'PITCHER' | 'BATTER';
  summary: string;
  badgeClass: string;
}

/** パワプロペナント準拠の能力タイプ定義（投手4種・野手6種） */
export const ABILITY_TYPE_META: Record<AbilityType, AbilityTypeMeta> = {
  FASTBALL: {
    id: 'FASTBALL',
    label: '速球派',
    shortLabel: '速球派',
    role: 'PITCHER',
    summary: '球速が伸びやすく、奪三振・球速系の潜在が出やすい',
    badgeClass: 'border-rose-400/60 bg-rose-500/20 text-rose-200',
  },
  CONTROL: {
    id: 'CONTROL',
    label: '技巧派',
    shortLabel: '技巧派',
    role: 'PITCHER',
    summary: '制球・変化球が伸びやすく、制球・変化球系の潜在が出やすい',
    badgeClass: 'border-sky-400/60 bg-sky-500/20 text-sky-200',
  },
  ORTHODOX: {
    id: 'ORTHODOX',
    label: '本格派',
    shortLabel: '本格派',
    role: 'PITCHER',
    summary: 'スタミナを中心にバランスよく伸びる先発向きタイプ',
    badgeClass: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
  },
  FINESSE: {
    id: 'FINESSE',
    label: '軟投派',
    shortLabel: '軟投派',
    role: 'PITCHER',
    summary: '変化球と制球が伸びやすく、球速は伸びにくい技巧型',
    badgeClass: 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200',
  },
  BALANCE: {
    id: 'BALANCE',
    label: 'バランス型',
    shortLabel: 'バランス',
    role: 'BATTER',
    summary: '全能力を偏りなく伸ばせる万能型',
    badgeClass: 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200',
  },
  CONTACT: {
    id: 'CONTACT',
    label: 'ミート型',
    shortLabel: 'ミート型',
    role: 'BATTER',
    summary: 'ミートが伸びやすく、安打系の潜在が出やすい',
    badgeClass: 'border-sky-400/60 bg-sky-500/20 text-sky-200',
  },
  POWER: {
    id: 'POWER',
    label: 'パワー型',
    shortLabel: 'パワー型',
    role: 'BATTER',
    summary: 'パワーが伸びやすく、本塁打・長打系の潜在が出やすい',
    badgeClass: 'border-rose-400/60 bg-rose-500/20 text-rose-200',
  },
  SPEED: {
    id: 'SPEED',
    label: 'スピード型',
    shortLabel: 'スピード',
    role: 'BATTER',
    summary: '走力・守備が伸びやすく、盗塁・安打系の潜在が出やすい',
    badgeClass: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
  },
  DEFENSE: {
    id: 'DEFENSE',
    label: '守備型',
    shortLabel: '守備型',
    role: 'BATTER',
    summary: '守備・捕球・サブポジが伸びやすく、守備系の潜在が出やすい',
    badgeClass: 'border-teal-400/60 bg-teal-500/20 text-teal-200',
  },
  ATHLETE: {
    id: 'ATHLETE',
    label: 'アスリート型',
    shortLabel: 'アスリート',
    role: 'BATTER',
    summary: '走力・肩力・パワーが伸びやすく、安打・身体系の潜在が出やすい',
    badgeClass: 'border-violet-400/60 bg-violet-500/20 text-violet-200',
  },
};

export const POTENTIAL_STAT_LABELS: Record<PotentialRewardStat, string> = {
  CONTACT: 'ミート',
  POWER: 'パワー',
  SPEED: '走力',
  ARM: '肩力',
  FIELDING: '守備力',
  CATCHING: '捕球',
  TRAJECTORY: '弾道',
  VELOCITY: '球速',
  CONTROL: '制球力',
  STAMINA: 'スタミナ',
  BREAKING: '変化球',
};

/**
 * 初期総合ランク別の潜在能力基準個数＆上限（±2のランダム増減あり）
 * - 最高(S): 基準3 (±2 -> 1〜5、最大5個)
 * - D: 基準9 (±2 -> 7〜11個)
 * - 最低(G): 基準16 (±2 -> 14〜18、最大18個)
 */
export const POTENTIAL_COUNT_BY_RANK: Record<
  AbilityRank,
  { base: number; min: number; max: number }
> = {
  S: { base: 3, min: 1, max: 5 },
  A: { base: 5, min: 3, max: 7 },
  B: { base: 6, min: 4, max: 8 },
  C: { base: 7, min: 5, max: 9 },
  D: { base: 9, min: 7, max: 11 },
  E: { base: 11, min: 9, max: 13 },
  F: { base: 14, min: 12, max: 16 },
  G: { base: 16, min: 14, max: 18 },
};

/** 初期総合ランクから潜在能力の目標個数を算出（同ランクでも±2の増減） */
export function rollPotentialCountForRank(rank: AbilityRank, rng: PRNG): number {
  const cfg = POTENTIAL_COUNT_BY_RANK[rank];
  const jitter = rng.int(-2, 2);
  return clamp(cfg.base + jitter, cfg.min, cfg.max);
}

/** 選手の現在能力傾向から最適な能力タイプを判定 */
export function assignAbilityType(player: Player, rng: PRNG): AbilityType {
  if (player.primaryPosition === 'P' && player.pitcher) {
    const p = player.pitcher;
    const totalBreak = p.pitches.reduce((s, x) => s + x.level, 0);
    if (p.velocity >= 150 && p.velocity - 138 >= p.control / 6) {
      return rng.chance(0.75) ? 'FASTBALL' : 'ORTHODOX';
    }
    if (p.stamina >= 68 && p.starterFit >= 70) {
      return rng.chance(0.65) ? 'ORTHODOX' : 'CONTROL';
    }
    if (p.velocity <= 143 && totalBreak >= 6) {
      return rng.chance(0.7) ? 'FINESSE' : 'CONTROL';
    }
    const pool: PitcherAbilityType[] = ['FASTBALL', 'CONTROL', 'ORTHODOX', 'FINESSE'];
    return rng.pick(pool);
  }

  const b = player.batter;
  if (b.power >= b.contact + 7 && b.power >= b.speed + 5) return 'POWER';
  if (b.contact >= b.power + 6 && b.contact >= b.speed) return 'CONTACT';
  if (b.speed >= b.power + 7 && b.speed >= 62) return rng.chance(0.72) ? 'SPEED' : 'ATHLETE';
  if (b.fielding >= b.power + 6 && b.fielding >= b.contact + 4) return 'DEFENSE';
  if (b.speed >= 58 && b.arm >= 58 && b.power >= 55) return rng.chance(0.55) ? 'ATHLETE' : 'BALANCE';

  const pool: BatterAbilityType[] = ['BALANCE', 'CONTACT', 'POWER', 'SPEED', 'DEFENSE', 'ATHLETE'];
  return rng.pick(pool);
}

/** 能力タイプに応じた練習方針別の成長効率倍率を返す */
export function getAbilityTypeTrainingMultiplier(
  player: Pick<Player, 'abilityType' | 'primaryPosition'>,
  focus: TrainingFocus,
): number {
  const type = player.abilityType;
  if (!type) return 1.0;

  if (player.primaryPosition === 'P') {
    switch (type) {
      case 'FASTBALL':
        if (focus === 'VELOCITY') return 1.25;
        if (focus === 'CONTROL') return 0.92;
        if (focus === 'STAMINA') return 0.95;
        if (focus === 'BREAKING' || focus === 'PITCH_LEARN') return 0.95;
        return 1.0;
      case 'CONTROL':
        if (focus === 'CONTROL') return 1.22;
        if (focus === 'BREAKING' || focus === 'PITCH_LEARN') return 1.15;
        if (focus === 'VELOCITY') return 0.85;
        return 1.0;
      case 'ORTHODOX':
        if (focus === 'STAMINA') return 1.22;
        if (focus === 'VELOCITY' || focus === 'CONTROL' || focus === 'BREAKING' || focus === 'PITCH_LEARN') {
          return 1.08;
        }
        return 1.06;
      case 'FINESSE':
        if (focus === 'BREAKING' || focus === 'PITCH_LEARN') return 1.25;
        if (focus === 'CONTROL') return 1.15;
        if (focus === 'VELOCITY') return 0.78;
        return 0.98;
      default:
        return 1.0;
    }
  }

  switch (type) {
    case 'BALANCE':
      return 1.05;
    case 'CONTACT':
      if (focus === 'CONTACT') return 1.25;
      if (focus === 'POWER') return 0.9;
      return 1.0;
    case 'POWER':
      if (focus === 'POWER') return 1.25;
      if (focus === 'SPEED') return 0.88;
      return 1.0;
    case 'SPEED':
      if (focus === 'SPEED') return 1.25;
      if (focus === 'FIELDING') return 1.1;
      if (focus === 'POWER') return 0.88;
      return 1.0;
    case 'DEFENSE':
      if (focus === 'FIELDING' || focus === 'SUB_POSITION') return 1.25;
      if (focus === 'POWER') return 0.88;
      return 1.0;
    case 'ATHLETE':
      if (focus === 'SPEED' || focus === 'POWER') return 1.16;
      if (focus === 'FIELDING') return 1.08;
      if (focus === 'CONTACT') return 0.92;
      return 1.03;
    default:
      return 1.0;
  }
}

interface PotentialBlueprint {
  label: string;
  rewardStat: PotentialRewardStat;
  minAmount: number;
  maxAmount: number;
  triggerType: PotentialTriggerType;
  targetValue: number;
  conditionLabel: string;
  ageLimitOffset?: number;
  /** この能力タイプと相性が良い（優先出現） */
  preferredTypes?: AbilityType[];
}

/** 投手用 潜在能力マスタープール（22種：最大18個選出に十分対応・1個あたり+1〜+3の適正幅） */
const PITCHER_POTENTIAL_POOL: PotentialBlueprint[] = [
  { label: '初勝利の記憶', rewardStat: 'VELOCITY', minAmount: 1, maxAmount: 1, triggerType: 'FIRST_WIN', targetValue: 1, conditionLabel: 'プロ初勝利', ageLimitOffset: 6, preferredTypes: ['FASTBALL', 'ORTHODOX'] },
  { label: '初ホールド/S', rewardStat: 'CONTROL', minAmount: 1, maxAmount: 3, triggerType: 'FIRST_SAVE_HOLD', targetValue: 1, conditionLabel: '初S/H', ageLimitOffset: 6, preferredTypes: ['FASTBALL', 'CONTROL', 'FINESSE'] },
  { label: '1軍マウンド経験', rewardStat: 'CONTROL', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_GAMES_P', targetValue: 10, conditionLabel: '年10登板', ageLimitOffset: 5 },
  { label: 'ブルペン定着', rewardStat: 'STAMINA', minAmount: 1, maxAmount: 3, triggerType: 'SEASON_GAMES_P', targetValue: 25, conditionLabel: '年25登板', ageLimitOffset: 6, preferredTypes: ['FINESSE', 'CONTROL'] },
  { label: '鉄腕リリーフ', rewardStat: 'VELOCITY', minAmount: 1, maxAmount: 1, triggerType: 'SEASON_GAMES_P', targetValue: 42, conditionLabel: '年42登板', ageLimitOffset: 7, preferredTypes: ['FASTBALL'] },
  { label: '制球の芽', rewardStat: 'CONTROL', minAmount: 1, maxAmount: 3, triggerType: 'SEASON_IP', targetValue: 30, conditionLabel: '年30投球回', ageLimitOffset: 5, preferredTypes: ['CONTROL', 'FINESSE'] },
  { label: 'ローテの柱', rewardStat: 'STAMINA', minAmount: 2, maxAmount: 3, triggerType: 'SEASON_IP', targetValue: 70, conditionLabel: '年70投球回', ageLimitOffset: 6, preferredTypes: ['ORTHODOX'] },
  { label: 'イニングイーター', rewardStat: 'STAMINA', minAmount: 2, maxAmount: 4, triggerType: 'SEASON_IP', targetValue: 115, conditionLabel: '年115投球回', ageLimitOffset: 7, preferredTypes: ['ORTHODOX'] },
  { label: '完投型エース', rewardStat: 'CONTROL', minAmount: 2, maxAmount: 4, triggerType: 'SEASON_IP', targetValue: 150, conditionLabel: '年150投球回', ageLimitOffset: 8, preferredTypes: ['ORTHODOX', 'CONTROL'] },
  { label: '空振りの感覚', rewardStat: 'BREAKING', minAmount: 1, maxAmount: 1, triggerType: 'SEASON_SO', targetValue: 35, conditionLabel: '年35奪三振', ageLimitOffset: 5, preferredTypes: ['FINESSE', 'CONTROL'] },
  { label: '奪三振の武器', rewardStat: 'VELOCITY', minAmount: 1, maxAmount: 1, triggerType: 'SEASON_SO', targetValue: 75, conditionLabel: '年75奪三振', ageLimitOffset: 6, preferredTypes: ['FASTBALL'] },
  { label: 'ドクターKへの道', rewardStat: 'VELOCITY', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_SO', targetValue: 120, conditionLabel: '年120奪三振', ageLimitOffset: 8, preferredTypes: ['FASTBALL', 'ORTHODOX'] },
  { label: '魔球の閃き', rewardStat: 'BREAKING', minAmount: 1, maxAmount: 1, triggerType: 'SEASON_SO', targetValue: 155, conditionLabel: '年155奪三振', ageLimitOffset: 9, preferredTypes: ['CONTROL', 'FINESSE'] },
  { label: '白星の味', rewardStat: 'CONTROL', minAmount: 1, maxAmount: 3, triggerType: 'SEASON_WINS', targetValue: 3, conditionLabel: '年3勝', ageLimitOffset: 6 },
  { label: '勝ち運の芽', rewardStat: 'STAMINA', minAmount: 2, maxAmount: 3, triggerType: 'SEASON_WINS', targetValue: 7, conditionLabel: '年7勝', ageLimitOffset: 7, preferredTypes: ['ORTHODOX'] },
  { label: '2桁勝利の貫禄', rewardStat: 'VELOCITY', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_WINS', targetValue: 10, conditionLabel: '年10勝', ageLimitOffset: 8, preferredTypes: ['ORTHODOX', 'FASTBALL'] },
  { label: '勝利の方程式', rewardStat: 'BREAKING', minAmount: 1, maxAmount: 1, triggerType: 'SEASON_SAVE_HOLD', targetValue: 10, conditionLabel: '年10S/H', ageLimitOffset: 6, preferredTypes: ['FINESSE', 'CONTROL'] },
  { label: '守護神の器', rewardStat: 'CONTROL', minAmount: 2, maxAmount: 4, triggerType: 'SEASON_SAVE_HOLD', targetValue: 22, conditionLabel: '年22S/H', ageLimitOffset: 8, preferredTypes: ['FASTBALL', 'CONTROL'] },
  { label: '通算100K達成', rewardStat: 'BREAKING', minAmount: 1, maxAmount: 1, triggerType: 'CAREER_SO', targetValue: 100, conditionLabel: '通算100奪三振', ageLimitOffset: 7, preferredTypes: ['FASTBALL', 'FINESSE'] },
  { label: '通算300K達成', rewardStat: 'VELOCITY', minAmount: 1, maxAmount: 1, triggerType: 'CAREER_SO', targetValue: 300, conditionLabel: '通算300奪三振', ageLimitOffset: 9 },
  { label: '通算15勝達成', rewardStat: 'STAMINA', minAmount: 2, maxAmount: 3, triggerType: 'CAREER_WINS', targetValue: 15, conditionLabel: '通算15勝', ageLimitOffset: 8, preferredTypes: ['ORTHODOX'] },
  { label: '通算40勝達成', rewardStat: 'CONTROL', minAmount: 2, maxAmount: 4, triggerType: 'CAREER_WINS', targetValue: 40, conditionLabel: '通算40勝', ageLimitOffset: 10 },
];

/** 野手用 潜在能力マスタープール（24種：最大18個選出に十分対応・1個あたり+1〜+3の適正幅） */
const BATTER_POTENTIAL_POOL: PotentialBlueprint[] = [
  { label: 'プロ初安打の自信', rewardStat: 'CONTACT', minAmount: 1, maxAmount: 2, triggerType: 'FIRST_HIT', targetValue: 1, conditionLabel: 'プロ初安打', ageLimitOffset: 5, preferredTypes: ['CONTACT', 'BALANCE', 'ATHLETE', 'SPEED'] },
  { label: '初アーチの感触', rewardStat: 'POWER', minAmount: 1, maxAmount: 2, triggerType: 'FIRST_HR', targetValue: 1, conditionLabel: 'プロ初本塁打', ageLimitOffset: 6, preferredTypes: ['POWER', 'ATHLETE'] },
  { label: '1軍デビュー定着', rewardStat: 'FIELDING', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_GAMES_B', targetValue: 30, conditionLabel: '年30試合出場', ageLimitOffset: 5, preferredTypes: ['DEFENSE', 'BALANCE'] },
  { label: '準レギュラーの風格', rewardStat: 'CATCHING', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_GAMES_B', targetValue: 75, conditionLabel: '年75試合出場', ageLimitOffset: 6, preferredTypes: ['DEFENSE'] },
  { label: '不動のレギュラー', rewardStat: 'ARM', minAmount: 1, maxAmount: 3, triggerType: 'SEASON_GAMES_B', targetValue: 115, conditionLabel: '年115試合出場', ageLimitOffset: 8, preferredTypes: ['DEFENSE', 'ATHLETE'] },
  { label: '打席での余裕', rewardStat: 'CONTACT', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_PA', targetValue: 100, conditionLabel: '年100打席', ageLimitOffset: 5, preferredTypes: ['CONTACT', 'BALANCE'] },
  { label: '中軸への足掛かり', rewardStat: 'POWER', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_PA', targetValue: 220, conditionLabel: '年220打席', ageLimitOffset: 6, preferredTypes: ['POWER', 'BALANCE'] },
  { label: '規定打席への挑戦', rewardStat: 'FIELDING', minAmount: 1, maxAmount: 3, triggerType: 'SEASON_PA', targetValue: 350, conditionLabel: '年350打席', ageLimitOffset: 7, preferredTypes: ['DEFENSE', 'BALANCE'] },
  { label: '主力打者の貫禄', rewardStat: 'CATCHING', minAmount: 1, maxAmount: 3, triggerType: 'SEASON_PA', targetValue: 460, conditionLabel: '年460打席', ageLimitOffset: 8 },
  { label: 'ヒット量産の芽', rewardStat: 'CONTACT', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_HITS', targetValue: 35, conditionLabel: '年35安打', ageLimitOffset: 5, preferredTypes: ['CONTACT', 'ATHLETE', 'SPEED'] },
  { label: '巧打の開花', rewardStat: 'CONTACT', minAmount: 1, maxAmount: 3, triggerType: 'SEASON_HITS', targetValue: 75, conditionLabel: '年75安打', ageLimitOffset: 6, preferredTypes: ['CONTACT', 'ATHLETE'] },
  { label: '100安打打者', rewardStat: 'SPEED', minAmount: 1, maxAmount: 3, triggerType: 'SEASON_HITS', targetValue: 105, conditionLabel: '年105安打', ageLimitOffset: 7, preferredTypes: ['CONTACT', 'SPEED', 'ATHLETE'] },
  { label: '安打製造機への道', rewardStat: 'CONTACT', minAmount: 2, maxAmount: 3, triggerType: 'SEASON_HITS', targetValue: 140, conditionLabel: '年140安打', ageLimitOffset: 9, preferredTypes: ['CONTACT'] },
  { label: '長打力の芽生え', rewardStat: 'POWER', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_HR', targetValue: 5, conditionLabel: '年5本塁打', ageLimitOffset: 6, preferredTypes: ['POWER', 'ATHLETE'] },
  { label: '2桁アーチ達成', rewardStat: 'POWER', minAmount: 1, maxAmount: 3, triggerType: 'SEASON_HR', targetValue: 10, conditionLabel: '年10本塁打', ageLimitOffset: 7, preferredTypes: ['POWER'] },
  { label: 'スラッガーの軌道', rewardStat: 'TRAJECTORY', minAmount: 1, maxAmount: 1, triggerType: 'SEASON_HR', targetValue: 18, conditionLabel: '年18本塁打', ageLimitOffset: 8, preferredTypes: ['POWER'] },
  { label: '和製大砲の覚醒', rewardStat: 'POWER', minAmount: 2, maxAmount: 4, triggerType: 'SEASON_HR', targetValue: 26, conditionLabel: '年26本塁打', ageLimitOffset: 9, preferredTypes: ['POWER'] },
  { label: 'チャンスの鬼', rewardStat: 'CONTACT', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_RBI', targetValue: 30, conditionLabel: '年30打点', ageLimitOffset: 6, preferredTypes: ['BALANCE', 'POWER'] },
  { label: 'ポイントゲッター', rewardStat: 'POWER', minAmount: 2, maxAmount: 3, triggerType: 'SEASON_RBI', targetValue: 65, conditionLabel: '年65打点', ageLimitOffset: 8, preferredTypes: ['POWER', 'BALANCE'] },
  { label: '韋駄天の閃き', rewardStat: 'SPEED', minAmount: 1, maxAmount: 3, triggerType: 'SEASON_SB', targetValue: 5, conditionLabel: '年5盗塁', ageLimitOffset: 5, preferredTypes: ['SPEED', 'ATHLETE'] },
  { label: '盗塁王の素質', rewardStat: 'SPEED', minAmount: 2, maxAmount: 3, triggerType: 'SEASON_SB', targetValue: 14, conditionLabel: '年14盗塁', ageLimitOffset: 7, preferredTypes: ['SPEED', 'ATHLETE'] },
  { label: '強肩強打のバネ', rewardStat: 'ARM', minAmount: 1, maxAmount: 3, triggerType: 'CAREER_HITS', targetValue: 100, conditionLabel: '通算100安打', ageLimitOffset: 7, preferredTypes: ['ATHLETE', 'DEFENSE'] },
  { label: '鉄壁グラブの誇り', rewardStat: 'FIELDING', minAmount: 2, maxAmount: 3, triggerType: 'CAREER_HITS', targetValue: 300, conditionLabel: '通算300安打', ageLimitOffset: 9, preferredTypes: ['DEFENSE', 'CONTACT'] },
  { label: '通算30本塁打', rewardStat: 'POWER', minAmount: 2, maxAmount: 3, triggerType: 'CAREER_HR', targetValue: 30, conditionLabel: '通算30本塁打', ageLimitOffset: 9, preferredTypes: ['POWER', 'ATHLETE'] },
];

/**
 * 選手の初期総合ランク・能力タイプに応じて潜在能力アイテムを生成する
 * - 初期ランクD：基準9個（±2）
 * - 初期ランク最低(G)：最大18個（14〜18個）
 * - 初期ランク最高(S)：最大5個（1〜5個）
 */
export function generateInitialPotentials(
  player: Player,
  rng: PRNG,
  options?: { isRookie?: boolean; forceCount?: number },
): PotentialItem[] {
  const isRookie = Boolean(options?.isRookie);
  const type = player.abilityType ?? assignAbilityType(player, rng);
  player.abilityType = type;

  const initOvr = calcPlayerOverall(player);
  const rank = toRank(initOvr);
  const desiredCount = options?.forceCount ?? rollPotentialCountForRank(rank, rng);
  if (desiredCount <= 0) return [];

  const pool = player.primaryPosition === 'P' ? PITCHER_POTENTIAL_POOL : BATTER_POTENTIAL_POOL;

  // 既にプロ通算成績がある選手は「初〇〇」系を除外（ただし個数が足りなければ通算系で補う）
  const available = pool.filter((bp) => {
    if (bp.triggerType === 'FIRST_HIT' && player.careerStats.batting.hits > 0) return false;
    if (bp.triggerType === 'FIRST_HR' && player.careerStats.batting.hr > 0) return false;
    if (bp.triggerType === 'FIRST_WIN' && player.careerStats.pitching.wins > 0) return false;
    if (
      bp.triggerType === 'FIRST_SAVE_HOLD' &&
      player.careerStats.pitching.saves + player.careerStats.pitching.holds > 0
    ) {
      return false;
    }
    return true;
  });

  // 能力タイプと相性の良い潜在を優先して上位へ並べ、残りはシャッフル
  const preferred = rng.shuffle(
    available.filter((bp) => bp.preferredTypes?.includes(type)),
  );
  const others = rng.shuffle(
    available.filter((bp) => !bp.preferredTypes?.includes(type)),
  );
  const ordered = [...preferred, ...others];
  const picked = ordered.slice(0, Math.min(desiredCount, ordered.length));

  const hiddenBonusPool: PotentialRewardStat[] =
    player.primaryPosition === 'P'
      ? ['VELOCITY', 'CONTROL', 'STAMINA', 'BREAKING']
      : ['CONTACT', 'POWER', 'SPEED', 'FIELDING', 'ARM', 'CATCHING'];

  return picked.map((bp, idx) => {
    const rewardAmount = rng.int(bp.minAmount, bp.maxAmount);
    const maxAge = bp.ageLimitOffset
      ? clamp(player.age + bp.ageLimitOffset, Math.max(24, player.age + 2), 36)
      : undefined;
    const maxProYears =
      isRookie && idx < 4 ? clamp(rng.int(4, 8), 4, 9) : undefined;
    // パワプロ2026準拠：「隠れ潜在（重ねアイテム）」を約18%で付与
    const hasHiddenChain = rng.chance(player.potential >= 80 ? 0.24 : 0.16);
    const hiddenBonusStat = hasHiddenChain ? rng.pick(hiddenBonusPool) : undefined;
    const hiddenBonusAmount = hasHiddenChain
      ? hiddenBonusStat === 'BREAKING'
        ? 1
        : hiddenBonusStat === 'VELOCITY'
          ? 1
          : rng.int(1, 2)
      : undefined;

    return {
      id: `POT_${player.id}_${idx}_${rng.int(100, 999)}`,
      label: bp.label,
      rewardStat: bp.rewardStat,
      rewardAmount,
      triggerType: bp.triggerType,
      targetValue: bp.targetValue,
      conditionLabel: bp.conditionLabel,
      maxAge,
      maxProYears,
      status: 'LOCKED',
      hasHiddenChain,
      hiddenBonusStat,
      hiddenBonusAmount,
    };
  });
}

/** 既存選手に能力タイプと新世代(v2)潜在能力がない場合に決定的に補完する（既存セーブ互換） */
export function ensurePlayerTypeAndPotentials(player: Player, seedOffset = 2026): boolean {
  let changed = false;
  let hash = seedOffset;
  for (let i = 0; i < player.id.length; i++) {
    hash = (hash * 31 + player.id.charCodeAt(i)) >>> 0;
  }
  const rng = new PRNG(hash || 7777);

  if (!player.abilityType) {
    player.abilityType = assignAbilityType(player, rng);
    changed = true;
  }
  if (!Array.isArray(player.potentials) || player.potentialsVersion !== CURRENT_POTENTIALS_VERSION) {
    const existingUnlocked = (player.potentials ?? []).filter((pt) => pt.status === 'UNLOCKED');
    const fresh = generateInitialPotentials(player, rng);
    const usedLabels = new Set(existingUnlocked.map((pt) => pt.label));
    const merged = [
      ...existingUnlocked,
      ...fresh.filter((pt) => !usedLabels.has(pt.label)),
    ].slice(0, Math.max(fresh.length, existingUnlocked.length));
    player.potentials = merged;
    player.potentialsVersion = CURRENT_POTENTIALS_VERSION;
    changed = true;
  }
  return changed;
}

/** 60試合/143試合の比率で潜在の目標値を自動スケーリング */
export function getScaledPotentialTarget(item: PotentialItem, gamesPerSeason: 60 | 143): number {
  if (
    item.triggerType === 'FIRST_HIT' ||
    item.triggerType === 'FIRST_HR' ||
    item.triggerType === 'FIRST_WIN' ||
    item.triggerType === 'FIRST_SAVE_HOLD' ||
    item.triggerType === 'CAREER_HITS' ||
    item.triggerType === 'CAREER_HR' ||
    item.triggerType === 'CAREER_SO' ||
    item.triggerType === 'CAREER_WINS'
  ) {
    return item.targetValue;
  }
  if (gamesPerSeason === 143) return item.targetValue;
  return Math.max(1, Math.round(item.targetValue * (gamesPerSeason / 143)));
}

/** UI表示・達成判定用の現在進捗値を返す */
export function getPotentialProgress(
  player: Player,
  item: PotentialItem,
  gamesPerSeason: 60 | 143,
): { current: number; target: number; reached: boolean } {
  const target = getScaledPotentialTarget(item, gamesPerSeason);
  const sb = player.seasonStats.batting;
  const cb = player.careerStats.batting;
  const sp = player.seasonStats.pitching;
  const cp = player.careerStats.pitching;

  let current = 0;
  switch (item.triggerType) {
    case 'FIRST_HIT':
      current = Math.min(1, cb.hits + sb.hits);
      break;
    case 'FIRST_HR':
      current = Math.min(1, cb.hr + sb.hr);
      break;
    case 'SEASON_HITS':
      current = sb.hits;
      break;
    case 'SEASON_HR':
      current = sb.hr;
      break;
    case 'SEASON_RBI':
      current = sb.rbi;
      break;
    case 'SEASON_SB':
      current = sb.sb;
      break;
    case 'SEASON_PA':
      current = sb.pa;
      break;
    case 'SEASON_GAMES_B':
      current = sb.games;
      break;
    case 'CAREER_HITS':
      current = cb.hits;
      break;
    case 'CAREER_HR':
      current = cb.hr;
      break;
    case 'FIRST_WIN':
      current = Math.min(1, cp.wins + sp.wins);
      break;
    case 'FIRST_SAVE_HOLD':
      current = Math.min(1, cp.saves + cp.holds + sp.saves + sp.holds);
      break;
    case 'SEASON_IP':
      current = Math.floor(sp.outsPitched / 3);
      break;
    case 'SEASON_SO':
      current = sp.so;
      break;
    case 'SEASON_WINS':
      current = sp.wins;
      break;
    case 'SEASON_SAVE_HOLD':
      current = sp.saves + sp.holds;
      break;
    case 'SEASON_GAMES_P':
      current = sp.games;
      break;
    case 'CAREER_SO':
      current = cp.so;
      break;
    case 'CAREER_WINS':
      current = cp.wins;
      break;
  }

  return { current, target, reached: current >= target };
}

/** 潜在能力の報酬を選手能力へ反映し、適用テキストを返す */
function applyPotentialReward(
  player: Player,
  stat: PotentialRewardStat,
  amount: number,
  rng: PRNG,
): string {
  if (player.primaryPosition === 'P' && player.pitcher) {
    const p = player.pitcher;
    if (stat === 'VELOCITY') {
      const before = p.velocity;
      p.velocity = clamp(p.velocity + amount, 128, 165);
      return `球速+${p.velocity - before}`;
    }
    if (stat === 'CONTROL') {
      const before = p.control;
      p.control = clamp(p.control + amount, 15, 99);
      return `コン+${p.control - before}`;
    }
    if (stat === 'STAMINA') {
      const before = p.stamina;
      p.stamina = clamp(p.stamina + amount, 18, 99);
      return `スタ+${p.stamina - before}`;
    }
    if (stat === 'BREAKING' && p.pitches.length > 0) {
      const upgradable = p.pitches.filter((pt) => pt.level < 7);
      const target = upgradable.length > 0 ? rng.pick(upgradable) : p.pitches[0];
      const before = target.level;
      target.level = clamp(target.level + amount, 1, 7);
      return `${PITCH_LABELS[target.type]}+${target.level - before}`;
    }
  }

  const b = player.batter;
  switch (stat) {
    case 'CONTACT': {
      const before = b.contact;
      b.contact = clamp(b.contact + amount, 15, 99);
      return `ミート+${b.contact - before}`;
    }
    case 'POWER': {
      const before = b.power;
      b.power = clamp(b.power + amount, 15, 99);
      return `パワー+${b.power - before}`;
    }
    case 'SPEED': {
      const before = b.speed;
      b.speed = clamp(b.speed + amount, 15, 99);
      return `走力+${b.speed - before}`;
    }
    case 'ARM': {
      const before = b.arm;
      b.arm = clamp(b.arm + amount, 15, 99);
      return `肩力+${b.arm - before}`;
    }
    case 'FIELDING': {
      const before = b.fielding;
      b.fielding = clamp(b.fielding + amount, 15, 99);
      return `守備+${b.fielding - before}`;
    }
    case 'CATCHING': {
      const before = b.catching;
      b.catching = clamp(b.catching + amount, 15, 99);
      return `捕球+${b.catching - before}`;
    }
    case 'TRAJECTORY': {
      const before = b.trajectory;
      b.trajectory = clamp(b.trajectory + amount, 1, 4) as 1 | 2 | 3 | 4;
      return `弾道+${b.trajectory - before}`;
    }
    default:
      return `${POTENTIAL_STAT_LABELS[stat]}+${amount}`;
  }
}

/** 試合後に該当選手の潜在能力達成をチェックし、条件クリアで即時開花させる */
export function evaluatePlayerPotentialsAfterGame(
  state: GameState,
  box: GameBoxScore,
  rng: PRNG,
  onNews: (item: Omit<NewsItem, 'id'>) => void,
): void {
  const playerIds = new Set<string>([
    ...box.homeBatters.map((x) => x.playerId),
    ...box.awayBatters.map((x) => x.playerId),
    ...box.homePitchers.map((x) => x.playerId),
    ...box.awayPitchers.map((x) => x.playerId),
  ]);

  for (const pid of playerIds) {
    const player = state.players[pid];
    if (!player || player.isRetired || !player.potentials || player.potentials.length === 0) {
      continue;
    }

    for (const item of player.potentials) {
      if (item.status !== 'LOCKED') continue;
      if (
        (item.maxAge !== undefined && player.age > item.maxAge) ||
        (item.maxProYears !== undefined && player.proYears > item.maxProYears)
      ) {
        item.status = 'FAILED';
        continue;
      }

      const prog = getPotentialProgress(player, item, state.config.gamesPerSeason);
      if (!prog.reached) continue;

      item.status = 'UNLOCKED';
      const gains: string[] = [];
      gains.push(applyPotentialReward(player, item.rewardStat, item.rewardAmount, rng));

      if (item.hasHiddenChain && item.hiddenBonusStat && item.hiddenBonusAmount) {
        const extra = applyPotentialReward(
          player,
          item.hiddenBonusStat,
          item.hiddenBonusAmount,
          rng,
        );
        gains.push(`【隠れ潜在】${extra}`);
      }

      item.unlockedSummary = gains.join(' / ');

      if (player.teamId === state.userTeamId) {
        onNews({
          year: state.year,
          dateLabel: box.dateLabel,
          category: 'RECORD',
          title: `【潜在開花！】${player.name}の「${item.label}」が開花！`,
          detail: `${item.conditionLabel}達成：${item.unlockedSummary}`,
        });
      }
    }
  }
}

/** シーズン切替・加齢時に期限切れの未開花潜在を「失敗」へ更新する */
export function expirePotentialsOnSeasonEnd(player: Player): void {
  if (!player.potentials) return;
  for (const item of player.potentials) {
    if (item.status !== 'LOCKED') continue;
    if (
      (item.maxAge !== undefined && player.age > item.maxAge) ||
      (item.maxProYears !== undefined && player.proYears > item.maxProYears)
    ) {
      item.status = 'FAILED';
    }
  }
}
