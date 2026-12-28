import { SPECIAL_ABILITIES, SPECIAL_ABILITY_MAP } from '../data/abilities';
import { JP_FIRST_NAMES, JP_LAST_NAMES } from '../data/names';
import type { GameState, NewsItem } from '../types/game';
import type {
  GrowthType,
  PitchCategory,
  Player,
  Position,
  TrainingFocus,
  TrainingTargetPosition,
} from '../types/player';
import type {
  Coach,
  CoachRank,
  CoachRole,
  FacilityLevels,
  Team,
  WinterLeagueId,
} from '../types/team';
import { clamp, PRNG } from './prng';
import { calcPlayerOverall, getEffectivePositionFit, PITCH_LABELS, POSITION_LABELS } from './rank';

/** 練習方針の日本語ラベル */
export const TRAINING_FOCUS_LABELS: Record<TrainingFocus, string> = {
  BALANCED: 'バランス練習',
  CONTACT: 'ミート特訓',
  POWER: 'パワー特訓',
  SPEED: '走塁・走力特訓',
  FIELDING: '守備・捕球特訓',
  SUB_POSITION: '守備適性・コンバート',
  VELOCITY: '球速強化',
  CONTROL: '制球力強化',
  STAMINA: 'スタミナ強化',
  BREAKING: '変化球総合強化',
  PITCH_LEARN: '指定変化球習得・強化',
};

/** 選択可能な変化球一覧 */
export const ALL_PITCH_CATEGORIES: PitchCategory[] = [
  'SLIDER',
  'CURVE',
  'FORK',
  'CHANGEUP',
  'SINKER',
  'CUTTER',
  'SCHUT',
];

/** 選択可能な守備適性練習先一覧（外野は「外」1つに統合） */
export const ALL_TRAINING_POSITIONS: Array<{ id: TrainingTargetPosition; label: string }> = [
  { id: 'C', label: '捕手' },
  { id: '1B', label: '一塁' },
  { id: '2B', label: '二塁' },
  { id: '3B', label: '三塁' },
  { id: 'SS', label: '遊撃' },
  { id: 'OF', label: '外野' },
];

/** 成長タイプの日本語ラベル（パワプロ準拠5段階） */
export const GROWTH_TYPE_LABELS: Record<GrowthType, string> = {
  SUPER_EARLY: '超早熟',
  EARLY: '早熟',
  NORMAL: '普通',
  LATE: '晩成',
  SUPER_LATE: '超晩成',
};

/** パワプロペナント準拠の成長フェーズ */
export type GrowthPhase =
  | 'PRE_GROWTH'
  | 'GROWTH'
  | 'PEAK'
  | 'DECLINE_EARLY'
  | 'DECLINE_LATE';

export interface GrowthPhaseInfo {
  phase: GrowthPhase;
  label: string;
  shortLabel: string;
  /** 練習効率レベル（1〜5、パワプロの練習矢印本数に対応） */
  efficiencyLevel: 1 | 2 | 3 | 4 | 5;
  peakRangeLabel: string;
  advice: string;
}

/** 成長タイプ別の年齢節目（パワプロ実測ガイド準拠） */
const GROWTH_AGE_TABLE: Record<
  GrowthType,
  { growthStart: number; peakStart: number; declineStart: number; steepDeclineStart: number }
> = {
  SUPER_EARLY: { growthStart: 18, peakStart: 23, declineStart: 26, steepDeclineStart: 29 },
  EARLY: { growthStart: 18, peakStart: 26, declineStart: 29, steepDeclineStart: 32 },
  NORMAL: { growthStart: 19, peakStart: 29, declineStart: 32, steepDeclineStart: 35 },
  LATE: { growthStart: 21, peakStart: 33, declineStart: 36, steepDeclineStart: 39 },
  SUPER_LATE: { growthStart: 22, peakStart: 36, declineStart: 39, steepDeclineStart: 42 },
};

/** 選手の現在の成長フェーズ（成長期前・成長期・全盛期・衰退期）と練習効率を判定する */
export function getPlayerGrowthPhase(player: Pick<Player, 'age' | 'growthType'>): GrowthPhaseInfo {
  const gt: GrowthType = GROWTH_AGE_TABLE[player.growthType] ? player.growthType : 'NORMAL';
  const t = GROWTH_AGE_TABLE[gt];
  const peakRangeLabel = `${t.peakStart}〜${t.declineStart - 1}歳`;

  if (player.age < t.growthStart) {
    return {
      phase: 'PRE_GROWTH',
      label: '成長期前',
      shortLabel: '前',
      efficiencyLevel: 2,
      peakRangeLabel,
      advice: '基礎の伸びは緩やか。サブポジ・新球種習得など土台づくりがおすすめ',
    };
  }
  if (player.age < t.peakStart) {
    return {
      phase: 'GROWTH',
      label: '成長期',
      shortLabel: '伸',
      efficiencyLevel: 5,
      peakRangeLabel,
      advice: '最も能力が伸びる黄金期！基礎特訓やウィンターリーグで一気に育成',
    };
  }
  if (player.age < t.declineStart) {
    return {
      phase: 'PEAK',
      label: '全盛期',
      shortLabel: '盛',
      efficiencyLevel: 1,
      peakRangeLabel,
      advice: '能力ピーク期。1軍主力としてフル稼働させる時期',
    };
  }
  if (player.age < t.steepDeclineStart) {
    return {
      phase: 'DECLINE_EARLY',
      label: '衰退期(前)',
      shortLabel: '衰',
      efficiencyLevel: 1,
      peakRangeLabel,
      advice: '身体能力から緩やかに低下開始。次世代の育成準備を',
    };
  }
  return {
    phase: 'DECLINE_LATE',
    label: '衰退期(後)',
    shortLabel: '衰',
    efficiencyLevel: 1,
    peakRangeLabel,
    advice: '全体的に能力低下が進行中。世代交代・ベテラン起用を検討',
  };
}

/** 成長フェーズに応じた年次成長・衰えデルタ */
function getAgeCurveDelta(age: number, growthType: GrowthType, rng: PRNG): number {
  const { phase } = getPlayerGrowthPhase({ age, growthType });
  switch (phase) {
    case 'PRE_GROWTH':
      return rng.int(1, 2);
    case 'GROWTH':
      return rng.int(3, 6);
    case 'PEAK':
      return rng.int(0, 1);
    case 'DECLINE_EARLY':
      return -rng.int(1, 3);
    case 'DECLINE_LATE':
      return -rng.int(3, 6);
  }
}

// =========================================================================
// コーチ陣システム（パワプロペナント準拠：育成力・分析力・指導特能・留学）
// =========================================================================

export const COACH_ROLE_LABELS: Record<CoachRole, string> = {
  PITCHING: '投手コーチ',
  BATTING: '打撃コーチ',
  FIELDING: '守備走塁コーチ',
  FARM: '二軍総合コーチ',
};

export const COACH_RANK_TRAINING_MULT: Record<CoachRank, number> = {
  S: 1.32,
  A: 1.2,
  B: 1.1,
  C: 1.0,
  D: 0.92,
};

export const COACH_RANK_ORDER: CoachRank[] = ['D', 'C', 'B', 'A', 'S'];

const PITCHER_TEACHABLE_IDS = SPECIAL_ABILITIES.filter(
  (a) => a.target === 'PITCHER' && a.tier === 'BLUE',
).map((a) => a.id);

const BATTER_TEACHABLE_IDS = SPECIAL_ABILITIES.filter(
  (a) => a.target === 'BATTER' && a.tier === 'BLUE',
).map((a) => a.id);

function pickTeachAbilities(role: CoachRole, rank: CoachRank, rng: PRNG): string[] {
  const pool =
    role === 'PITCHING'
      ? PITCHER_TEACHABLE_IDS
      : role === 'BATTING' || role === 'FIELDING'
        ? BATTER_TEACHABLE_IDS
        : [...PITCHER_TEACHABLE_IDS, ...BATTER_TEACHABLE_IDS];
  const count = rank === 'S' ? 3 : rank === 'A' || rank === 'B' ? 2 : 1;
  return rng.shuffle(pool).slice(0, Math.min(count, pool.length));
}

function calcCoachSalary(tRank: CoachRank, aRank: CoachRank): number {
  const rankScore: Record<CoachRank, number> = { D: 1, C: 2, B: 3, A: 4, S: 5 };
  const sum = rankScore[tRank] + rankScore[aRank];
  return (1500 + sum * 650) * 1; // 万円単位（2,800万〜8,000万）
}

/** 球団の初期コーチ陣4名を生成 */
export function generateInitialCoaches(teamId: string, rng: PRNG): Coach[] {
  const roles: CoachRole[] = ['PITCHING', 'BATTING', 'FIELDING', 'FARM'];
  const rankPool: CoachRank[] = ['C', 'C', 'B', 'B', 'A'];
  return roles.map((role, idx) => {
    const trainingRank = rng.pick(rankPool);
    const analysisRank = rng.pick(rankPool);
    return {
      id: `COACH_${teamId}_${role}_${idx}_${rng.int(100, 999)}`,
      name: `${rng.pick(JP_LAST_NAMES)} ${rng.pick(JP_FIRST_NAMES)}`,
      role,
      age: rng.int(40, 58),
      yearsInTeam: rng.int(1, 5),
      trainingRank,
      analysisRank,
      teachAbilityIds: pickTeachAbilities(role, trainingRank, rng),
      salary: calcCoachSalary(trainingRank, analysisRank),
      abroadTrained: false,
    };
  });
}

/** 既存セーブにコーチ配列がない場合、決定的に補完する */
export function ensureTeamCoaches(team: Team, seedOffset = 2026): Coach[] {
  if (team.coaches && team.coaches.length === 4) {
    return team.coaches;
  }
  let hash = seedOffset;
  for (let i = 0; i < team.id.length; i++) {
    hash = (hash * 31 + team.id.charCodeAt(i)) >>> 0;
  }
  const coaches = generateInitialCoaches(team.id, new PRNG(hash || 12345));
  team.coaches = coaches;
  return coaches;
}

/** コーチ交代用の候補リストを生成（スカウト設備Lvが高いほど上位ランクが出やすい） */
export function generateCoachCandidates(
  role: CoachRole,
  scoutingLv: number,
  seed: number,
  count = 4,
): Coach[] {
  const rng = new PRNG(seed);
  const rankPool: CoachRank[] =
    scoutingLv >= 4
      ? ['B', 'B', 'A', 'A', 'S']
      : scoutingLv >= 2
        ? ['C', 'B', 'B', 'A', 'S']
        : ['C', 'C', 'B', 'B', 'A'];

  return Array.from({ length: count }, (_, idx) => {
    const trainingRank = rng.pick(rankPool);
    const analysisRank = rng.pick(rankPool);
    return {
      id: `CAND_${role}_${seed}_${idx}`,
      name: `${rng.pick(JP_LAST_NAMES)} ${rng.pick(JP_FIRST_NAMES)}`,
      role,
      age: rng.int(38, 56),
      yearsInTeam: 0,
      trainingRank,
      analysisRank,
      teachAbilityIds: pickTeachAbilities(role, trainingRank, rng),
      salary: calcCoachSalary(trainingRank, analysisRank),
      abroadTrained: false,
    };
  });
}

/** コーチ海外留学研修（費用8,000万円：育成力または分析力ランクアップ＋指導特能1つ習得） */
export const COACH_ABROAD_COST = 8000;

export function trainCoachAbroadInTeam(
  team: Team,
  coachId: string,
  rng: PRNG,
): { ok: boolean; reason?: string; summary?: string } {
  const coaches = ensureTeamCoaches(team);
  const coach = coaches.find((c) => c.id === coachId);
  if (!coach) return { ok: false, reason: '対象コーチが見つかりません' };
  if (coach.abroadTrained) {
    return { ok: false, reason: `${coach.name}コーチは既に海外留学研修を修了しています` };
  }
  if (team.finance.funds < COACH_ABROAD_COST) {
    return { ok: false, reason: `資金が不足しています（必要額：8,000万円）` };
  }

  team.finance.funds -= COACH_ABROAD_COST;
  team.finance.yearlyExpense.staff += COACH_ABROAD_COST;
  coach.abroadTrained = true;

  const tIdx = COACH_RANK_ORDER.indexOf(coach.trainingRank);
  const aIdx = COACH_RANK_ORDER.indexOf(coach.analysisRank);
  const upgrades: string[] = [];
  if (tIdx < COACH_RANK_ORDER.length - 1) {
    coach.trainingRank = COACH_RANK_ORDER[tIdx + 1];
    upgrades.push(`育成力→${coach.trainingRank}`);
  }
  if (aIdx < COACH_RANK_ORDER.length - 1 && (tIdx >= aIdx || rng.chance(0.55))) {
    coach.analysisRank = COACH_RANK_ORDER[aIdx + 1];
    upgrades.push(`分析力→${coach.analysisRank}`);
  }

  const pool =
    coach.role === 'PITCHING'
      ? PITCHER_TEACHABLE_IDS
      : coach.role === 'BATTING' || coach.role === 'FIELDING'
        ? BATTER_TEACHABLE_IDS
        : [...PITCHER_TEACHABLE_IDS, ...BATTER_TEACHABLE_IDS];
  const unlearned = pool.filter((id) => !coach.teachAbilityIds.includes(id));
  if (unlearned.length > 0) {
    const newAb = rng.pick(unlearned);
    coach.teachAbilityIds.push(newAb);
    const abName = SPECIAL_ABILITY_MAP[newAb]?.name ?? newAb;
    upgrades.push(`指導特能「${abName}」追加`);
  }

  return {
    ok: true,
    summary: `${coach.name}コーチが海外留学から帰国！（${upgrades.join('・') || '経験値向上'}）`,
  };
}

/** 設備投資（Lv1→5）のアップグレード費用（万円） */
export const FACILITY_UPGRADE_COSTS: Record<number, number> = {
  1: 20000, // Lv1 -> Lv2: 2億円
  2: 40000, // Lv2 -> Lv3: 4億円
  3: 70000, // Lv3 -> Lv4: 7億円
  4: 110000, // Lv4 -> Lv5: 11億円
};

export function upgradeTeamFacility(
  team: Team,
  key: keyof FacilityLevels,
): { ok: boolean; reason?: string; newLevel?: number; cost?: number } {
  const currentLv = team.facilities[key];
  if (currentLv >= 5) {
    return { ok: false, reason: '既に最大レベル（Lv.5）です' };
  }
  const cost = FACILITY_UPGRADE_COSTS[currentLv] ?? 50000;
  if (team.finance.funds < cost) {
    return { ok: false, reason: `資金が不足しています（必要額：${(cost / 10000).toFixed(1)}億円）` };
  }
  team.finance.funds -= cost;
  team.finance.yearlyExpense.facilityInvestment += cost;
  team.facilities[key] = currentLv + 1;
  return { ok: true, newLevel: team.facilities[key], cost };
}

/** 選手に適用される該当コーチの育成倍率と指導可能特能を取得 */
export function getCoachBonusForPlayer(
  team: Team | undefined,
  player: Player,
): { trainingMult: number; teachAbilityIds: string[] } {
  if (!team || !team.coaches || team.coaches.length === 0) {
    return { trainingMult: 1.0, teachAbilityIds: [] };
  }
  const role: CoachRole =
    player.rosterStatus === 'NI_GUN'
      ? 'FARM'
      : player.primaryPosition === 'P'
        ? 'PITCHING'
        : player.trainingFocus === 'FIELDING' ||
            player.trainingFocus === 'SPEED' ||
            player.trainingFocus === 'SUB_POSITION'
          ? 'FIELDING'
          : 'BATTING';
  const mainCoach = team.coaches.find((c) => c.role === role);
  const subCoach =
    player.rosterStatus === 'NI_GUN'
      ? team.coaches.find((c) => c.role === (player.primaryPosition === 'P' ? 'PITCHING' : 'BATTING'))
      : undefined;

  const multMain = mainCoach ? COACH_RANK_TRAINING_MULT[mainCoach.trainingRank] : 1.0;
  const multSub = subCoach ? (COACH_RANK_TRAINING_MULT[subCoach.trainingRank] - 1) * 0.4 : 0;
  const teachAbilityIds = Array.from(
    new Set([...(mainCoach?.teachAbilityIds ?? []), ...(subCoach?.teachAbilityIds ?? [])]),
  );

  return { trainingMult: multMain + multSub, teachAbilityIds };
}

// =========================================================================
// ウィンターリーグ派遣システム（パワプロ2026準拠：年最大4名・7リーグ）
// =========================================================================

export interface WinterLeagueDef {
  id: WinterLeagueId;
  name: string;
  cost: number; // 万円単位
  unlockHint: string;
  effectSummary: string;
  baseInjuryRisk: number;
  isUnlocked: (team: Team, year: number) => boolean;
}

export const WINTER_LEAGUES: WinterLeagueDef[] = [
  {
    id: 'ASIA',
    name: 'アジアリーグ',
    cost: 5000,
    unlockHint: '条件なし',
    effectSummary: '基礎能力をバランスよく強化',
    baseInjuryRisk: 0.04,
    isUnlocked: () => true,
  },
  {
    id: 'AUSTRALIA',
    name: 'オーストラリアリーグ',
    cost: 10000,
    unlockHint: '条件なし',
    effectSummary: '長所強化＋赤特（マイナス特能）消去チャンス',
    baseInjuryRisk: 0.05,
    isUnlocked: () => true,
  },
  {
    id: 'USA',
    name: 'アメリカリーグ',
    cost: 18000,
    unlockHint: 'ファン35万人以上 または 2年目以降',
    effectSummary: '投：球速大幅UP / 野：パワー・弾道大幅UP',
    baseInjuryRisk: 0.08,
    isUnlocked: (team, year) => team.finance.fanCount >= 35 || year >= 2027,
  },
  {
    id: 'MEXICO',
    name: 'メキシコリーグ',
    cost: 20000,
    unlockHint: 'オーナー評価60以上 または 2年目以降',
    effectSummary: '弱点補強・高安定バランス強化（ケガ率低め）',
    baseInjuryRisk: 0.03,
    isUnlocked: (team, year) => team.finance.ownerSatisfaction >= 60 || year >= 2027,
  },
  {
    id: 'DOMINICA',
    name: 'ドミニカリーグ',
    cost: 22000,
    unlockHint: 'リーグ優勝達成で解放',
    effectSummary: '投：球速・スタミナ特大UP / 野：パワー・走力・肩力特大UP',
    baseInjuryRisk: 0.09,
    isUnlocked: (team) => Boolean(team.hasWonLeague),
  },
  {
    id: 'VENEZUELA',
    name: 'ベネズエラリーグ',
    cost: 24000,
    unlockHint: '日本一達成で解放',
    effectSummary: '投：制球・変化球特大UP / 野：ミート・守備・捕球特大UP',
    baseInjuryRisk: 0.08,
    isUnlocked: (team) => Boolean(team.hasWonJapanSeries),
  },
  {
    id: 'PUERTO_RICO',
    name: 'プエルトリコリーグ',
    cost: 25000,
    unlockHint: 'ファン50万人以上で解放',
    effectSummary: '総合能力特大UP＋青特（特殊能力）習得チャンス',
    baseInjuryRisk: 0.07,
    isUnlocked: (team) => team.finance.fanCount >= 50,
  },
];

export const MAX_WINTER_LEAGUE_PER_YEAR = 4;

/** ウィンターリーグ派遣条件チェック（パワプロ2026準拠） */
export function checkWinterLeagueEligibility(player: Player): { eligible: boolean; reason?: string } {
  if (player.isRetired) return { eligible: false, reason: '引退済み' };
  if (player.isForeign) return { eligible: false, reason: '外国人選手は対象外' };
  if (player.winterLeagueDone) return { eligible: false, reason: '参加済み（生涯1回）' };
  if (player.injuryDays > 0) return { eligible: false, reason: 'ケガ療養中' };
  const phase = getPlayerGrowthPhase(player).phase;
  if (phase !== 'PRE_GROWTH' && phase !== 'GROWTH') {
    return { eligible: false, reason: '全盛期・衰退期は派遣不可' };
  }
  const ovr = calcPlayerOverall(player);
  if (ovr >= 74) {
    return { eligible: false, reason: `既に高能力（総合${ovr}）のため対象外` };
  }
  return { eligible: true };
}

/** ウィンターリーグ派遣を実行し、成長結果（またはケガ中止）を反映する */
export function dispatchPlayerToWinterLeague(
  team: Team,
  player: Player,
  leagueId: WinterLeagueId,
  year: number,
  rng: PRNG,
): { ok: boolean; injured?: boolean; reason?: string; summary?: string } {
  const used = team.winterLeagueUsedCount ?? 0;
  if (used >= MAX_WINTER_LEAGUE_PER_YEAR) {
    return { ok: false, reason: `今年の派遣枠（最大${MAX_WINTER_LEAGUE_PER_YEAR}名）を使い切りました` };
  }
  const league = WINTER_LEAGUES.find((l) => l.id === leagueId);
  if (!league) return { ok: false, reason: '無効な派遣先です' };
  if (!league.isUnlocked(team, year)) {
    return { ok: false, reason: `${league.name}は未解放です（条件：${league.unlockHint}）` };
  }
  const elig = checkWinterLeagueEligibility(player);
  if (!elig.eligible) {
    return { ok: false, reason: elig.reason };
  }
  if (team.finance.funds < league.cost) {
    return { ok: false, reason: `資金が不足しています（必要額：${(league.cost / 10000).toFixed(2)}億円）` };
  }

  team.finance.funds -= league.cost;
  team.finance.yearlyExpense.acquisitions += league.cost;
  team.winterLeagueUsedCount = used + 1;
  player.winterLeagueDone = true;

  // 疲労・医療設備を考慮したケガ判定（パワプロ仕様：ケガすると効果消滅）
  const fatiguePenalty = Math.max(0, player.fatigue - 30) * 0.0025;
  const medReduction = 1 - (team.facilities.medical - 1) * 0.12;
  const injuryProb = clamp((league.baseInjuryRisk + fatiguePenalty) * medReduction, 0.01, 0.25);

  if (rng.chance(injuryProb)) {
    player.injuryDays = rng.int(10, 25);
    player.rosterStatus = 'NI_GUN';
    return {
      ok: true,
      injured: true,
      summary: `【負傷帰国】${player.name}は${league.name}中に負傷（残${player.injuryDays}日）し、育成効果を得られませんでした…`,
    };
  }

  const gains: string[] = [];
  const isP = player.primaryPosition === 'P' && Boolean(player.pitcher);

  if (isP && player.pitcher) {
    const p = player.pitcher;
    const addVel = (n: number) => {
      const before = p.velocity;
      p.velocity = clamp(p.velocity + n, 128, 165);
      if (p.velocity > before) gains.push(`球速+${p.velocity - before}`);
    };
    const addCtrl = (n: number) => {
      const before = p.control;
      p.control = clamp(p.control + n, 15, 99);
      if (p.control > before) gains.push(`コン+${p.control - before}`);
    };
    const addStam = (n: number) => {
      const before = p.stamina;
      p.stamina = clamp(p.stamina + n, 18, 99);
      if (p.stamina > before) gains.push(`スタ+${p.stamina - before}`);
    };
    const addBreak = (n: number) => {
      for (let i = 0; i < n; i++) {
        if (p.pitches.length > 0) {
          const target = rng.pick(p.pitches);
          if (target.level < 7) {
            target.level += 1;
            gains.push(`${PITCH_LABELS[target.type]}Lv${target.level}`);
          }
        }
      }
    };

    switch (leagueId) {
      case 'ASIA':
        addVel(1);
        addCtrl(5);
        addStam(4);
        break;
      case 'AUSTRALIA':
        addVel(2);
        addCtrl(5);
        addBreak(1);
        break;
      case 'USA':
        addVel(rng.int(3, 4));
        addStam(4);
        break;
      case 'MEXICO':
        addVel(2);
        addCtrl(7);
        addStam(6);
        addBreak(1);
        break;
      case 'DOMINICA':
        addVel(rng.int(3, 5));
        addStam(9);
        break;
      case 'VENEZUELA':
        addCtrl(10);
        addBreak(2);
        break;
      case 'PUERTO_RICO':
        addVel(3);
        addCtrl(8);
        addStam(7);
        addBreak(1);
        break;
    }
  } else {
    const b = player.batter;
    const addStat = (key: keyof typeof b, label: string, n: number) => {
      if (key === 'trajectory') return;
      const before = b[key];
      b[key] = clamp(b[key] + n, 15, 99);
      if (b[key] > before) gains.push(`${label}+${b[key] - before}`);
    };

    switch (leagueId) {
      case 'ASIA':
        addStat('contact', 'ミ', 5);
        addStat('power', 'パ', 4);
        addStat('fielding', '守', 4);
        break;
      case 'AUSTRALIA':
        addStat('contact', 'ミ', 5);
        addStat('power', 'パ', 6);
        addStat('speed', '走', 4);
        break;
      case 'USA':
        addStat('power', 'パ', rng.int(9, 12));
        if (b.trajectory < 4 && rng.chance(0.5)) {
          b.trajectory = (b.trajectory + 1) as 1 | 2 | 3 | 4;
          gains.push(`弾道${b.trajectory}`);
        }
        break;
      case 'MEXICO':
        addStat('contact', 'ミ', 7);
        addStat('power', 'パ', 6);
        addStat('speed', '走', 5);
        addStat('fielding', '守', 6);
        break;
      case 'DOMINICA':
        addStat('power', 'パ', 10);
        addStat('speed', '走', 8);
        addStat('arm', '肩', 8);
        break;
      case 'VENEZUELA':
        addStat('contact', 'ミ', 10);
        addStat('fielding', '守', 9);
        addStat('catching', '捕', 8);
        break;
      case 'PUERTO_RICO':
        addStat('contact', 'ミ', 8);
        addStat('power', 'パ', 8);
        addStat('speed', '走', 6);
        addStat('fielding', '守', 6);
        break;
    }
  }

  // オーストラリア・メキシコは赤特消去チャンス
  if (leagueId === 'AUSTRALIA' || leagueId === 'MEXICO') {
    const redIds = player.specialAbilities.filter(
      (id) => SPECIAL_ABILITY_MAP[id]?.tier === 'RED',
    );
    if (redIds.length > 0 && rng.chance(leagueId === 'AUSTRALIA' ? 0.85 : 0.45)) {
      const removed = rng.pick(redIds);
      player.specialAbilities = player.specialAbilities.filter((id) => id !== removed);
      gains.push(`赤特「${SPECIAL_ABILITY_MAP[removed]?.name ?? removed}」消去`);
    }
  }

  // プエルトリコ・ドミニカ・ベネズエラ・アメリカは青特習得チャンス
  if (
    leagueId === 'PUERTO_RICO' ||
    leagueId === 'DOMINICA' ||
    leagueId === 'VENEZUELA' ||
    leagueId === 'USA'
  ) {
    const pool = isP ? PITCHER_TEACHABLE_IDS : BATTER_TEACHABLE_IDS;
    const candidates = pool.filter((id) => !player.specialAbilities.includes(id));
    if (candidates.length > 0 && rng.chance(leagueId === 'PUERTO_RICO' ? 0.8 : 0.4)) {
      const gainedId = rng.pick(candidates);
      player.specialAbilities.push(gainedId);
      gains.push(`特能「${SPECIAL_ABILITY_MAP[gainedId]?.name ?? gainedId}」習得`);
    }
  }

  return {
    ok: true,
    injured: false,
    summary: `【${league.name}帰国】${player.name}が大きく成長！（${gains.join('・') || '基礎力向上'}）`,
  };
}

/** 指定ポジション（OF含む）の守備適性を引き上げる。新規取得時はメッセージを返す */
export function trainPositionFit(
  player: Player,
  target: TrainingTargetPosition,
  points: number,
): { acquiredNew: boolean; newFit: number; label: string } {
  const label = target === 'OF' ? '外野' : POSITION_LABELS[target];
  const current =
    target === 'OF'
      ? getEffectivePositionFit(player, 'CF')
      : (player.positionFit[target] ?? 0);

  const acquiredNew = current === 0;
  // 未習得からの練習は基礎適性48前後からスタートし、以降は段階的に100まで伸ばす
  const nextFit = acquiredNew ? clamp(45 + points * 3, 45, 70) : clamp(current + points * 4, 45, 100);

  if (target === 'OF') {
    player.positionFit.LF = nextFit;
    player.positionFit.CF = nextFit;
    player.positionFit.RF = nextFit;
  } else {
    player.positionFit[target] = nextFit;
  }

  return { acquiredNew, newFit: nextFit, label };
}

/** 投手の指定変化球を習得またはレベルアップさせる */
export function trainSpecificPitch(
  player: Player,
  targetPitch: PitchCategory,
): { learnedNew: boolean; leveledUp: boolean; level: number; label: string } {
  const label = PITCH_LABELS[targetPitch];
  if (!player.pitcher) {
    return { learnedNew: false, leveledUp: false, level: 0, label };
  }

  const existing = player.pitcher.pitches.find((p) => p.type === targetPitch);
  if (existing) {
    if (existing.level < 7) {
      existing.level += 1;
      return { learnedNew: false, leveledUp: true, level: existing.level, label };
    }
    return { learnedNew: false, leveledUp: false, level: existing.level, label };
  }

  // 未習得球種：最大5球種まで新規習得
  if (player.pitcher.pitches.length < 5) {
    player.pitcher.pitches.push({ type: targetPitch, level: 1 });
    return { learnedNew: true, leveledUp: false, level: 1, label };
  }

  // 既に5球種所持している場合は最も低い球種を強化
  const weakest = [...player.pitcher.pitches].sort((a, b) => a.level - b.level)[0];
  if (weakest && weakest.level < 7) {
    weakest.level += 1;
    return {
      learnedNew: false,
      leveledUp: true,
      level: weakest.level,
      label: PITCH_LABELS[weakest.type],
    };
  }
  return { learnedNew: false, leveledUp: false, level: 7, label };
}

/** 適性を持つポジションへメインポジションをコンバートする（適性65以上が必要） */
export function convertMainPosition(
  player: Player,
  target: TrainingTargetPosition,
): { ok: boolean; reason?: string } {
  if (player.primaryPosition === 'P') {
    return { ok: false, reason: '投手は野手へコンバートできません。' };
  }
  const fit =
    target === 'OF'
      ? getEffectivePositionFit(player, 'CF')
      : (player.positionFit[target] ?? 0);
  if (fit < 65) {
    return {
      ok: false,
      reason: 'コンバートするには対象ポジションの適性を65以上にする必要があります。',
    };
  }

  const nextPrimary: Position = target === 'OF' ? 'CF' : target;
  player.primaryPosition = nextPrimary;
  if (target === 'OF') {
    player.positionFit.LF = Math.max(player.positionFit.LF ?? 0, 90);
    player.positionFit.CF = Math.max(player.positionFit.CF ?? 0, 90);
    player.positionFit.RF = Math.max(player.positionFit.RF ?? 0, 90);
  } else {
    player.positionFit[nextPrimary] = Math.max(player.positionFit[nextPrimary] ?? 0, 90);
  }
  return { ok: true };
}

/** 個人練習方針に従って成長を振り分ける */
function applyFocusedGrowth(
  player: Player,
  amount: number,
  rng: PRNG,
  onSpecialProgress?: (title: string, detail: string) => void,
): void {
  if (amount <= 0) return;
  const focus = player.trainingFocus;

  if (player.primaryPosition === 'P' && player.pitcher) {
    const p = player.pitcher;
    switch (focus) {
      case 'VELOCITY':
        if (rng.chance(0.65)) p.velocity = clamp(p.velocity + 1, 128, 165);
        p.control = clamp(p.control + Math.max(0, amount - 1), 15, 99);
        break;
      case 'CONTROL':
        p.control = clamp(p.control + amount + 1, 15, 99);
        break;
      case 'STAMINA':
        p.stamina = clamp(p.stamina + amount + 1, 18, 99);
        break;
      case 'BREAKING':
        if (p.pitches.length > 0) {
          const target = rng.pick(p.pitches);
          target.level = clamp(target.level + 1, 1, 7);
        }
        p.control = clamp(p.control + Math.max(0, amount - 1), 15, 99);
        break;
      case 'PITCH_LEARN': {
        const targetPitch = player.trainingTargetPitch ?? 'FORK';
        const res = trainSpecificPitch(player, targetPitch);
        if (res.learnedNew) {
          onSpecialProgress?.(
            `【新球種習得！】${player.name}が${res.label}を習得！`,
            `指定変化球練習の成果で${res.label}（Lv.${res.level}）を新たに覚えました。`,
          );
        } else if (res.leveledUp && amount >= 2) {
          onSpecialProgress?.(
            `【変化球成長】${player.name}の${res.label}がLv.${res.level}へ！`,
            '指定変化球の磨き込みにより変化量が増しました。',
          );
        }
        break;
      }
      default:
        p.control = clamp(p.control + amount, 15, 99);
        p.stamina = clamp(p.stamina + amount, 18, 99);
        if (rng.chance(0.35)) p.velocity = clamp(p.velocity + 1, 128, 165);
        break;
    }
    return;
  }

  // 野手
  const b = player.batter;
  switch (focus) {
    case 'CONTACT':
      b.contact = clamp(b.contact + amount + 1, 15, 99);
      break;
    case 'POWER':
      b.power = clamp(b.power + amount + 1, 15, 99);
      if (b.power >= 78 && b.trajectory < 4 && rng.chance(0.25)) {
        b.trajectory = (b.trajectory + 1) as 1 | 2 | 3 | 4;
      }
      break;
    case 'SPEED':
      b.speed = clamp(b.speed + amount + 1, 15, 99);
      break;
    case 'FIELDING':
      b.fielding = clamp(b.fielding + amount + 1, 15, 99);
      b.catching = clamp(b.catching + amount, 15, 99);
      break;
    case 'SUB_POSITION': {
      const targetPos = player.trainingTargetPosition ?? 'OF';
      const res = trainPositionFit(player, targetPos, amount);
      b.fielding = clamp(b.fielding + Math.max(0, amount - 1), 15, 99);
      if (res.acquiredNew) {
        onSpecialProgress?.(
          `【サブポジ習得！】${player.name}が${res.label}の守備適性を獲得！`,
          `守備適性練習の成果で${res.label}適性（${res.newFit}）を新たに身につけました。`,
        );
      }
      break;
    }
    default:
      b.contact = clamp(b.contact + amount, 15, 99);
      b.power = clamp(b.power + amount, 15, 99);
      b.speed = clamp(b.speed + Math.max(0, amount - 1), 15, 99);
      b.fielding = clamp(b.fielding + amount, 15, 99);
      break;
  }
}

/**
 * 1日あたりのコンディション更新：
 * - 疲労回復（医療設備Lv反映）
 * - ケガ離脱日数の回復＆高疲労時の新規ケガ発生
 * - 調子の自然変動
 * - シーズン中の個人練習（サブポジ・指定変化球は全年齢で進捗！）＆若手実戦育成＆覚醒イベント
 */
export function processDailyConditionAndTraining(
  state: GameState,
  rng: PRNG,
  dateLabel: string,
  onNews: (item: Omit<NewsItem, 'id'>) => void,
): void {
  for (const player of Object.values(state.players)) {
    if (player.isRetired || !player.teamId) continue;
    const team = state.teams[player.teamId];
    if (!team) continue;

    const medLv = team.facilities.medical;
    const trainLv = team.facilities.training;
    const coachBonus = getCoachBonusForPlayer(team, player);
    const trainMult = (1 + (trainLv - 1) * 0.15) * coachBonus.trainingMult;
    const growthPhase = getPlayerGrowthPhase(player);

    // 1. ケガ回復カウントダウン
    if (player.injuryDays > 0) {
      player.injuryDays = Math.max(0, player.injuryDays - 1);
      player.fatigue = clamp(player.fatigue - (16 + medLv * 2), 0, 100);
      if (player.injuryDays === 0 && player.teamId === state.userTeamId) {
        onNews({
          year: state.year,
          dateLabel,
          category: 'GAME',
          title: `${player.name}がケガから復帰！`,
          detail: '実戦出場が可能になりました。編成画面から1軍登録を確認してください。',
        });
      }
      continue;
    }

    // 2. 高疲労時のケガ発生チェック
    if (player.rosterStatus === 'ICHI_GUN' && player.fatigue >= 82) {
      const baseRisk = (player.fatigue - 78) * 0.0014;
      const medReduction = 1 - (medLv - 1) * 0.15;
      if (rng.chance(baseRisk * medReduction)) {
        const days = rng.int(7, 28);
        player.injuryDays = days;
        player.rosterStatus = 'NI_GUN';
        if (player.teamId === state.userTeamId) {
          onNews({
            year: state.year,
            dateLabel,
            category: 'GAME',
            title: `【負傷離脱】${player.name}が全治約${days}日のケガ`,
            detail: '疲労蓄積により登録抹消されました。休養とローテ調整を検討してください。',
          });
        }
        continue;
      }
    }

    // 3. 疲労回復
    const recovery = (player.primaryPosition === 'P' ? 14 : 10) + (medLv - 1) * 2;
    player.fatigue = clamp(player.fatigue - recovery, 0, 100);

    // 4. 調子ランダム変動
    if (rng.chance(0.12)) {
      const delta = rng.chance(0.5) ? 1 : -1;
      player.condition = clamp(player.condition + delta, -2, 2) as -2 | -1 | 0 | 1 | 2;
    }

    // 5. サブポジ・指定変化球練習はベテラン含め全年齢で進捗（若手はさらに早い）
    const isSpecialDrill =
      player.trainingFocus === 'SUB_POSITION' || player.trainingFocus === 'PITCH_LEARN';
    if (isSpecialDrill) {
      const drillChance = (player.age <= 26 ? 0.026 : 0.018) * trainMult;
      if (rng.chance(drillChance)) {
        applyFocusedGrowth(player, 1, rng, (title, detail) => {
          if (player.teamId === state.userTeamId) {
            onNews({ year: state.year, dateLabel, category: 'RECORD', title, detail });
          }
        });
      }
    } else if (growthPhase.phase === 'GROWTH' || growthPhase.phase === 'PRE_GROWTH') {
      // 成長期は高効率・成長期前は控えめな確率で基礎練習が進捗（2軍＋コーチ育成力を反映）
      const phaseMult = growthPhase.phase === 'GROWTH' ? 1.15 : 0.5;
      const baseGrowthChance = (player.rosterStatus === 'NI_GUN' ? 0.024 : 0.015) * phaseMult;
      if (rng.chance(baseGrowthChance * trainMult)) {
        applyFocusedGrowth(player, 1, rng);
      }
    }

    // 5b. コーチからの特殊能力伝授（低確率：成長期前・成長期の若手優先）
    if (
      (growthPhase.phase === 'PRE_GROWTH' || growthPhase.phase === 'GROWTH') &&
      coachBonus.teachAbilityIds.length > 0 &&
      rng.chance(0.0012 * coachBonus.trainingMult)
    ) {
      const isP = player.primaryPosition === 'P';
      const learnable = coachBonus.teachAbilityIds.filter((id) => {
        const def = SPECIAL_ABILITY_MAP[id];
        return (
          def &&
          def.target === (isP ? 'PITCHER' : 'BATTER') &&
          !player.specialAbilities.includes(id)
        );
      });
      if (learnable.length > 0) {
        const gainedId = rng.pick(learnable);
        player.specialAbilities.push(gainedId);
        if (player.teamId === state.userTeamId) {
          const abName = SPECIAL_ABILITY_MAP[gainedId]?.name ?? gainedId;
          onNews({
            year: state.year,
            dateLabel,
            category: 'RECORD',
            title: `【コーチ指導】${player.name}が「${abName}」を習得！`,
            detail: 'コーチ陣の熱心な指導により新たな特殊能力を身につけました。',
          });
        }
      }
    }

    // 6. 低確率の「覚醒イベント」
    if (!player.awakened && player.age <= 25 && rng.chance(0.00028 * (1 + (trainLv - 1) * 0.12))) {
      player.awakened = true;
      player.potential = clamp(player.potential + 12, 60, 99);
      applyFocusedGrowth(player, 6, rng);
      if (player.primaryPosition === 'P' && player.pitcher) {
        player.pitcher.velocity = clamp(player.pitcher.velocity + rng.int(2, 4), 130, 165);
        player.pitcher.control = clamp(player.pitcher.control + 6, 20, 99);
      } else {
        player.batter.contact = clamp(player.batter.contact + 6, 20, 99);
        player.batter.power = clamp(player.batter.power + 6, 20, 99);
      }
      if (player.teamId === state.userTeamId) {
        onNews({
          year: state.year,
          dateLabel,
          category: 'RECORD',
          title: `【覚醒！】${player.name}（${player.age}歳）が急成長！`,
          detail: '潜在能力が一気に開花し、主要能力が大きく向上しました！',
        });
      }
    }
  }
}

/**
 * オフシーズンの年次成長・加齢衰え処理（成長フェーズ・練習方針・出場経験・練習施設Lv・コーチ育成力反映）
 */
export function applyOffseasonGrowthAndAging(
  player: Player,
  trainingFacilityLv: number,
  rng: PRNG,
  coachTrainingMult = 1.0,
): void {
  const phaseInfo = getPlayerGrowthPhase(player);
  const curve = getAgeCurveDelta(player.age, player.growthType, rng);
  const trainMult = (1 + (trainingFacilityLv - 1) * 0.15) * coachTrainingMult;

  const expBonus =
    player.seasonStats.batting.games >= 50 || player.seasonStats.pitching.games >= 15 ? 1 : 0;

  // サブポジ・指定変化球練習はベテランでもオフに確実に1段階進む
  if (player.trainingFocus === 'SUB_POSITION' || player.trainingFocus === 'PITCH_LEARN') {
    applyFocusedGrowth(player, Math.max(2, Math.round(2 * trainMult)), rng);
  }

  if (curve >= 0) {
    const gain = Math.max(0, Math.round((curve + expBonus) * trainMult));
    applyFocusedGrowth(player, gain, rng);
  } else if (phaseInfo.phase === 'DECLINE_EARLY') {
    // 衰退期前半（パワプロ実測準拠）：身体能力（球速・スタミナ・走力・肩力）から緩やかに低下し、技術系は粘る
    const decline = curve;
    if (player.primaryPosition === 'P' && player.pitcher) {
      player.pitcher.velocity = clamp(player.pitcher.velocity + Math.ceil(decline / 2), 126, 165);
      player.pitcher.stamina = clamp(player.pitcher.stamina + decline, 15, 99);
      if (rng.chance(0.4)) {
        player.pitcher.control = clamp(player.pitcher.control - 1, 15, 99);
      }
    } else {
      player.batter.speed = clamp(player.batter.speed + decline - 1, 15, 99);
      player.batter.arm = clamp(player.batter.arm + Math.ceil(decline * 0.7), 15, 99);
      if (rng.chance(0.45)) {
        player.batter.power = clamp(player.batter.power + Math.ceil(decline * 0.5), 15, 99);
      }
    }
  } else {
    // 衰退期後半：打撃・守備・投手能力すべてが大きく低下
    const decline = curve;
    if (player.primaryPosition === 'P' && player.pitcher) {
      player.pitcher.velocity = clamp(player.pitcher.velocity + Math.ceil(decline * 0.6), 124, 165);
      player.pitcher.stamina = clamp(player.pitcher.stamina + decline - 1, 15, 99);
      player.pitcher.control = clamp(player.pitcher.control + Math.ceil(decline * 0.7), 15, 99);
    } else {
      player.batter.contact = clamp(player.batter.contact + Math.ceil(decline * 0.8), 15, 99);
      player.batter.power = clamp(player.batter.power + decline, 15, 99);
      player.batter.speed = clamp(player.batter.speed + decline - 1, 15, 99);
      player.batter.arm = clamp(player.batter.arm + Math.ceil(decline * 0.8), 15, 99);
      player.batter.fielding = clamp(player.batter.fielding + Math.ceil(decline * 0.8), 15, 99);
    }
  }
}
