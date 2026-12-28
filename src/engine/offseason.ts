import { assignInitialSpecialAbilities } from '../data/abilities';
import {
  FOREIGN_FIRST_INITIALS,
  FOREIGN_LAST_NAMES,
  JP_FIRST_NAMES,
  JP_LAST_NAMES,
} from '../data/names';
import type {
  ContractOfferState,
  DraftProspect,
  FaMarketPlayer,
  ForeignCandidate,
  GameState,
  OffseasonStage,
  OffseasonState,
} from '../types/game';
import {
  createEmptyStatsBundle,
  type BatterAbilities,
  type GrowthType,
  type PitchCategory,
  type PitchEntry,
  type PitcherAbilities,
  type Player,
  type Position,
} from '../types/player';
import { autoManageTeamRoster, getTeamPlayers } from './aiManager';
import { isInDeficitPenalty } from './finance';
import { ensureTeamCoaches, getPlayerGrowthPhase } from './growth';
import {
  assignAbilityType,
  CURRENT_POTENTIALS_VERSION,
  generateInitialPotentials,
} from './potential';
import { clamp, PRNG } from './prng';
import { calcPlayerOverall, formatMoney } from './rank';
import { retirePlayerAndOptionalCoach } from './records';
import { computeLeagueStandings } from './standings';
import type { Coach, CoachRole } from '../types/team';

const PITCH_CATEGORIES: PitchCategory[] = [
  'SLIDER',
  'CURVE',
  'FORK',
  'CHANGEUP',
  'SINKER',
  'CUTTER',
  'SCHUT',
];

const BATTER_POSITIONS: Exclude<Position, 'P'>[] = [
  'C',
  '1B',
  '2B',
  '3B',
  'SS',
  'LF',
  'CF',
  'RF',
];

/** パワプロ準拠の不可逆ストーブリーグ日程順（FA・自由契約・外国人を完全分離） */
export const OFFSEASON_STAGE_ORDER: OffseasonStage[] = [
  'DRAFT',
  'CONTRACTS',
  'FA',
  'FREE_AGENTS',
  'FOREIGN_PLAYERS',
  'WINTER_LEAGUE',
  'SPRING_CAMP',
];

export const OFFSEASON_STAGE_META: Record<
  OffseasonStage,
  { dateLabel: string; title: string; shortLabel: string; desc: string }
> = {
  DRAFT: {
    dateLabel: '10月下旬',
    title: 'ドラフト会議',
    shortLabel: 'ドラフト',
    desc: '1位抽選〜5巡指名',
  },
  CONTRACTS: {
    dateLabel: '11月上旬',
    title: '契約更改',
    shortLabel: '契約更改',
    desc: '年俸交渉・戦力外通告',
  },
  FA: {
    dateLabel: '11月下旬',
    title: 'FA交渉',
    shortLabel: 'FA交渉',
    desc: 'FA宣言選手の獲得交渉',
  },
  FREE_AGENTS: {
    dateLabel: '12月上旬',
    title: '自由契約獲得',
    shortLabel: '自由契約',
    desc: '戦力外選手の獲得',
  },
  FOREIGN_PLAYERS: {
    dateLabel: '12月中旬',
    title: '外国人獲得',
    shortLabel: '外国人',
    desc: '新外国人助っ人の獲得',
  },
  WINTER_LEAGUE: {
    dateLabel: '12月下旬',
    title: 'ウィンターL',
    shortLabel: 'WL派遣',
    desc: '若手海外派遣（年最大4名）',
  },
  SPRING_CAMP: {
    dateLabel: '2月',
    title: '春季キャンプ',
    shortLabel: 'キャンプ',
    desc: '急成長発表・最終トレード',
  },
};

/**
 * ⑦ 現実同様の「7月31日 補強期限」判定（トレード・新外国人獲得・自由契約獲得）
 * - オフシーズン（ストーブリーグ）：補強可能
 * - レギュラーシーズン（143試合制）：7月31日まで補強可能、8月1日以降は終了
 * - レギュラーシーズン（60試合制）：45試合消化（75%・7/31相当）まで補強可能、以降は終了
 * - ポストシーズン／ゲームオーバー：補強不可
 */
export function getAcquisitionDeadlineStatus(state: GameState): {
  allowed: boolean;
  deadlineLabel: string;
  reason?: string;
} {
  if (state.phase === 'OFF_SEASON') {
    return { allowed: true, deadlineLabel: 'オフシーズン補強期間' };
  }
  if (state.phase !== 'REGULAR_SEASON') {
    return {
      allowed: false,
      deadlineLabel: '7月31日 補強期限終了',
      reason: 'ポストシーズン中はトレード・外国人獲得などの補強はできません。',
    };
  }

  const nextGame = state.schedule.find(
    (g) => g.dateIndex === state.currentDateIndex && !g.played,
  );
  const label = nextGame?.dateLabel ?? '9/30';
  const month = Number(label.split('/')[0] ?? 9);

  if (state.config.gamesPerSeason === 143) {
    if (month >= 8) {
      return {
        allowed: false,
        deadlineLabel: '7月31日 補強期限終了',
        reason: `補強期限（7月31日）を過ぎているため、現在（${label}）はトレード・新外国人・自由契約の補強はできません。`,
      };
    }
    return { allowed: true, deadlineLabel: '補強期限：7月31日まで' };
  }

  // 60試合短縮モード：カレンダー上8月到達 または 45試合目（75%）超過で7/31相当締切
  if (month >= 8 || state.currentDateIndex >= 45) {
    return {
      allowed: false,
      deadlineLabel: '補強期限終了（7/31相当）',
      reason: '短縮シーズンの補強期限（45試合消化＝7/31相当）を過ぎたため、今季の補強は締め切られました。',
    };
  }
  const remainGames = Math.max(0, 45 - state.currentDateIndex);
  return { allowed: true, deadlineLabel: `補強期限：残り約${remainGames}試合（7/31相当）` };
}

/** ドラフト契約金（巡目別・万円） */
export const DRAFT_SIGNING_BONUSES: Record<number, number> = {
  1: 10000, // 1億円
  2: 6000, // 6,000万円
  3: 4000, // 4,000万円
  4: 2500, // 2,500万円
  5: 1500, // 1,500万円
};

/** チーム内で未使用の背番号を割り当てる */
function assignFreeUniformNumber(teamId: string, players: Record<string, Player>, rng: PRNG): number {
  const used = new Set(
    getTeamPlayers(teamId, players).map((p) => p.uniformNumber),
  );
  for (let i = 0; i < 120; i++) {
    const n = rng.int(1, 99);
    if (!used.has(n)) return n;
  }
  return rng.int(100, 199);
}

/** 既存選手と重複しない名前を生成 */
function generateUniqueName(
  rng: PRNG,
  isForeign: boolean,
  existingPlayers: Record<string, Player>,
  extraUsed: Set<string>,
): string {
  const used = new Set<string>(extraUsed);
  for (const p of Object.values(existingPlayers)) used.add(p.name);
  for (let i = 0; i < 40; i++) {
    const name = isForeign
      ? `${rng.pick(FOREIGN_FIRST_INITIALS)}${rng.pick(FOREIGN_LAST_NAMES)}`
      : `${rng.pick(JP_LAST_NAMES)} ${rng.pick(JP_FIRST_NAMES)}`;
    if (!used.has(name)) {
      extraUsed.add(name);
      return name;
    }
  }
  const fallback = isForeign
    ? `${rng.pick(FOREIGN_FIRST_INITIALS)}${rng.pick(FOREIGN_LAST_NAMES)}${rng.int(2, 9)}`
    : `${rng.pick(JP_LAST_NAMES)} ${rng.pick(JP_FIRST_NAMES)}`;
  extraUsed.add(fallback);
  return fallback;
}

/** 新人・助っ人選手の共通生成ヘルパー */
function buildGeneratedPlayer(params: {
  id: string;
  name: string;
  isForeign: boolean;
  age: number;
  primaryPosition: Position;
  baseAbility: number;
  growthType: GrowthType;
  year: number;
  isStarPotential: boolean;
  rng: PRNG;
}): Player {
  const { id, name, isForeign, age, primaryPosition, baseAbility, growthType, year, isStarPotential, rng } = params;
  const isPitcher = primaryPosition === 'P';
  const throwHand = rng.chance(isPitcher ? 0.3 : 0.2) ? 'L' : 'R';
  const batHand = isPitcher
    ? throwHand
    : rng.chance(0.08)
      ? 'S'
      : rng.chance(0.42)
        ? 'L'
        : 'R';

  const batter: BatterAbilities = isPitcher
    ? {
        trajectory: 1,
        contact: clamp(Math.round(rng.normal(22, 6)), 12, 42),
        power: clamp(Math.round(rng.normal(24, 7)), 12, 46),
        speed: clamp(Math.round(rng.normal(38, 8)), 20, 62),
        arm: clamp(Math.round(rng.normal(68, 8)), 45, 88),
        fielding: clamp(Math.round(rng.normal(52, 8)), 30, 75),
        catching: clamp(Math.round(rng.normal(50, 8)), 30, 75),
      }
    : {
        trajectory: clamp(Math.round(rng.normal(baseAbility >= 64 ? 3 : 2.3, 0.7)), 1, 4) as 1 | 2 | 3 | 4,
        contact: clamp(Math.round(rng.normal(baseAbility, 10)), 25, 92),
        power: clamp(
          Math.round(
            rng.normal(
              baseAbility + (isForeign ? 10 : primaryPosition === '1B' || primaryPosition === '3B' ? 6 : -2),
              11,
            ),
          ),
          25,
          96,
        ),
        speed: clamp(
          Math.round(
            rng.normal(
              baseAbility + (primaryPosition === 'CF' || primaryPosition === 'SS' ? 8 : primaryPosition === 'C' ? -10 : 0),
              11,
            ),
          ),
          22,
          95,
        ),
        arm: clamp(Math.round(rng.normal(baseAbility + 2, 10)), 30, 92),
        fielding: clamp(
          Math.round(
            rng.normal(
              baseAbility + (primaryPosition === 'SS' || primaryPosition === 'C' ? 5 : isForeign ? -6 : 0),
              10,
            ),
          ),
          25,
          92,
        ),
        catching: clamp(Math.round(rng.normal(baseAbility - 2, 10)), 25, 90),
      };

  let pitcher: PitcherAbilities | undefined;
  if (isPitcher) {
    const isStarter = rng.chance(0.55);
    const numPitches = baseAbility >= 66 ? rng.int(3, 4) : rng.int(2, 3);
    const selectedCats = rng.shuffle(PITCH_CATEGORIES).slice(0, numPitches);
    const pitches: PitchEntry[] = selectedCats.map((type, idx) => ({
      type,
      level: clamp(Math.round(rng.normal(idx === 0 ? (baseAbility - 32) / 9 : (baseAbility - 42) / 10, 1.0)), 1, 7),
    }));
    pitcher = {
      velocity: clamp(Math.round(rng.normal(136 + baseAbility * 0.2 + (isForeign ? 4 : 0), 3.6)), 134, 163),
      control: clamp(Math.round(rng.normal(baseAbility + (isForeign ? -4 : 1), 10)), 25, 92),
      stamina: clamp(Math.round(rng.normal(isStarter ? baseAbility + 8 : baseAbility - 12, 10)), 28, 94),
      pitches,
      starterFit: isStarter ? rng.int(75, 100) : rng.int(20, 55),
      relieverFit: isStarter ? rng.int(45, 78) : rng.int(78, 100),
      closerFit: !isStarter && rng.chance(0.35) ? rng.int(75, 96) : rng.int(15, 55),
    };
  }

  const positionFit: Partial<Record<Position, number>> =
    primaryPosition === 'LF' || primaryPosition === 'CF' || primaryPosition === 'RF'
      ? { LF: 100, CF: 100, RF: 100 }
      : { [primaryPosition]: 100 };

  if (!isPitcher && rng.chance(0.4)) {
    const sub = rng.pick(BATTER_POSITIONS.filter((pos) => pos !== primaryPosition));
    if (sub === 'LF' || sub === 'CF' || sub === 'RF') {
      positionFit.LF = Math.max(positionFit.LF ?? 0, 70);
      positionFit.CF = Math.max(positionFit.CF ?? 0, 70);
      positionFit.RF = Math.max(positionFit.RF ?? 0, 70);
    } else {
      positionFit[sub] = rng.int(58, 82);
    }
  }

  const player: Player = {
    id,
    name,
    teamId: null,
    isForeign,
    isRetired: false,
    uniformNumber: rng.int(1, 99),
    age,
    proYears: isForeign ? 1 : 0,
    throwHand,
    batHand,
    primaryPosition,
    positionFit,
    batter,
    pitcher,
    specialAbilities: [],
    condition: 0,
    fatigue: 0,
    injuryDays: 0,
    growthType,
    potential: clamp(Math.round(rng.normal(isStarPotential ? 84 : 68, 9)), 48, 99),
    trainingFocus: 'BALANCED',
    awakened: false,
    salary: isForeign ? Math.round((clamp(baseAbility * 200, 6000, 26000)) / 500) * 500 : 1000,
    contractYearsLeft: 1,
    popularity: clamp(Math.round(baseAbility * 0.65), 15, 85),
    faPoints: 0,
    rosterStatus: 'NI_GUN',
    seasonStats: createEmptyStatsBundle(),
    careerStats: createEmptyStatsBundle(),
    yearlyHistory: [],
  };

  player.specialAbilities = assignInitialSpecialAbilities(rng, player, isStarPotential);
  player.abilityType = assignAbilityType(player, rng);
  player.potentials = generateInitialPotentials(player, rng, {
    isRookie: !isForeign,
  });
  player.potentialsVersion = CURRENT_POTENTIALS_VERSION;
  player.initialAbilities = {
    recordedYear: year,
    batter: { ...player.batter },
    pitcher: player.pitcher
      ? {
          velocity: player.pitcher.velocity,
          control: player.pitcher.control,
          stamina: player.pitcher.stamina,
          pitches: player.pitcher.pitches.map((pt) => ({ ...pt })),
        }
      : undefined,
  };
  return player;
}

/** ドラフト候補生の二つ名を能力から自動付与 */
function pickProspectNickname(player: Player, grade: DraftProspect['scoutGrade']): string {
  if (player.primaryPosition === 'P' && player.pitcher) {
    if (grade === 'S') return '世代No.1の怪物右腕'.replace('右', player.throwHand === 'L' ? '左' : '右');
    if (player.pitcher.velocity >= 152) return '剛速球の豪腕';
    if (player.pitcher.pitches.reduce((s, x) => s + x.level, 0) >= 10) return '魔球操る技巧派';
    if (player.pitcher.control >= 68) return '精密機械';
    if (player.pitcher.stamina >= 72) return '完投型エース候補';
    return '将来性豊かな好投手';
  }
  if (grade === 'S') return '10年に1人の逸材';
  if (player.batter.power >= 72) return '和製大砲候補';
  if (player.batter.speed >= 76) return '球界屈指の韋駄天';
  if (player.batter.contact >= 70) return '安打製造機候補';
  if (player.batter.fielding >= 72) return 'ゴールデングラブ候補';
  return 'センス抜群の好打者';
}

/**
 * ドラフト候補生64名を生成（高卒・大卒・社会人・現実的バランス）
 * - 評価S（怪物級）は2〜3年に1〜2人程度（毎年 0名:45%, 1名:40%, 2名:15%）
 * - 評価Aは4〜6名、評価Bは14〜18名、残りは評価C（一部に高潜在・隠れ潜在の原石）
 */
export function generateDraftProspects(
  state: GameState,
  rng: PRNG,
  count = 64,
): DraftProspect[] {
  const usedNames = new Set<string>();
  const prospects: DraftProspect[] = [];

  const sRoll = rng.next();
  const sQuota = sRoll < 0.45 ? 0 : sRoll < 0.85 ? 1 : 2;
  const aQuota = rng.int(4, 6);
  const bQuota = rng.int(14, 18);

  const tierList: Array<'S' | 'A' | 'B' | 'C'> = [];
  for (let i = 0; i < count; i++) {
    if (i < sQuota) tierList.push('S');
    else if (i < sQuota + aQuota) tierList.push('A');
    else if (i < sQuota + aQuota + bQuota) tierList.push('B');
    else tierList.push('C');
  }
  const shuffledTiers = rng.shuffle(tierList);

  for (let i = 0; i < count; i++) {
    const isPitcher = i < Math.round(count * 0.48);
    const primaryPosition: Position = isPitcher ? 'P' : rng.pick(BATTER_POSITIONS);
    const origin: DraftProspect['origin'] = rng.pick([
      'HIGH_SCHOOL',
      'HIGH_SCHOOL',
      'UNIVERSITY',
      'UNIVERSITY',
      'INDUSTRIAL',
    ]);
    const age = origin === 'HIGH_SCHOOL' ? 18 : origin === 'UNIVERSITY' ? 22 : rng.int(23, 25);

    // 高卒は早熟〜普通寄り＋原石枠、大卒・社会人は普通〜晩成が出やすい
    const growthType: GrowthType =
      origin === 'HIGH_SCHOOL'
        ? rng.pick(['SUPER_EARLY', 'EARLY', 'EARLY', 'NORMAL', 'NORMAL', 'LATE'])
        : rng.pick(['NORMAL', 'NORMAL', 'LATE', 'LATE', 'SUPER_LATE', 'EARLY']);

    const tier = shuffledTiers[i];
    const originReadyBonus =
      origin === 'INDUSTRIAL' ? 3 : origin === 'UNIVERSITY' ? 2 : -3;
    const baseAbility =
      tier === 'S'
        ? rng.int(62, 67) + originReadyBonus
        : tier === 'A'
          ? rng.int(55, 60) + originReadyBonus
          : tier === 'B'
            ? rng.int(47, 53) + originReadyBonus
            : rng.int(37, 45) + originReadyBonus;

    const id = `DR_${state.year}_${String(i + 1).padStart(3, '0')}`;
    const name = generateUniqueName(rng, false, state.players, usedNames);
    const player = buildGeneratedPlayer({
      id,
      name,
      isForeign: false,
      age,
      primaryPosition,
      baseAbility,
      growthType,
      year: state.year + 1,
      isStarPotential: tier === 'S' || (tier === 'A' && rng.chance(0.45)),
      rng,
    });

    // S枠以外の能力が極端に高くなり過ぎないよう現実範囲に抑える
    if (tier !== 'S' && player.primaryPosition === 'P' && player.pitcher) {
      player.pitcher.control = Math.min(player.pitcher.control, tier === 'A' ? 70 : 62);
      player.pitcher.stamina = Math.min(player.pitcher.stamina, tier === 'A' ? 74 : 66);
      player.pitcher.velocity = Math.min(player.pitcher.velocity, tier === 'A' ? 153 : 149);
    } else if (tier !== 'S') {
      const cap = tier === 'A' ? 72 : tier === 'B' ? 64 : 58;
      player.batter.contact = Math.min(player.batter.contact, cap);
      player.batter.power = Math.min(player.batter.power, cap + 3);
    }

    const scoutGrade: DraftProspect['scoutGrade'] = tier;
    player.salary =
      scoutGrade === 'S' ? 1500 : scoutGrade === 'A' ? 1200 : scoutGrade === 'B' ? 900 : 600;

    prospects.push({
      id,
      origin,
      nickname: pickProspectNickname(player, scoutGrade),
      scoutGrade,
      player,
      draftedByTeamId: null,
      draftRound: null,
    });
  }

  // スカウト評価・総合力順に並べる
  const gradeRank = { S: 0, A: 1, B: 2, C: 3 };
  prospects.sort(
    (a, b) =>
      gradeRank[a.scoutGrade] - gradeRank[b.scoutGrade] ||
      calcPlayerOverall(b.player) - calcPlayerOverall(a.player),
  );
  return prospects;
}

/** 助っ人外国人候補10名（投手5・野手5）を生成（スカウト網Lvで品質向上） */
export function generateForeignCandidates(
  state: GameState,
  scoutingLv: number,
  rng: PRNG,
  nonce = 0,
): ForeignCandidate[] {
  const usedNames = new Set<string>();
  const candidates: ForeignCandidate[] = [];
  const scoutBonus = (scoutingLv - 1) * 2.2;

  for (let i = 0; i < 10; i++) {
    const isPitcher = i < 5;
    const primaryPosition: Position = isPitcher ? 'P' : rng.pick(['1B', '3B', 'LF', 'RF', 'CF']);
    const age = rng.int(25, 32);
    const baseAbility = clamp(Math.round(rng.normal(66 + scoutBonus, 7.2)), 52, 82);
    const id = `FR_${state.year}_${nonce}_${i + 1}_${rng.int(100, 999)}`;
    const name = generateUniqueName(rng, true, state.players, usedNames);
    const player = buildGeneratedPlayer({
      id,
      name,
      isForeign: true,
      age,
      primaryPosition,
      baseAbility,
      growthType: rng.pick(['EARLY', 'NORMAL', 'NORMAL', 'LATE']),
      year: state.year,
      isStarPotential: baseAbility >= 74,
      rng,
    });
    const ovr = calcPlayerOverall(player);
    const signingFee = Math.round(clamp((ovr - 40) * 550, 7000, 32000) / 500) * 500;
    player.salary = Math.round((signingFee * 0.75) / 500) * 500;

    const scoutReport = isPitcher
      ? player.pitcher!.velocity >= 154
        ? '154km超の剛速球が武器の即戦力助っ人'
        : '変化球と安定感で試合を作れる優良外国人'
      : player.batter.power >= 78
        ? '一発長打で流れを変える大砲候補'
        : '広角に打ち分けるバランスの良い中軸候補';

    candidates.push({
      id,
      signingFee,
      scoutReport,
      player,
      signed: false,
    });
  }

  candidates.sort((a, b) => calcPlayerOverall(b.player) - calcPlayerOverall(a.player));
  return candidates;
}

/** 契約更改の要求年俸を算出（今季成績＋総合力＋年齢） */
export function calcDemandedSalary(player: Player): number {
  const ovr = calcPlayerOverall(player);
  const sb = player.seasonStats.batting;
  const sp = player.seasonStats.pitching;

  let perfFactor = 1.0;
  if (player.primaryPosition === 'P') {
    const era = sp.outsPitched > 0 ? (sp.earnedRuns * 27) / sp.outsPitched : 4.2;
    if (sp.wins >= 10 || sp.saves >= 20 || sp.holds >= 20) perfFactor = 1.28;
    else if (sp.outsPitched >= 120 && era <= 3.2) perfFactor = 1.18;
    else if (sp.games === 0) perfFactor = 0.85;
    else if (era >= 5.2) perfFactor = 0.88;
  } else {
    const avg = sb.ab > 0 ? sb.hits / sb.ab : 0.24;
    if (sb.hr >= 20 || (sb.ab >= 200 && avg >= 0.3)) perfFactor = 1.3;
    else if (sb.ab >= 180 && avg >= 0.27) perfFactor = 1.15;
    else if (sb.games === 0) perfFactor = 0.85;
    else if (sb.ab >= 100 && avg < 0.21) perfFactor = 0.88;
  }

  const baseTarget = Math.max(
    550,
    Math.round((Math.pow(Math.max(0, ovr - 35), 2.15) * 4.2) / 50) * 50,
  );
  const blended = player.salary * 0.55 + baseTarget * 0.45 * perfFactor;
  const rounded = Math.max(500, Math.round(blended / 50) * 50);
  // 現実的な上下限（-30%〜+80%）
  return clamp(
    rounded,
    Math.max(500, Math.round((player.salary * 0.7) / 50) * 50),
    Math.round((player.salary * 1.8) / 50) * 50,
  );
}

/** オフシーズン状態を生成・補完する（シーズン中でも助っ人候補のみ先行補完可能） */
export function ensureOffseasonState(state: GameState, forceRebuildForOffseason = false): OffseasonState {
  if (
    state.offseason &&
    !forceRebuildForOffseason &&
    state.offseason.year === state.year
  ) {
    // 既存セーブ互換：新フィールドが未定義なら補完
    if (!state.offseason.stage) {
      state.offseason.stage = state.offseason.draftCompleted
        ? state.offseason.contractsCompleted
          ? 'FA'
          : 'CONTRACTS'
        : 'DRAFT';
    }
    if (!Array.isArray(state.offseason.completedStages)) {
      state.offseason.completedStages = [];
    }
    if (!Array.isArray(state.offseason.preEntryGrowthEvents)) {
      state.offseason.preEntryGrowthEvents = [];
    }
    return state.offseason;
  }

  const rng = new PRNG(state.seed ^ (state.year * 2654435761));
  const userTeam = state.teams[state.userTeamId];
  const scoutingLv = userTeam?.facilities.scouting ?? 1;

  const isOff = state.phase === 'OFF_SEASON';
  const draftProspects = isOff ? generateDraftProspects(state, rng, 64) : [];

  // 自球団の契約更改リスト
  const contracts: Record<string, ContractOfferState> = {};
  if (isOff) {
    for (const p of getTeamPlayers(state.userTeamId, state.players)) {
      contracts[p.id] = {
        playerId: p.id,
        currentSalary: p.salary,
        demandedSalary: calcDemandedSalary(p),
        resolved: false,
      };
    }
  }

  // FA市場（他11球団の主力から6〜8名がFA宣言）
  const faMarket: FaMarketPlayer[] = [];
  if (isOff) {
    const otherStars = Object.values(state.players)
      .filter(
        (p) =>
          !p.isRetired &&
          p.teamId &&
          p.teamId !== state.userTeamId &&
          !p.isForeign &&
          p.age >= 27 &&
          p.age <= 35 &&
          calcPlayerOverall(p) >= 65,
      )
      .sort((a, b) => calcPlayerOverall(b) - calcPlayerOverall(a));

    const pickedFa = rng.shuffle(otherStars.slice(0, 32)).slice(0, 8);
    for (const p of pickedFa) {
      const rank: FaMarketPlayer['rank'] =
        p.salary >= 15000 ? 'A' : p.salary >= 7000 ? 'B' : 'C';
      const demandedSalary = Math.round((calcDemandedSalary(p) * 1.15) / 100) * 100;
      const compensationFee =
        rank === 'A'
          ? Math.round((p.salary * 0.5) / 100) * 100
          : rank === 'B'
            ? Math.round((p.salary * 0.3) / 100) * 100
            : 0;
      faMarket.push({
        playerId: p.id,
        fromTeamId: p.teamId!,
        rank,
        demandedSalary,
        compensationFee,
        signedByTeamId: null,
      });
    }
  }

  // 自由契約（トライアウト）市場：他球団の低迷ベテランを数名放出
  const freeAgentPoolIds: string[] = [];
  if (isOff) {
    const releaseCandidates = Object.values(state.players)
      .filter(
        (p) =>
          !p.isRetired &&
          p.teamId &&
          p.teamId !== state.userTeamId &&
          p.rosterStatus === 'NI_GUN' &&
          p.age >= 28 &&
          calcPlayerOverall(p) <= 56 &&
          !faMarket.some((f) => f.playerId === p.id),
      );
    for (const p of rng.shuffle(releaseCandidates).slice(0, 10)) {
      p.teamId = null;
      p.salary = Math.max(500, Math.round((p.salary * 0.5) / 50) * 50);
      freeAgentPoolIds.push(p.id);
    }
  }

  const foreignCandidates = generateForeignCandidates(state, scoutingLv, rng, 0);

  const offseason: OffseasonState = {
    year: state.year,
    stage: isOff ? 'DRAFT' : 'SPRING_CAMP',
    completedStages: [],
    preEntryGrowthEvents: [],
    draftProspects,
    draftRound: isOff ? 1 : 0,
    draftCompleted: !isOff,
    draftLog: [],
    contracts,
    contractsCompleted: !isOff,
    faMarket,
    freeAgentPoolIds,
    foreignCandidates,
  };

  state.offseason = offseason;
  state.seed = rng.getSeed();
  return offseason;
}

// =========================================================================
// 1. ドラフト会議エンジン（1巡目競合抽選＋2〜5巡目ウェーバー）
// =========================================================================

/** 球団のドラフト順（前季下位から）を算出 */
function getDraftOrderTeamIds(state: GameState): string[] {
  const cu = computeLeagueStandings(state, 'CU');
  const pf = computeLeagueStandings(state, 'PF');
  const combined = [...cu, ...pf].sort((a, b) => a.winPct - b.winPct);
  return combined.map((r) => r.teamId);
}

/** 候補生を正式に球団へ入団登録する */
function enrollDraftedProspect(
  state: GameState,
  prospect: DraftProspect,
  teamId: string,
  round: number,
  rng: PRNG,
): void {
  prospect.draftedByTeamId = teamId;
  prospect.draftRound = round;
  const newPlayer: Player = structuredClone(prospect.player);
  newPlayer.teamId = teamId;
  newPlayer.proYears = 1;
  newPlayer.rosterStatus = 'NI_GUN';
  newPlayer.uniformNumber = assignFreeUniformNumber(teamId, state.players, rng);
  state.players[newPlayer.id] = newPlayer;

  const bonus = DRAFT_SIGNING_BONUSES[round] ?? 1500;
  const team = state.teams[teamId];
  if (team) {
    team.finance.funds -= bonus;
    team.finance.yearlyExpense.acquisitions += bonus;
  }
}

/**
 * ユーザーのドラフト指名を実行する。
 * - 1巡目：他11球団と同時入札 → 競合発生時は抽選！外れた場合は外れ1位を再指名可能。
 * - 2〜5巡目：ユーザー指名＋他11球団の同巡指名を一括進行。
 */
export function submitUserDraftPick(
  state: GameState,
  prospectId: string,
): { ok: boolean; wonLottery?: boolean; completed?: boolean; message: string } {
  const off = ensureOffseasonState(state);
  if (off.draftCompleted || off.draftRound === 0) {
    return { ok: false, message: 'ドラフト会議は既に終了しています' };
  }
  const target = off.draftProspects.find((p) => p.id === prospectId);
  if (!target || target.draftedByTeamId) {
    return { ok: false, message: '既に指名済み、または無効な候補生です' };
  }

  const rng = new PRNG(state.seed);
  const round = off.draftRound;
  const userTeam = state.teams[state.userTeamId];
  const otherTeamIds = getDraftOrderTeamIds(state).filter((id) => id !== state.userTeamId);

  // 1巡目：同時入札＆競合抽選システム
  if (round === 1) {
    const alreadyPickedTeamIds = new Set(
      off.draftProspects
        .filter((p) => p.draftRound === 1 && p.draftedByTeamId)
        .map((p) => p.draftedByTeamId!),
    );
    const activeCpuTeams = otherTeamIds.filter((id) => !alreadyPickedTeamIds.has(id));
    const available = off.draftProspects.filter((p) => !p.draftedByTeamId);

    // 各球団の入札先を決定（CPUは上位6名のS/A評価、特に捕手・強投手を好む）
    const bids = new Map<string, string[]>();
    const addBid = (pid: string, tid: string) => {
      const list = bids.get(pid) ?? [];
      list.push(tid);
      bids.set(pid, list);
    };
    addBid(target.id, state.userTeamId);

    const topPool = available.slice(0, Math.min(10, available.length));
    for (const cpuId of activeCpuTeams) {
      // S評価なら競合しやすくする
      const choice =
        topPool.length > 0
          ? rng.pick(topPool.slice(0, Math.min(6, topPool.length)))
          : available[0];
      if (choice) addBid(choice.id, cpuId);
    }

    const userContenders = bids.get(target.id) ?? [state.userTeamId];
    let userWon = true;

    for (const [pid, contenders] of bids.entries()) {
      const pr = off.draftProspects.find((x) => x.id === pid);
      if (!pr || pr.draftedByTeamId) continue;
      const winnerTeamId = contenders.length === 1 ? contenders[0] : rng.pick(contenders);
      enrollDraftedProspect(state, pr, winnerTeamId, 1, rng);

      if (pid === target.id) {
        userWon = winnerTeamId === state.userTeamId;
        if (contenders.length > 1) {
          off.draftLog.unshift(
            userWon
              ? `【1位抽選的中！】${contenders.length}球団競合の末、${userTeam.shortName}が${pr.player.name}の交渉権を獲得！`
              : `【1位抽選外れ】${contenders.length}球団競合で${state.teams[winnerTeamId].shortName}が${pr.player.name}を獲得。外れ1位を指名してください。`,
          );
        } else {
          off.draftLog.unshift(
            `【1位単独指名】${userTeam.shortName}が${pr.player.name}を単独指名で獲得！`,
          );
        }
      }
    }

    if (!userWon) {
      state.seed = rng.getSeed();
      return {
        ok: true,
        wonLottery: false,
        completed: false,
        message: `${userContenders.length}球団競合の抽選に外れました…外れ1位候補を指名してください！`,
      };
    }

    // 抽選外れのCPU球団も外れ1位を確定させて2巡目へ進む
    const remainingCpu = otherTeamIds.filter(
      (id) => !off.draftProspects.some((p) => p.draftRound === 1 && p.draftedByTeamId === id),
    );
    for (const cpuId of remainingCpu) {
      const nextBest = off.draftProspects.find((p) => !p.draftedByTeamId);
      if (nextBest) enrollDraftedProspect(state, nextBest, cpuId, 1, rng);
    }

    off.draftRound = 2;
    state.seed = rng.getSeed();
    return {
      ok: true,
      wonLottery: true,
      completed: false,
      message:
        userContenders.length > 1
          ? `${userContenders.length}球団競合を制し、${target.player.name}の交渉権を獲得しました！`
          : `${target.player.name}を1位単独指名で獲得しました！`,
    };
  }

  // 2〜5巡目：ユーザー指名＋他球団指名
  enrollDraftedProspect(state, target, state.userTeamId, round, rng);
  off.draftLog.unshift(`【${round}位指名】${userTeam.shortName}が${target.player.name}を指名`);

  const cpuOrder = round % 2 === 0 ? otherTeamIds : [...otherTeamIds].reverse();
  for (const cpuId of cpuOrder) {
    const remaining = off.draftProspects.filter((p) => !p.draftedByTeamId);
    if (remaining.length === 0) break;
    const pick = rng.pick(remaining.slice(0, Math.min(3, remaining.length)));
    enrollDraftedProspect(state, pick, cpuId, round, rng);
  }

  if (round >= 5) {
    off.draftRound = 0;
    off.draftCompleted = true;
    off.draftLog.unshift('全5巡のドラフト会議が終了しました！');
    state.seed = rng.getSeed();
    return {
      ok: true,
      completed: true,
      message: `${round}位で${target.player.name}を指名！ドラフト会議が終了しました。`,
    };
  }

  off.draftRound = round + 1;
  state.seed = rng.getSeed();
  return {
    ok: true,
    completed: false,
    message: `${round}位で${target.player.name}を指名しました（次は${round + 1}巡目）`,
  };
}

/** ユーザーがドラフト選択終了を選んだ場合、残り巡目のCPU指名を自動完了する */
export function finishDraftConference(state: GameState): void {
  const off = ensureOffseasonState(state);
  if (off.draftCompleted) return;
  const rng = new PRNG(state.seed);
  const otherTeamIds = getDraftOrderTeamIds(state).filter((id) => id !== state.userTeamId);

  for (let r = Math.max(1, off.draftRound); r <= 5; r++) {
    for (const cpuId of otherTeamIds) {
      const already = off.draftProspects.some((p) => p.draftRound === r && p.draftedByTeamId === cpuId);
      if (already) continue;
      const nextBest = off.draftProspects.find((p) => !p.draftedByTeamId);
      if (nextBest) enrollDraftedProspect(state, nextBest, cpuId, r, rng);
    }
  }
  off.draftRound = 0;
  off.draftCompleted = true;
  off.draftLog.unshift('自球団は選択終了しました（ドラフト会議終了）');
  state.seed = rng.getSeed();
}

// =========================================================================
// 2. 契約更改・戦力外通告
// =========================================================================

export function negotiatePlayerContract(
  state: GameState,
  playerId: string,
  offerSalary: number,
): { ok: boolean; agreed: boolean; message: string } {
  const off = ensureOffseasonState(state);
  const entry = off.contracts[playerId];
  const player = state.players[playerId];
  if (!entry || !player || player.teamId !== state.userTeamId) {
    return { ok: false, agreed: false, message: '対象選手が見つかりません' };
  }
  const roundedOffer = Math.max(500, Math.round(offerSalary / 50) * 50);
  const ratio = roundedOffer / Math.max(500, entry.demandedSalary);

  // 要求の92%以上なら即合意、80〜91%は確率合意、80%未満は保留（再交渉必要）
  const rng = new PRNG(state.seed);
  const agreed = ratio >= 0.92 ? true : ratio >= 0.8 ? rng.chance((ratio - 0.72) * 4.5) : false;
  state.seed = rng.getSeed();

  if (!agreed) {
    return {
      ok: true,
      agreed: false,
      message: `${player.name}は提示額（${formatMoney(roundedOffer)}）を保留しました。もう少し上乗せが必要です。`,
    };
  }

  player.salary = roundedOffer;
  entry.resolved = true;
  entry.decision = 'RENEWED';
  entry.agreedSalary = roundedOffer;

  if (Object.values(off.contracts).every((c) => c.resolved)) {
    off.contractsCompleted = true;
  }

  return {
    ok: true,
    agreed: true,
    message: `${player.name}と年俸 ${formatMoney(roundedOffer)} で契約更改しました！`,
  };
}

export function releaseUserPlayer(
  state: GameState,
  playerId: string,
): { ok: boolean; message: string } {
  const off = ensureOffseasonState(state);
  const player = state.players[playerId];
  if (!player || player.teamId !== state.userTeamId) {
    return { ok: false, message: '自球団の選手ではありません' };
  }
  const teamRoster = getTeamPlayers(state.userTeamId, state.players);
  if (teamRoster.length <= 36) {
    return { ok: false, message: '支配下選手数が最低ライン（36名）のためこれ以上放出できません' };
  }

  const team = state.teams[state.userTeamId];
  player.teamId = null;
  player.rosterStatus = 'NI_GUN';
  team.rotation = team.rotation.filter((id) => id !== playerId);
  if (team.relieverRoles.closerId === playerId) team.relieverRoles.closerId = null;
  team.relieverRoles.setupIds = team.relieverRoles.setupIds.filter((id) => id !== playerId);
  team.relieverRoles.middleIds = team.relieverRoles.middleIds.filter((id) => id !== playerId);

  if (off.contracts[playerId]) {
    off.contracts[playerId].resolved = true;
    off.contracts[playerId].decision = 'RELEASED';
  }
  if (!off.freeAgentPoolIds.includes(playerId)) {
    off.freeAgentPoolIds.unshift(playerId);
  }
  if (Object.values(off.contracts).every((c) => c.resolved)) {
    off.contractsCompleted = true;
  }

  return {
    ok: true,
    message: `${player.name}へ戦力外通告を行いました（自由契約市場へ移動）`,
  };
}

export function renewAllRemainingContracts(state: GameState): number {
  const off = ensureOffseasonState(state);
  let count = 0;
  for (const entry of Object.values(off.contracts)) {
    if (entry.resolved) continue;
    const p = state.players[entry.playerId];
    if (!p || p.teamId !== state.userTeamId) {
      entry.resolved = true;
      continue;
    }
    p.salary = entry.demandedSalary;
    entry.resolved = true;
    entry.decision = 'RENEWED';
    entry.agreedSalary = entry.demandedSalary;
    count += 1;
  }
  off.contractsCompleted = true;
  return count;
}

/** 契約更改の一括確定用・選手別予定アクション */
export interface ContractBatchPlan {
  playerId: string;
  action: 'RENEW' | 'RELEASE' | 'TO_COACH';
  offerSalary?: number;
  coachRole?: CoachRole;
}

/**
 * ② 契約更改の全体決定（一括確定）エンジン
 * - 選手ごとの「更改 / 自由契約 / 監督・コーチ転身」＋「外部監督・コーチ交代」を検証のうえ一括確定する。
 * - 保留が発生した場合は保留選手IDを返し、保留選手のみ再交渉して再確定可能。
 */
export function commitContractDecisions(
  state: GameState,
  plans: ContractBatchPlan[],
  coachChanges: Coach[] = [],
): {
  ok: boolean;
  renewedCount: number;
  releasedCount: number;
  convertedCount: number;
  coachChangedCount: number;
  holdoutIds: string[];
  message: string;
} {
  const off = ensureOffseasonState(state);
  const team = state.teams[state.userTeamId];
  const currentRoster = getTeamPlayers(state.userTeamId, state.players);

  // 未確定の選手のみ処理対象
  const activePlans = plans.filter((pl) => {
    const entry = off.contracts[pl.playerId];
    const p = state.players[pl.playerId];
    return Boolean(entry && !entry.resolved && p && p.teamId === state.userTeamId && !p.isRetired);
  });

  // 1. 支配下最低人数（36名）チェック
  const departureCount = activePlans.filter(
    (pl) => pl.action === 'RELEASE' || pl.action === 'TO_COACH',
  ).length;
  if (currentRoster.length - departureCount < 36) {
    return {
      ok: false,
      renewedCount: 0,
      releasedCount: 0,
      convertedCount: 0,
      coachChangedCount: 0,
      holdoutIds: [],
      message: `戦力外・転身が多すぎます（支配下最低36名必要・残${currentRoster.length - departureCount}名）`,
    };
  }

  // 2. 監督・コーチ転身の年齢条件チェック（30歳以上）
  for (const pl of activePlans) {
    if (pl.action === 'TO_COACH') {
      const p = state.players[pl.playerId];
      if (!pl.coachRole) {
        return {
          ok: false,
          renewedCount: 0,
          releasedCount: 0,
          convertedCount: 0,
          coachChangedCount: 0,
          holdoutIds: [],
          message: `${p?.name ?? '選手'}の転身先役職を指定してください`,
        };
      }
      if (p && p.age < 30) {
        return {
          ok: false,
          renewedCount: 0,
          releasedCount: 0,
          convertedCount: 0,
          coachChangedCount: 0,
          holdoutIds: [],
          message: `${p.name}（${p.age}歳）は30歳未満のため監督・コーチ転身できません`,
        };
      }
    }
  }

  // 3. 外部監督・コーチ交代の契約金合計チェック
  const totalCoachFee = coachChanges.reduce((s, c) => s + Math.round(c.salary * 0.5), 0);
  if (totalCoachFee > 0 && team.finance.funds < totalCoachFee) {
    return {
      ok: false,
      renewedCount: 0,
      releasedCount: 0,
      convertedCount: 0,
      coachChangedCount: 0,
      holdoutIds: [],
      message: `監督・コーチ交代の契約金（計${formatMoney(totalCoachFee)}）が不足しています`,
    };
  }

  // 4. 外部監督・コーチ交代を反映（選手転身より先に実行することで、選手転身が同一役職なら転身を優先）
  let coachChangedCount = 0;
  if (coachChanges.length > 0) {
    const coaches = ensureTeamCoaches(team, state.year);
    for (const cand of coachChanges) {
      const fee = Math.round(cand.salary * 0.5);
      team.finance.funds -= fee;
      team.finance.yearlyExpense.staff += fee;
      const idx = coaches.findIndex((c) => c.role === cand.role);
      const hired: Coach = { ...cand, yearsInTeam: 1 };
      if (idx >= 0) coaches[idx] = hired;
      else coaches.push(hired);
      coachChangedCount += 1;
    }
    team.coaches = coaches;
  }

  // 5. 選手ごとの処理（転身 → 自由契約 → 更改）
  let renewedCount = 0;
  let releasedCount = 0;
  let convertedCount = 0;
  const holdoutIds: string[] = [];

  for (const pl of activePlans) {
    const entry = off.contracts[pl.playerId];
    if (!entry || entry.resolved) continue;

    if (pl.action === 'TO_COACH' && pl.coachRole) {
      const res = retirePlayerAndOptionalCoach(state, pl.playerId, pl.coachRole);
      if (res.ok) {
        entry.resolved = true;
        entry.decision = 'RETIRED';
        convertedCount += 1;
      }
    } else if (pl.action === 'RELEASE') {
      const res = releaseUserPlayer(state, pl.playerId);
      if (res.ok) {
        releasedCount += 1;
      }
    } else {
      const offer = pl.offerSalary ?? entry.demandedSalary;
      const res = negotiatePlayerContract(state, pl.playerId, offer);
      if (res.ok && res.agreed) {
        renewedCount += 1;
      } else {
        holdoutIds.push(pl.playerId);
      }
    }
  }

  if (Object.values(off.contracts).every((c) => c.resolved)) {
    off.contractsCompleted = true;
  }

  const parts: string[] = [];
  if (renewedCount > 0) parts.push(`更改${renewedCount}名`);
  if (releasedCount > 0) parts.push(`戦力外${releasedCount}名`);
  if (convertedCount > 0) parts.push(`首脳陣転身${convertedCount}名`);
  if (coachChangedCount > 0) parts.push(`監督/コーチ交代${coachChangedCount}名`);
  if (holdoutIds.length > 0) parts.push(`保留${holdoutIds.length}名（再提示が必要）`);

  return {
    ok: true,
    renewedCount,
    releasedCount,
    convertedCount,
    coachChangedCount,
    holdoutIds,
    message: parts.length > 0 ? `契約確定：${parts.join('・')}` : '変更対象はありませんでした',
  };
}

// =========================================================================
// 3. FA交渉 ＆ 自由契約獲得
// =========================================================================

export function negotiateFaSigning(
  state: GameState,
  playerId: string,
  offerSalary: number,
): { ok: boolean; signed: boolean; message: string } {
  const off = ensureOffseasonState(state);
  const team = state.teams[state.userTeamId];
  if (isInDeficitPenalty(team)) {
    return { ok: false, signed: false, message: '赤字経営ペナルティ中のためFA補強はできません' };
  }
  const entry = off.faMarket.find((f) => f.playerId === playerId);
  const player = state.players[playerId];
  if (!entry || !player || entry.signedByTeamId) {
    return { ok: false, signed: false, message: '既に契約済み、または無効なFA選手です' };
  }

  const totalInitialCost = offerSalary + entry.compensationFee;
  if (team.finance.funds < totalInitialCost) {
    return {
      ok: false,
      signed: false,
      message: `資金が不足しています（初年度年俸＋補償金：${formatMoney(totalInitialCost)}）`,
    };
  }

  const rng = new PRNG(state.seed);
  const ratio = offerSalary / Math.max(1000, entry.demandedSalary);
  const fanBonus = (team.finance.fanCount - 30) * 0.005;
  const acceptProb = clamp((ratio - 0.85) * 2.4 + fanBonus, 0.1, 0.96);
  const won = rng.chance(acceptProb);

  if (won) {
    const oldTeam = state.teams[entry.fromTeamId];
    if (oldTeam && entry.compensationFee > 0) {
      oldTeam.finance.funds += entry.compensationFee;
    }
    team.finance.funds -= totalInitialCost;
    team.finance.yearlyExpense.acquisitions += totalInitialCost;

    player.teamId = state.userTeamId;
    player.salary = offerSalary;
    player.rosterStatus = 'NI_GUN';
    player.uniformNumber = assignFreeUniformNumber(state.userTeamId, state.players, rng);
    entry.signedByTeamId = state.userTeamId;

    // 元球団のローテ・役割から除外
    if (oldTeam) {
      oldTeam.rotation = oldTeam.rotation.filter((id) => id !== playerId);
      if (oldTeam.relieverRoles.closerId === playerId) oldTeam.relieverRoles.closerId = null;
      oldTeam.relieverRoles.setupIds = oldTeam.relieverRoles.setupIds.filter((id) => id !== playerId);
      oldTeam.relieverRoles.middleIds = oldTeam.relieverRoles.middleIds.filter((id) => id !== playerId);
    }

    state.seed = rng.getSeed();
    return {
      ok: true,
      signed: true,
      message: `【FA獲得成功！】${player.name}（${formatMoney(offerSalary)}）の入団が決定しました！`,
    };
  }

  // 失敗：元球団残留または他球団へ移籍
  const rivalIds = Object.keys(state.teams).filter((id) => id !== state.userTeamId);
  const destId = rng.chance(0.55) ? entry.fromTeamId : rng.pick(rivalIds);
  entry.signedByTeamId = destId;
  player.teamId = destId;
  state.seed = rng.getSeed();
  return {
    ok: true,
    signed: false,
    message: `交渉決裂…${player.name}は${state.teams[destId].name}と契約しました。`,
  };
}

export function signFreeAgentPlayer(
  state: GameState,
  playerId: string,
): { ok: boolean; message: string } {
  const deadline = getAcquisitionDeadlineStatus(state);
  if (!deadline.allowed) {
    return { ok: false, message: deadline.reason ?? '補強期限を過ぎているため獲得できません' };
  }
  const off = ensureOffseasonState(state);
  const player = state.players[playerId];
  if (!player || player.teamId !== null || !off.freeAgentPoolIds.includes(playerId)) {
    return { ok: false, message: '獲得可能な自由契約選手ではありません' };
  }
  const team = state.teams[state.userTeamId];
  const cost = Math.max(500, Math.min(player.salary, 1500));
  if (team.finance.funds < cost) {
    return { ok: false, message: `資金が不足しています（必要額：${formatMoney(cost)}）` };
  }

  const rng = new PRNG(state.seed);
  team.finance.funds -= cost;
  team.finance.yearlyExpense.acquisitions += cost;
  player.teamId = state.userTeamId;
  player.salary = cost;
  player.rosterStatus = 'NI_GUN';
  player.uniformNumber = assignFreeUniformNumber(state.userTeamId, state.players, rng);
  off.freeAgentPoolIds = off.freeAgentPoolIds.filter((id) => id !== playerId);
  state.seed = rng.getSeed();

  return {
    ok: true,
    message: `自由契約の${player.name}を年俸 ${formatMoney(cost)} で獲得しました！`,
  };
}

// =========================================================================
// 4. トレード交渉（シーズン中・オフシーズン両対応）
// =========================================================================

/** トレード査定用の選手価値スコア */
export function evaluateTradeValue(player: Player): number {
  const ovr = calcPlayerOverall(player);
  const phase = getPlayerGrowthPhase(player).phase;
  const phaseMult =
    phase === 'PRE_GROWTH'
      ? 1.18
      : phase === 'GROWTH'
        ? 1.24
        : phase === 'PEAK'
          ? 1.05
          : phase === 'DECLINE_EARLY'
            ? 0.72
            : 0.45;
  const ageFactor = clamp(1.25 - Math.max(0, player.age - 22) * 0.032, 0.45, 1.28);
  const potBonus = (player.potential - 60) * 0.45;
  const posBonus = player.primaryPosition === 'C' || player.primaryPosition === 'SS' ? 6 : 0;
  return Math.max(10, Math.round((ovr * phaseMult * ageFactor + potBonus + posBonus) * 10) / 10);
}

/** トレード成立見込みの判定（UI表示＆実行共通） */
export function assessTradeProposal(
  offerPlayers: Player[],
  targetPlayer: Player,
): {
  offerScore: number;
  targetScore: number;
  ratio: number;
  verdict: 'LIKELY' | 'FAIR' | 'TOUGH' | 'REJECT';
  label: string;
} {
  const offerScore = offerPlayers.reduce((sum, p) => sum + evaluateTradeValue(p), 0);
  const targetScore = evaluateTradeValue(targetPlayer);
  // 2対1トレードは若干ディスカウント（スター1人と控え2人の不自然な成立を防止）
  const effectiveOffer = offerPlayers.length >= 2 ? offerScore * 0.86 : offerScore;
  const ratio = targetScore > 0 ? effectiveOffer / targetScore : 0;

  if (ratio >= 1.08) {
    return { offerScore, targetScore, ratio, verdict: 'LIKELY', label: '◎ 成立濃厚' };
  }
  if (ratio >= 0.94) {
    return { offerScore, targetScore, ratio, verdict: 'FAIR', label: '○ 交渉可能' };
  }
  if (ratio >= 0.8) {
    return { offerScore, targetScore, ratio, verdict: 'TOUGH', label: '△ 相手は難色' };
  }
  return { offerScore, targetScore, ratio, verdict: 'REJECT', label: '× 釣り合い不足' };
}

export function executeTradeProposal(
  state: GameState,
  offerPlayerIds: string[],
  targetTeamId: string,
  targetPlayerId: string,
): { ok: boolean; accepted: boolean; message: string } {
  const deadline = getAcquisitionDeadlineStatus(state);
  if (!deadline.allowed) {
    return {
      ok: false,
      accepted: false,
      message: deadline.reason ?? '補強期限（7月31日）を過ぎているためトレードできません',
    };
  }
  if (offerPlayerIds.length === 0 || offerPlayerIds.length > 2) {
    return { ok: false, accepted: false, message: '放出選手は1〜2名選択してください' };
  }
  const targetPlayer = state.players[targetPlayerId];
  if (!targetPlayer || targetPlayer.teamId !== targetTeamId || targetTeamId === state.userTeamId) {
    return { ok: false, accepted: false, message: '獲得対象選手が無効です' };
  }
  const offerPlayers = offerPlayerIds
    .map((id) => state.players[id])
    .filter((p): p is Player => Boolean(p && p.teamId === state.userTeamId && !p.isRetired));
  if (offerPlayers.length !== offerPlayerIds.length) {
    return { ok: false, accepted: false, message: '自球団の選手を選択してください' };
  }

  const assessment = assessTradeProposal(offerPlayers, targetPlayer);
  const rng = new PRNG(state.seed);
  const acceptProb =
    assessment.verdict === 'LIKELY'
      ? 0.95
      : assessment.verdict === 'FAIR'
        ? 0.65
        : assessment.verdict === 'TOUGH'
          ? 0.2
          : 0.0;
  const accepted = rng.chance(acceptProb);

  if (!accepted) {
    state.seed = rng.getSeed();
    return {
      ok: true,
      accepted: false,
      message: `${state.teams[targetTeamId].name}からトレードを断られました（評価：${assessment.label}）`,
    };
  }

  // トレード成立！所属・背番号・1軍枠を安全に移行
  const userTeam = state.teams[state.userTeamId];
  const oppTeam = state.teams[targetTeamId];

  const cleanFromTeam = (teamId: string, pid: string) => {
    const t = state.teams[teamId];
    t.rotation = t.rotation.filter((id) => id !== pid);
    if (t.relieverRoles.closerId === pid) t.relieverRoles.closerId = null;
    t.relieverRoles.setupIds = t.relieverRoles.setupIds.filter((id) => id !== pid);
    t.relieverRoles.middleIds = t.relieverRoles.middleIds.filter((id) => id !== pid);
  };

  for (const op of offerPlayers) {
    cleanFromTeam(state.userTeamId, op.id);
    op.teamId = targetTeamId;
    op.rosterStatus = 'NI_GUN';
    op.uniformNumber = assignFreeUniformNumber(targetTeamId, state.players, rng);
  }

  cleanFromTeam(targetTeamId, targetPlayer.id);
  targetPlayer.teamId = state.userTeamId;
  targetPlayer.rosterStatus = 'NI_GUN';
  targetPlayer.uniformNumber = assignFreeUniformNumber(state.userTeamId, state.players, rng);

  // 相手球団は再編成
  autoManageTeamRoster(oppTeam, state.players);
  state.seed = rng.getSeed();

  const offerNames = offerPlayers.map((p) => p.name).join('・');
  return {
    ok: true,
    accepted: true,
    message: `【トレード成立！】${userTeam.shortName}（${offerNames}）⇄ ${oppTeam.shortName}（${targetPlayer.name}）`,
  };
}

// =========================================================================
// 5. 助っ人外国人獲得 ＆ 現地視察リスト更新
// =========================================================================

export const FOREIGN_SCOUT_REFRESH_COST = 2000; // 2,000万円

export function signForeignCandidate(
  state: GameState,
  candidateId: string,
): { ok: boolean; message: string } {
  const deadline = getAcquisitionDeadlineStatus(state);
  if (!deadline.allowed) {
    return {
      ok: false,
      message: deadline.reason ?? '補強期限（7月31日）を過ぎているため新外国人を獲得できません',
    };
  }
  const off = ensureOffseasonState(state);
  const team = state.teams[state.userTeamId];
  if (isInDeficitPenalty(team)) {
    return { ok: false, message: '赤字経営ペナルティ中のため助っ人外国人は獲得できません' };
  }
  const cand = off.foreignCandidates.find((c) => c.id === candidateId);
  if (!cand || cand.signed) {
    return { ok: false, message: '既に獲得済み、または無効な候補です' };
  }
  if (team.finance.funds < cand.signingFee) {
    return { ok: false, message: `資金が不足しています（必要額：${formatMoney(cand.signingFee)}）` };
  }

  const rng = new PRNG(state.seed);
  team.finance.funds -= cand.signingFee;
  team.finance.yearlyExpense.acquisitions += cand.signingFee;
  cand.signed = true;

  const newPlayer: Player = structuredClone(cand.player);
  newPlayer.teamId = state.userTeamId;
  newPlayer.rosterStatus = 'NI_GUN';
  newPlayer.uniformNumber = assignFreeUniformNumber(state.userTeamId, state.players, rng);
  state.players[newPlayer.id] = newPlayer;
  state.seed = rng.getSeed();

  return {
    ok: true,
    message: `【助っ人入団！】${newPlayer.name}（${formatMoney(cand.signingFee)}）を獲得しました！編成の1・2軍から昇格できます。`,
  };
}

export function refreshForeignCandidates(state: GameState): { ok: boolean; message: string } {
  const deadline = getAcquisitionDeadlineStatus(state);
  if (!deadline.allowed) {
    return {
      ok: false,
      message: deadline.reason ?? '補強期限（7月31日）を過ぎているため現地視察はできません',
    };
  }
  const off = ensureOffseasonState(state);
  const team = state.teams[state.userTeamId];
  if (team.finance.funds < FOREIGN_SCOUT_REFRESH_COST) {
    return { ok: false, message: `現地視察費（${formatMoney(FOREIGN_SCOUT_REFRESH_COST)}）が不足しています` };
  }
  const rng = new PRNG(state.seed);
  team.finance.funds -= FOREIGN_SCOUT_REFRESH_COST;
  team.finance.yearlyExpense.acquisitions += FOREIGN_SCOUT_REFRESH_COST;
  off.foreignCandidates = generateForeignCandidates(
    state,
    team.facilities.scouting,
    rng,
    rng.int(1, 999),
  );
  state.seed = rng.getSeed();
  return { ok: true, message: '新たな助っ人外国人候補10名をリストアップしました！' };
}

// =========================================================================
// 6. パワプロ準拠：ストーブリーグ不可逆進行 ＆「入団前の急成長」イベント
// =========================================================================

/** 未契約FA選手をCPU球団（元球団残留または他球団移籍）へ自動確定させる */
function finalizeRemainingFaMarket(state: GameState, rng: PRNG): void {
  const off = ensureOffseasonState(state);
  const allTeamIds = Object.keys(state.teams);
  for (const fa of off.faMarket) {
    if (fa.signedByTeamId) continue;
    const p = state.players[fa.playerId];
    if (!p) continue;
    const candidates = allTeamIds.filter((id) => id !== state.userTeamId);
    const destId = rng.chance(0.55) ? fa.fromTeamId : rng.pick(candidates);
    fa.signedByTeamId = destId;
    p.teamId = destId;
    p.salary = fa.demandedSalary;
  }
}

/**
 * パワプロ2026準拠：「入団前の急成長」イベント（春季キャンプ直前に発生）
 * - 条件：前季順位がBクラス（4位以下）かつドラフト4位以下指名の新人（ウィンターリーグ未参加）
 * - 下位指名ルーキーがプロ入り直前に大きく能力底上げされるロマンイベント
 */
export function triggerPreEntryRapidGrowth(state: GameState, rng: PRNG): string[] {
  const off = ensureOffseasonState(state);
  const events: string[] = [];

  const cu = computeLeagueStandings(state, 'CU');
  const pf = computeLeagueStandings(state, 'PF');
  const rankMap = new Map<string, number>();
  for (const row of [...cu, ...pf]) {
    rankMap.set(row.teamId, row.rank);
  }

  // Bクラス（4位以下）球団の4位・5位指名ルーキーを抽出（WL参加済みは除外）
  const eligibleRookies: Array<{ prospect: DraftProspect; teamRank: number }> = [];
  for (const pr of off.draftProspects) {
    if (!pr.draftedByTeamId || !pr.draftRound || pr.draftRound < 4) continue;
    const teamRank = rankMap.get(pr.draftedByTeamId) ?? 3;
    if (teamRank < 4) continue;
    const player = state.players[pr.id];
    if (!player || player.winterLeagueDone) continue;
    eligibleRookies.push({ prospect: pr, teamRank });
  }

  if (eligibleRookies.length === 0) return events;

  // 自球団がBクラスで4位以下指名していれば優先枠として高確率（最下位85% / 5位70% / 4位55%）で選出
  const userCandidates = eligibleRookies.filter(
    (e) => e.prospect.draftedByTeamId === state.userTeamId,
  );
  const chosen: DraftProspect[] = [];

  if (userCandidates.length > 0) {
    const uRank = userCandidates[0].teamRank;
    const prob = uRank >= 6 ? 0.85 : uRank === 5 ? 0.7 : 0.55;
    if (rng.chance(prob)) {
      chosen.push(rng.pick(userCandidates).prospect);
    }
  }

  // リーグ全体で最大2名まで選出
  const otherCandidates = rng.shuffle(
    eligibleRookies.filter((e) => !chosen.includes(e.prospect)),
  );
  for (const cand of otherCandidates) {
    if (chosen.length >= 2) break;
    if (rng.chance(0.45)) chosen.push(cand.prospect);
  }

  for (const pr of chosen) {
    const p = state.players[pr.id];
    const team = pr.draftedByTeamId ? state.teams[pr.draftedByTeamId] : null;
    if (!p || !team) continue;

    p.potential = clamp(p.potential + 14, 72, 99);
    const gains: string[] = [];
    if (p.primaryPosition === 'P' && p.pitcher) {
      const vGain = rng.int(4, 6);
      const cGain = rng.int(10, 14);
      const sGain = rng.int(9, 13);
      p.pitcher.velocity = clamp(p.pitcher.velocity + vGain, 132, 165);
      p.pitcher.control = clamp(p.pitcher.control + cGain, 20, 99);
      p.pitcher.stamina = clamp(p.pitcher.stamina + sGain, 20, 99);
      if (p.pitcher.pitches.length > 0) {
        p.pitcher.pitches[0].level = clamp(p.pitcher.pitches[0].level + 1, 1, 7);
      }
      gains.push(`球速+${vGain}`, `コン+${cGain}`, `スタ+${sGain}`);
    } else {
      const mGain = rng.int(10, 15);
      const pGain = rng.int(10, 15);
      const spGain = rng.int(7, 11);
      const fGain = rng.int(7, 11);
      p.batter.contact = clamp(p.batter.contact + mGain, 20, 99);
      p.batter.power = clamp(p.batter.power + pGain, 20, 99);
      p.batter.speed = clamp(p.batter.speed + spGain, 20, 99);
      p.batter.fielding = clamp(p.batter.fielding + fGain, 20, 99);
      gains.push(`ミ+${mGain}`, `パ+${pGain}`, `走+${spGain}`, `守+${fGain}`);
    }

    const msg = `【入団前の急成長！】${team.shortName}・ドラフト${pr.draftRound}位 ${p.name}（${p.age}歳）が入団直前に急成長！（${gains.join('・')}）`;
    events.push(msg);
    state.news.unshift({
      id: `pre_growth_${state.year}_${p.id}`,
      year: state.year,
      dateLabel: '春季キャンプ前',
      category: 'RECORD',
      title: msg,
      detail: '前季Bクラス球団の下位指名ルーキーがオフの猛練習で大化けしました！',
    });
  }

  if (state.news.length > 80) state.news.length = 80;
  off.preEntryGrowthEvents = events;
  return events;
}

/**
 * ストーブリーグの日程を次のステージへ不可逆的に進める。
 * 戻ることはできず、未完了の締切処理（CPUドラフト・未更改一括更改・未契約FA決定・入団前急成長）を自動精算する。
 */
export function advanceOffseasonStage(state: GameState): {
  ok: boolean;
  nextStage: OffseasonStage;
  message: string;
  preEntryEvents?: string[];
} {
  const off = ensureOffseasonState(state);
  const currentIdx = OFFSEASON_STAGE_ORDER.indexOf(off.stage);
  if (currentIdx < 0 || currentIdx >= OFFSEASON_STAGE_ORDER.length - 1) {
    return {
      ok: false,
      nextStage: off.stage,
      message: 'すでに春季キャンプ（最終日程）に到達しています',
    };
  }

  const rng = new PRNG(state.seed);
  const finishedStage = off.stage;

  // 各ステージ終了時の不可逆な締切処理
  if (finishedStage === 'DRAFT' && !off.draftCompleted) {
    finishDraftConference(state);
  } else if (finishedStage === 'CONTRACTS' && !off.contractsCompleted) {
    renewAllRemainingContracts(state);
  } else if (finishedStage === 'FA') {
    finalizeRemainingFaMarket(state, rng);
  }

  if (!off.completedStages.includes(finishedStage)) {
    off.completedStages.push(finishedStage);
  }

  const nextStage = OFFSEASON_STAGE_ORDER[currentIdx + 1];
  off.stage = nextStage;

  let preEntryEvents: string[] | undefined;
  if (nextStage === 'SPRING_CAMP') {
    preEntryEvents = triggerPreEntryRapidGrowth(state, rng);
  }

  state.seed = rng.getSeed();
  const meta = OFFSEASON_STAGE_META[nextStage];
  return {
    ok: true,
    nextStage,
    message: `${meta.dateLabel}「${meta.title}」へ進みました`,
    preEntryEvents,
  };
}
