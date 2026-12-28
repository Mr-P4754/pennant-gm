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
import { PITCH_LABELS } from './rank';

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
    summary: '球速が伸びやすく、奪三振・球速系の潜在能力が出やすい',
    badgeClass: 'border-rose-400/60 bg-rose-500/20 text-rose-200',
  },
  CONTROL: {
    id: 'CONTROL',
    label: '技巧派',
    shortLabel: '技巧派',
    role: 'PITCHER',
    summary: '制球・変化球が伸びやすく、制球・変化球系の潜在能力が出やすい',
    badgeClass: 'border-sky-400/60 bg-sky-500/20 text-sky-200',
  },
  ORTHODOX: {
    id: 'ORTHODOX',
    label: '本格派',
    shortLabel: '本格派',
    role: 'PITCHER',
    summary: 'スタミナを中心にバランスよく伸び、先発向けの潜在能力が出やすい',
    badgeClass: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
  },
  FINESSE: {
    id: 'FINESSE',
    label: '軟投派',
    shortLabel: '軟投派',
    role: 'PITCHER',
    summary: '変化球と制球が特に伸びやすく、球速は伸びにくい技巧特化型',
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
    summary: 'ミートが伸びやすく、安打系の潜在能力が出やすい',
    badgeClass: 'border-sky-400/60 bg-sky-500/20 text-sky-200',
  },
  POWER: {
    id: 'POWER',
    label: 'パワー型',
    shortLabel: 'パワー型',
    role: 'BATTER',
    summary: 'パワーが伸びやすく、本塁打・長打系の潜在能力が出やすい',
    badgeClass: 'border-rose-400/60 bg-rose-500/20 text-rose-200',
  },
  SPEED: {
    id: 'SPEED',
    label: 'スピード型',
    shortLabel: 'スピード',
    role: 'BATTER',
    summary: '走力・守備が伸びやすく、盗塁・安打系の潜在能力が出やすい',
    badgeClass: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
  },
  DEFENSE: {
    id: 'DEFENSE',
    label: '守備型',
    shortLabel: '守備型',
    role: 'BATTER',
    summary: '守備・捕球・サブポジが伸びやすく、守備系の潜在能力が出やすい',
    badgeClass: 'border-teal-400/60 bg-teal-500/20 text-teal-200',
  },
  ATHLETE: {
    id: 'ATHLETE',
    label: 'アスリート型',
    shortLabel: 'アスリート',
    role: 'BATTER',
    summary: '走力・肩力・パワーの身体能力が伸びやすく、安打・身体系の潜在が出やすい',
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

/** 選手の現在能力傾向から最適な能力タイプを判定（またはランダム割り当て） */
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

  // 投手タイプ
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

  // 野手タイプ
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
  /** 現在年齢からの猶予（年齢制限計算用） */
  ageLimitOffset?: number;
  /** プロ年数制限 */
  maxProYears?: number;
}

const PITCHER_POTENTIALS_BY_TYPE: Record<PitcherAbilityType, PotentialBlueprint[]> = {
  FASTBALL: [
    { label: '剛腕の芽生え', rewardStat: 'VELOCITY', minAmount: 2, maxAmount: 4, triggerType: 'FIRST_WIN', targetValue: 1, conditionLabel: 'プロ初勝利', ageLimitOffset: 5 },
    { label: '奪三振ショー', rewardStat: 'VELOCITY', minAmount: 2, maxAmount: 4, triggerType: 'SEASON_SO', targetValue: 80, conditionLabel: 'シーズン80奪三振', ageLimitOffset: 6 },
    { label: '火の玉リリーフ', rewardStat: 'CONTROL', minAmount: 6, maxAmount: 10, triggerType: 'FIRST_SAVE_HOLD', targetValue: 1, conditionLabel: '初セーブorホールド', ageLimitOffset: 5 },
    { label: '豪速球の完成', rewardStat: 'BREAKING', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_GAMES_P', targetValue: 30, conditionLabel: 'シーズン30登板', ageLimitOffset: 6 },
  ],
  CONTROL: [
    { label: '精密機械の序章', rewardStat: 'CONTROL', minAmount: 7, maxAmount: 12, triggerType: 'FIRST_WIN', targetValue: 1, conditionLabel: 'プロ初勝利', ageLimitOffset: 5 },
    { label: '魔球の習得', rewardStat: 'BREAKING', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_IP', targetValue: 70, conditionLabel: 'シーズン70投球回', ageLimitOffset: 6 },
    { label: 'コーナーの支配者', rewardStat: 'CONTROL', minAmount: 6, maxAmount: 10, triggerType: 'SEASON_SO', targetValue: 65, conditionLabel: 'シーズン65奪三振', ageLimitOffset: 6 },
    { label: 'セットアッパーの資質', rewardStat: 'BREAKING', minAmount: 1, maxAmount: 2, triggerType: 'FIRST_SAVE_HOLD', targetValue: 1, conditionLabel: '初セーブorホールド', ageLimitOffset: 5 },
  ],
  ORTHODOX: [
    { label: 'エースの片鱗', rewardStat: 'STAMINA', minAmount: 7, maxAmount: 12, triggerType: 'FIRST_WIN', targetValue: 1, conditionLabel: 'プロ初勝利', ageLimitOffset: 5 },
    { label: 'イニングイーター', rewardStat: 'STAMINA', minAmount: 6, maxAmount: 10, triggerType: 'SEASON_IP', targetValue: 100, conditionLabel: 'シーズン100投球回', ageLimitOffset: 6 },
    { label: '勝ち運の本格派', rewardStat: 'VELOCITY', minAmount: 2, maxAmount: 3, triggerType: 'SEASON_WINS', targetValue: 7, conditionLabel: 'シーズン7勝', ageLimitOffset: 7 },
    { label: '先発の柱', rewardStat: 'CONTROL', minAmount: 6, maxAmount: 10, triggerType: 'SEASON_SO', targetValue: 75, conditionLabel: 'シーズン75奪三振', ageLimitOffset: 6 },
  ],
  FINESSE: [
    { label: '緩急の魔術師', rewardStat: 'BREAKING', minAmount: 1, maxAmount: 2, triggerType: 'FIRST_WIN', targetValue: 1, conditionLabel: 'プロ初勝利', ageLimitOffset: 6 },
    { label: '変幻自在の投球', rewardStat: 'BREAKING', minAmount: 1, maxAmount: 2, triggerType: 'SEASON_GAMES_P', targetValue: 25, conditionLabel: 'シーズン25登板', ageLimitOffset: 6 },
    { label: '打たせて取る極意', rewardStat: 'CONTROL', minAmount: 7, maxAmount: 12, triggerType: 'SEASON_IP', targetValue: 70, conditionLabel: 'シーズン70投球回', ageLimitOffset: 7 },
    { label: 'ピンチに強い軟投派', rewardStat: 'CONTROL', minAmount: 6, maxAmount: 10, triggerType: 'FIRST_SAVE_HOLD', targetValue: 1, conditionLabel: '初セーブorホールド', ageLimitOffset: 5 },
  ],
};

const BATTER_POTENTIALS_BY_TYPE: Record<BatterAbilityType, PotentialBlueprint[]> = {
  BALANCE: [
    { label: 'プロ初安打の自信', rewardStat: 'CONTACT', minAmount: 6, maxAmount: 10, triggerType: 'FIRST_HIT', targetValue: 1, conditionLabel: 'プロ初安打', ageLimitOffset: 5 },
    { label: 'レギュラー定着', rewardStat: 'POWER', minAmount: 6, maxAmount: 10, triggerType: 'SEASON_PA', targetValue: 200, conditionLabel: 'シーズン200打席', ageLimitOffset: 6 },
    { label: 'マルチヒットの才', rewardStat: 'FIELDING', minAmount: 6, maxAmount: 10, triggerType: 'SEASON_HITS', targetValue: 70, conditionLabel: 'シーズン70安打', ageLimitOffset: 6 },
  ],
  CONTACT: [
    { label: 'ヒットメーカーの芽', rewardStat: 'CONTACT', minAmount: 7, maxAmount: 12, triggerType: 'FIRST_HIT', targetValue: 1, conditionLabel: 'プロ初安打', ageLimitOffset: 5 },
    { label: '安打製造機への道', rewardStat: 'CONTACT', minAmount: 7, maxAmount: 12, triggerType: 'SEASON_HITS', targetValue: 90, conditionLabel: 'シーズン90安打', ageLimitOffset: 6 },
    { label: 'バットコントロール', rewardStat: 'SPEED', minAmount: 5, maxAmount: 9, triggerType: 'SEASON_PA', targetValue: 220, conditionLabel: 'シーズン220打席', ageLimitOffset: 6 },
  ],
  POWER: [
    { label: '大砲の第一歩', rewardStat: 'POWER', minAmount: 7, maxAmount: 12, triggerType: 'FIRST_HR', targetValue: 1, conditionLabel: 'プロ初本塁打', ageLimitOffset: 5 },
    { label: 'スラッガー覚醒', rewardStat: 'POWER', minAmount: 7, maxAmount: 12, triggerType: 'SEASON_HR', targetValue: 12, conditionLabel: 'シーズン12本塁打', ageLimitOffset: 7 },
    { label: 'アーチストの軌道', rewardStat: 'TRAJECTORY', minAmount: 1, maxAmount: 1, triggerType: 'SEASON_HR', targetValue: 18, conditionLabel: 'シーズン18本塁打', ageLimitOffset: 7 },
  ],
  SPEED: [
    { label: '韋駄天の閃き', rewardStat: 'SPEED', minAmount: 7, maxAmount: 12, triggerType: 'FIRST_HIT', targetValue: 1, conditionLabel: 'プロ初安打', ageLimitOffset: 5 },
    { label: '盗塁王の素質', rewardStat: 'SPEED', minAmount: 7, maxAmount: 11, triggerType: 'SEASON_SB', targetValue: 12, conditionLabel: 'シーズン12盗塁', ageLimitOffset: 6 },
    { label: 'スピードスター', rewardStat: 'CONTACT', minAmount: 6, maxAmount: 10, triggerType: 'SEASON_HITS', targetValue: 75, conditionLabel: 'シーズン75安打', ageLimitOffset: 6 },
  ],
  DEFENSE: [
    { label: '守備職人の誇り', rewardStat: 'FIELDING', minAmount: 7, maxAmount: 12, triggerType: 'SEASON_PA', targetValue: 150, conditionLabel: 'シーズン150打席', ageLimitOffset: 6 },
    { label: '鉄壁のグラブ捌き', rewardStat: 'CATCHING', minAmount: 7, maxAmount: 12, triggerType: 'FIRST_HIT', targetValue: 1, conditionLabel: 'プロ初安打', ageLimitOffset: 5 },
    { label: '強肩の覚醒', rewardStat: 'ARM', minAmount: 7, maxAmount: 11, triggerType: 'SEASON_HITS', targetValue: 60, conditionLabel: 'シーズン60安打', ageLimitOffset: 6 },
  ],
  // パワプロ2026アップデート準拠：アスリート型にも安打系潜在が付く！
  ATHLETE: [
    { label: '身体能力の開花', rewardStat: 'CONTACT', minAmount: 6, maxAmount: 10, triggerType: 'FIRST_HIT', targetValue: 1, conditionLabel: 'プロ初安打', ageLimitOffset: 5 },
    { label: '5ツールへの道', rewardStat: 'POWER', minAmount: 7, maxAmount: 11, triggerType: 'SEASON_HITS', targetValue: 75, conditionLabel: 'シーズン75安打', ageLimitOffset: 6 },
    { label: '規格外のバネ', rewardStat: 'SPEED', minAmount: 6, maxAmount: 10, triggerType: 'SEASON_SB', targetValue: 10, conditionLabel: 'シーズン10盗塁', ageLimitOffset: 6 },
    { label: '強肩強打のアスリート', rewardStat: 'ARM', minAmount: 6, maxAmount: 10, triggerType: 'FIRST_HR', targetValue: 1, conditionLabel: 'プロ初本塁打', ageLimitOffset: 6 },
  ],
};

/** 選手の能力タイプ・年齢・潜在値に応じて潜在能力アイテムを生成する */
export function generateInitialPotentials(
  player: Player,
  rng: PRNG,
  options?: { isRookie?: boolean; forceCount?: number },
): PotentialItem[] {
  const isRookie = Boolean(options?.isRookie);
  const type = player.abilityType ?? assignAbilityType(player, rng);
  player.abilityType = type;

  // 31歳以上のベテランは新規潜在なし（若手〜中堅中心）
  if (!isRookie && player.age >= 31) return [];

  const desiredCount =
    options?.forceCount ??
    (isRookie
      ? player.potential >= 80
        ? 3
        : rng.chance(0.65)
          ? 2
          : 1
      : player.age <= 24
        ? rng.chance(0.6)
          ? 2
          : 1
        : player.age <= 27
          ? rng.chance(0.45)
            ? 1
            : 0
          : 0);

  if (desiredCount <= 0) return [];

  const blueprints =
    player.primaryPosition === 'P'
      ? PITCHER_POTENTIALS_BY_TYPE[(type as PitcherAbilityType) in PITCHER_POTENTIALS_BY_TYPE ? (type as PitcherAbilityType) : 'ORTHODOX']
      : BATTER_POTENTIALS_BY_TYPE[(type as BatterAbilityType) in BATTER_POTENTIALS_BY_TYPE ? (type as BatterAbilityType) : 'BALANCE'];

  // 既にプロ通算成績がある選手は「初安打・初勝利」系を除外
  const filtered = blueprints.filter((bp) => {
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

  const picked = rng.shuffle(filtered).slice(0, Math.min(desiredCount, filtered.length));
  const hiddenBonusPool: PotentialRewardStat[] =
    player.primaryPosition === 'P'
      ? ['VELOCITY', 'CONTROL', 'STAMINA', 'BREAKING']
      : ['CONTACT', 'POWER', 'SPEED', 'FIELDING', 'ARM'];

  return picked.map((bp, idx) => {
    const rewardAmount = rng.int(bp.minAmount, bp.maxAmount);
    const maxAge = bp.ageLimitOffset ? clamp(player.age + bp.ageLimitOffset, 23, 30) : undefined;
    const maxProYears = isRookie ? clamp(rng.int(4, 7), 4, 8) : undefined;
    // パワプロ2026準拠：「隠れ潜在（重ねアイテム）」を約25%で付与
    const hasHiddenChain = rng.chance(player.potential >= 80 ? 0.35 : 0.22);
    const hiddenBonusStat = hasHiddenChain ? rng.pick(hiddenBonusPool) : undefined;
    const hiddenBonusAmount = hasHiddenChain
      ? hiddenBonusStat === 'BREAKING'
        ? 1
        : hiddenBonusStat === 'VELOCITY'
          ? rng.int(1, 2)
          : rng.int(4, 7)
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

/** 既存選手に能力タイプと潜在能力がない場合に決定的に補完する（既存セーブ互換） */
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
  if (!Array.isArray(player.potentials)) {
    player.potentials = generateInitialPotentials(player, rng);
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
    item.triggerType === 'CAREER_HITS'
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
    case 'SEASON_SB':
      current = sb.sb;
      break;
    case 'SEASON_PA':
      current = sb.pa;
      break;
    case 'CAREER_HITS':
      current = cb.hits;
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
    case 'SEASON_GAMES_P':
      current = sp.games;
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

/**
 * 試合後に該当選手の潜在能力達成をチェックし、条件クリアで即時開花させる。
 * 隠れ潜在（重ねアイテム）持ちは追加能力UPが同時発動！
 */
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
      // 期限切れチェック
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
          detail: `達成条件「${item.conditionLabel}」クリアにより ${item.unlockedSummary}！`,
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
