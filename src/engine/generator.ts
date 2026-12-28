import { assignInitialSpecialAbilities } from '../data/abilities';
import {
  FOREIGN_FIRST_INITIALS,
  FOREIGN_LAST_NAMES,
  JP_FIRST_NAMES,
  JP_LAST_NAMES,
} from '../data/names';
import { TEAM_MASTERS, type TeamMaster } from '../data/teams';
import type { GameConfig, GameState } from '../types/game';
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
import {
  createEmptyExpense,
  createEmptyIncome,
  type Team,
} from '../types/team';
import { autoManageTeamRoster } from './aiManager';
import { generateInitialCoaches } from './growth';
import { ensureOffseasonState } from './offseason';
import {
  assignAbilityType,
  CURRENT_POTENTIALS_VERSION,
  generateInitialPotentials,
} from './potential';
import { clamp, PRNG } from './prng';
import { calcPlayerOverall } from './rank';
import { generateRegularSeasonSchedule } from './schedule';

const PITCH_CATEGORIES: PitchCategory[] = [
  'SLIDER',
  'CURVE',
  'FORK',
  'CHANGEUP',
  'SINKER',
  'CUTTER',
  'SCHUT',
];

const GROWTH_TYPES: GrowthType[] = [
  'SUPER_EARLY',
  'EARLY',
  'EARLY',
  'NORMAL',
  'NORMAL',
  'NORMAL',
  'LATE',
  'LATE',
  'SUPER_LATE',
];

type PlayerTier = 'STAR' | 'REGULAR' | 'BACKUP' | 'PROSPECT';

/** 一意な選手名を生成 */
function generatePlayerName(rng: PRNG, isForeign: boolean, usedNames: Set<string>): string {
  for (let i = 0; i < 40; i++) {
    const name = isForeign
      ? `${rng.pick(FOREIGN_FIRST_INITIALS)}${rng.pick(FOREIGN_LAST_NAMES)}`
      : `${rng.pick(JP_LAST_NAMES)} ${rng.pick(JP_FIRST_NAMES)}`;
    if (!usedNames.has(name)) {
      usedNames.add(name);
      return name;
    }
  }
  const fallback = isForeign
    ? `${rng.pick(FOREIGN_FIRST_INITIALS)}${rng.pick(FOREIGN_LAST_NAMES)}${rng.int(2, 9)}`
    : `${rng.pick(JP_LAST_NAMES)} ${rng.pick(JP_FIRST_NAMES)}`;
  usedNames.add(fallback);
  return fallback;
}

/** 野手能力を生成 */
function generateBatterAbilities(
  rng: PRNG,
  position: Position,
  tier: PlayerTier,
  teamBias: number,
  isPitcher: boolean,
): BatterAbilities {
  if (isPitcher) {
    return {
      trajectory: rng.chance(0.15) ? 2 : 1,
      contact: clamp(Math.round(rng.normal(22, 8)), 10, 48),
      power: clamp(Math.round(rng.normal(24, 9)), 10, 52),
      speed: clamp(Math.round(rng.normal(38, 10)), 18, 68),
      arm: clamp(Math.round(rng.normal(66, 10)), 40, 90),
      fielding: clamp(Math.round(rng.normal(52, 10)), 30, 80),
      catching: clamp(Math.round(rng.normal(50, 10)), 30, 80),
    };
  }

  const tierBase: Record<PlayerTier, number> = {
    STAR: 76,
    REGULAR: 63,
    BACKUP: 53,
    PROSPECT: 44,
  };
  const base = tierBase[tier] + teamBias * 1.1;

  // ポジションごとの能力傾向
  const posMod: Record<Position, { c: number; p: number; s: number; a: number; f: number }> = {
    P: { c: -30, p: -30, s: -10, a: 10, f: 0 },
    C: { c: -3, p: -2, s: -12, a: 10, f: 6 },
    '1B': { c: 3, p: 10, s: -10, a: -6, f: -5 },
    '2B': { c: 2, p: -6, s: 7, a: 0, f: 8 },
    '3B': { c: 1, p: 8, s: -4, a: 6, f: -2 },
    SS: { c: 0, p: -7, s: 8, a: 6, f: 10 },
    LF: { c: 2, p: 7, s: 1, a: -2, f: -3 },
    CF: { c: 1, p: -2, s: 11, a: 3, f: 7 },
    RF: { c: 2, p: 6, s: 2, a: 8, f: 0 },
  };
  const mod = posMod[position];

  const contact = clamp(Math.round(rng.normal(base + mod.c, 9)), 20, 96);
  const power = clamp(Math.round(rng.normal(base + mod.p, 11)), 20, 97);
  const speed = clamp(Math.round(rng.normal(base + mod.s, 11)), 20, 96);
  const arm = clamp(Math.round(rng.normal(base + mod.a, 9)), 25, 95);
  const fielding = clamp(Math.round(rng.normal(base + mod.f, 9)), 25, 95);
  const catching = clamp(Math.round(rng.normal(base, 9)), 25, 95);

  let trajectory: 1 | 2 | 3 | 4 = 2;
  if (power >= 80) trajectory = rng.chance(0.55) ? 4 : 3;
  else if (power >= 64) trajectory = rng.chance(0.65) ? 3 : 2;
  else if (power <= 42 && rng.chance(0.35)) trajectory = 1;

  return { trajectory, contact, power, speed, arm, fielding, catching };
}

/** 投手能力を生成 */
function generatePitcherAbilities(
  rng: PRNG,
  role: 'STARTER' | 'RELIEVER' | 'CLOSER',
  tier: PlayerTier,
  teamBias: number,
): PitcherAbilities {
  const tierBase: Record<PlayerTier, number> = {
    STAR: 76,
    REGULAR: 63,
    BACKUP: 53,
    PROSPECT: 45,
  };
  const base = tierBase[tier] + teamBias * 1.1;

  const velMean =
    role === 'CLOSER' ? 151 : role === 'RELIEVER' ? 148 : 146;
  const velTierBoost = (base - 60) * 0.22;
  const velocity = clamp(Math.round(rng.normal(velMean + velTierBoost, 4.2)), 132, 163);
  const control = clamp(
    Math.round(rng.normal(base + (role === 'STARTER' ? 3 : -1), 10)),
    22,
    95,
  );
  const stamina =
    role === 'STARTER'
      ? clamp(Math.round(rng.normal(base + 12, 8)), 48, 96)
      : clamp(Math.round(rng.normal(42, 10)), 22, 68);

  // 変化球（2〜4球種）
  const numPitches =
    tier === 'STAR' ? rng.int(3, 4) : tier === 'PROSPECT' ? rng.int(2, 3) : rng.int(2, 4);
  const selectedCats = rng.shuffle(PITCH_CATEGORIES).slice(0, numPitches);
  const pitches: PitchEntry[] = selectedCats.map((type, idx) => {
    const levelBase = idx === 0 ? (base - 35) / 9 : (base - 45) / 11;
    return {
      type,
      level: clamp(Math.round(rng.normal(levelBase, 1.1)), 1, 7),
    };
  });

  return {
    velocity,
    control,
    stamina,
    pitches,
    starterFit: role === 'STARTER' ? rng.int(80, 100) : rng.int(20, 55),
    relieverFit: role === 'RELIEVER' ? rng.int(80, 100) : rng.int(50, 85),
    closerFit: role === 'CLOSER' ? rng.int(85, 100) : role === 'RELIEVER' ? rng.int(35, 70) : rng.int(10, 35),
  };
}

/** 複数ポジション適性マップを作成（外野はLF/CF/RF統一で「外」適性として付与） */
function createPositionFit(rng: PRNG, primary: Position): Partial<Record<Position, number>> {
  const fit: Partial<Record<Position, number>> =
    primary === 'LF' || primary === 'CF' || primary === 'RF'
      ? { LF: 100, CF: 100, RF: 100 }
      : { [primary]: 100 };
  if (primary === 'P') return fit;

  const grantOutfield = (val: number) => {
    fit.LF = Math.max(fit.LF ?? 0, val);
    fit.CF = Math.max(fit.CF ?? 0, val);
    fit.RF = Math.max(fit.RF ?? 0, val);
  };

  const secondaryMap: Record<Exclude<Position, 'P'>, Array<Exclude<Position, 'P'> | 'OF'>> = {
    C: ['1B', 'OF'],
    '1B': ['3B', 'OF', 'C'],
    '2B': ['SS', '3B', 'OF'],
    '3B': ['1B', '2B', 'OF'],
    SS: ['2B', '3B', 'OF'],
    LF: ['1B', '3B', 'C'],
    CF: ['2B', 'SS', '1B'],
    RF: ['1B', '3B', '2B'],
  };

  const candidates = secondaryMap[primary];
  for (const cand of candidates) {
    const prob = cand === 'C' ? 0.14 : 0.34;
    if (rng.chance(prob)) {
      const val = rng.int(55, 85);
      if (cand === 'OF') {
        grantOutfield(val);
      } else {
        fit[cand] = val;
      }
    }
  }
  return fit;
}

/** 選手の初期年俸を算出（万円単位） */
function calcInitialSalary(overall: number, age: number, isForeign: boolean): number {
  let base = 600;
  if (overall >= 80) base = 18000 + (overall - 80) * 2800;
  else if (overall >= 70) base = 6500 + (overall - 70) * 1150;
  else if (overall >= 60) base = 2200 + (overall - 60) * 430;
  else if (overall >= 50) base = 950 + (overall - 50) * 125;
  else base = 500 + Math.max(0, overall - 35) * 30;

  if (age <= 21) base *= 0.55;
  else if (age >= 30) base *= 1.15;
  if (isForeign) base = Math.max(base * 1.35, 6500);

  return Math.round(base / 50) * 50;
}

/** 1球団分の初期選手（54名）を生成 */
function generateTeamPlayers(
  rng: PRNG,
  master: TeamMaster,
  usedNames: Set<string>,
  nextPlayerNum: { value: number },
): Player[] {
  const players: Player[] = [];
  const usedNumbers = new Set<number>();

  const pickUniform = (isStar: boolean, isPitcher: boolean): number => {
    const preferred = isStar
      ? isPitcher
        ? [11, 14, 15, 16, 17, 18, 19, 20, 21]
        : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 24, 25]
      : [];
    for (const num of rng.shuffle(preferred)) {
      if (!usedNumbers.has(num)) {
        usedNumbers.add(num);
        return num;
      }
    }
    for (let i = 0; i < 120; i++) {
      const n = rng.int(1, 99);
      if (!usedNumbers.has(n)) {
        usedNumbers.add(n);
        return n;
      }
    }
    return rng.int(100, 199);
  };

  // 投手26名のテンプレート（先発11、中継ぎ13、抑え2）
  const pitcherSpecs: Array<{
    role: 'STARTER' | 'RELIEVER' | 'CLOSER';
    tier: PlayerTier;
    foreign?: boolean;
  }> = [
    { role: 'STARTER', tier: 'STAR' },
    { role: 'STARTER', tier: 'STAR' },
    { role: 'STARTER', tier: 'REGULAR' },
    { role: 'STARTER', tier: 'REGULAR' },
    { role: 'STARTER', tier: 'REGULAR', foreign: true },
    { role: 'STARTER', tier: 'REGULAR' },
    { role: 'STARTER', tier: 'BACKUP' },
    { role: 'STARTER', tier: 'BACKUP' },
    { role: 'STARTER', tier: 'PROSPECT' },
    { role: 'STARTER', tier: 'PROSPECT' },
    { role: 'STARTER', tier: 'PROSPECT' },
    { role: 'CLOSER', tier: 'STAR' },
    { role: 'CLOSER', tier: 'REGULAR' },
    { role: 'RELIEVER', tier: 'STAR' },
    { role: 'RELIEVER', tier: 'REGULAR', foreign: true },
    { role: 'RELIEVER', tier: 'REGULAR' },
    { role: 'RELIEVER', tier: 'REGULAR' },
    { role: 'RELIEVER', tier: 'REGULAR' },
    { role: 'RELIEVER', tier: 'BACKUP' },
    { role: 'RELIEVER', tier: 'BACKUP' },
    { role: 'RELIEVER', tier: 'BACKUP' },
    { role: 'RELIEVER', tier: 'BACKUP' },
    { role: 'RELIEVER', tier: 'PROSPECT' },
    { role: 'RELIEVER', tier: 'PROSPECT' },
    { role: 'RELIEVER', tier: 'PROSPECT' },
    { role: 'RELIEVER', tier: 'PROSPECT' },
  ];

  // 野手28名のテンプレート
  const batterSpecs: Array<{
    pos: Position;
    tier: PlayerTier;
    foreign?: boolean;
  }> = [
    // 捕手 4
    { pos: 'C', tier: 'REGULAR' },
    { pos: 'C', tier: 'BACKUP' },
    { pos: 'C', tier: 'BACKUP' },
    { pos: 'C', tier: 'PROSPECT' },
    // 一塁 3
    { pos: '1B', tier: 'STAR', foreign: true },
    { pos: '1B', tier: 'BACKUP' },
    { pos: '1B', tier: 'PROSPECT' },
    // 二塁 4
    { pos: '2B', tier: 'REGULAR' },
    { pos: '2B', tier: 'BACKUP' },
    { pos: '2B', tier: 'BACKUP' },
    { pos: '2B', tier: 'PROSPECT' },
    // 三塁 3
    { pos: '3B', tier: 'STAR' },
    { pos: '3B', tier: 'BACKUP' },
    { pos: '3B', tier: 'PROSPECT' },
    // 遊撃 4
    { pos: 'SS', tier: 'STAR' },
    { pos: 'SS', tier: 'BACKUP' },
    { pos: 'SS', tier: 'BACKUP' },
    { pos: 'SS', tier: 'PROSPECT' },
    // 外野 10
    { pos: 'LF', tier: 'STAR', foreign: true },
    { pos: 'CF', tier: 'STAR' },
    { pos: 'RF', tier: 'REGULAR' },
    { pos: 'LF', tier: 'REGULAR' },
    { pos: 'CF', tier: 'BACKUP' },
    { pos: 'RF', tier: 'BACKUP' },
    { pos: 'LF', tier: 'BACKUP' },
    { pos: 'CF', tier: 'PROSPECT' },
    { pos: 'RF', tier: 'PROSPECT' },
    { pos: 'LF', tier: 'PROSPECT' },
  ];

  const makeAge = (tier: PlayerTier, isForeign: boolean): number => {
    if (isForeign) return rng.int(26, 33);
    const baseAge =
      tier === 'PROSPECT'
        ? rng.int(18, 22)
        : tier === 'STAR'
          ? rng.int(24, 33)
          : tier === 'REGULAR'
            ? rng.int(23, 32)
            : rng.int(22, 34);
    return clamp(Math.round(baseAge + master.ageBias), 18, 38);
  };

  for (const spec of pitcherSpecs) {
    const isForeign = Boolean(spec.foreign);
    const age = makeAge(spec.tier, isForeign);
    const throwHand = rng.chance(0.27) ? 'L' : 'R';
    const batHand = throwHand === 'L' ? (rng.chance(0.85) ? 'L' : 'R') : rng.chance(0.2) ? 'L' : 'R';
    const player: Player = {
      id: `P_${String(nextPlayerNum.value++).padStart(5, '0')}`,
      name: generatePlayerName(rng, isForeign, usedNames),
      teamId: master.id,
      isForeign,
      isRetired: false,
      uniformNumber: pickUniform(spec.tier === 'STAR', true),
      age,
      proYears: Math.max(1, age - (isForeign ? 24 : rng.int(18, 22))),
      throwHand,
      batHand,
      primaryPosition: 'P',
      positionFit: { P: 100 },
      batter: generateBatterAbilities(rng, 'P', spec.tier, master.batterBias, true),
      pitcher: generatePitcherAbilities(rng, spec.role, spec.tier, master.pitcherBias),
      specialAbilities: [],
      condition: 0,
      fatigue: 0,
      injuryDays: 0,
      growthType: rng.pick(GROWTH_TYPES),
      potential: clamp(Math.round(rng.normal(spec.tier === 'PROSPECT' ? 76 : 70, 11)), 45, 99),
      trainingFocus: 'BALANCED',
      awakened: false,
      salary: 1000,
      contractYearsLeft: 1,
      popularity: clamp(Math.round(rng.normal(spec.tier === 'STAR' ? 74 : 42, 14)), 10, 99),
      faPoints: Math.max(0, age - 22),
      rosterStatus: 'NI_GUN',
      seasonStats: createEmptyStatsBundle(),
      careerStats: createEmptyStatsBundle(),
      yearlyHistory: [],
    };
    const ovr = calcPlayerOverall(player);
    player.salary = calcInitialSalary(ovr, age, isForeign);
    player.specialAbilities = assignInitialSpecialAbilities(rng, player, spec.tier === 'STAR');
    player.abilityType = assignAbilityType(player, rng);
    player.potentials = generateInitialPotentials(player, rng);
    player.potentialsVersion = CURRENT_POTENTIALS_VERSION;
    player.initialAbilities = {
      recordedYear: 2026,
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
    players.push(player);
  }

  for (const spec of batterSpecs) {
    const isForeign = Boolean(spec.foreign);
    const age = makeAge(spec.tier, isForeign);
    const throwHand =
      spec.pos === '1B' || spec.pos === 'LF' || spec.pos === 'CF' || spec.pos === 'RF'
        ? rng.chance(0.28)
          ? 'L'
          : 'R'
        : 'R';
    const batHand = rng.chance(0.07) ? 'S' : rng.chance(0.42) ? 'L' : 'R';
    const player: Player = {
      id: `P_${String(nextPlayerNum.value++).padStart(5, '0')}`,
      name: generatePlayerName(rng, isForeign, usedNames),
      teamId: master.id,
      isForeign,
      isRetired: false,
      uniformNumber: pickUniform(spec.tier === 'STAR', false),
      age,
      proYears: Math.max(1, age - (isForeign ? 24 : rng.int(18, 22))),
      throwHand,
      batHand,
      primaryPosition: spec.pos,
      positionFit: createPositionFit(rng, spec.pos),
      batter: generateBatterAbilities(rng, spec.pos, spec.tier, master.batterBias, false),
      specialAbilities: [],
      condition: 0,
      fatigue: 0,
      injuryDays: 0,
      growthType: rng.pick(GROWTH_TYPES),
      potential: clamp(Math.round(rng.normal(spec.tier === 'PROSPECT' ? 77 : 70, 11)), 45, 99),
      trainingFocus: 'BALANCED',
      awakened: false,
      salary: 1000,
      contractYearsLeft: 1,
      popularity: clamp(Math.round(rng.normal(spec.tier === 'STAR' ? 76 : 44, 14)), 10, 99),
      faPoints: Math.max(0, age - 22),
      rosterStatus: 'NI_GUN',
      seasonStats: createEmptyStatsBundle(),
      careerStats: createEmptyStatsBundle(),
      yearlyHistory: [],
    };
    const ovr = calcPlayerOverall(player);
    player.salary = calcInitialSalary(ovr, age, isForeign);
    player.specialAbilities = assignInitialSpecialAbilities(rng, player, spec.tier === 'STAR');
    player.abilityType = assignAbilityType(player, rng);
    player.potentials = generateInitialPotentials(player, rng);
    player.potentialsVersion = CURRENT_POTENTIALS_VERSION;
    player.initialAbilities = {
      recordedYear: 2026,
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
    players.push(player);
  }

  return players;
}

/** 新規ゲームの初期 GameState を構築する */
export function createNewGameState(
  config: GameConfig,
  userTeamId: string,
  saveId: string,
  seed: number = Date.now() >>> 0,
): GameState {
  const rng = new PRNG(seed);
  const year = 2026;
  const usedNames = new Set<string>();
  const nextPlayerNum = { value: 1 };

  const teams: Record<string, Team> = {};
  const players: Record<string, Player> = {};

  for (const master of TEAM_MASTERS) {
    const teamPlayers = generateTeamPlayers(rng, master, usedNames, nextPlayerNum);
    for (const p of teamPlayers) {
      players[p.id] = p;
    }

    const totalSalaries = teamPlayers.reduce((sum, p) => sum + p.salary, 0);
    const targetRank =
      master.initialFunds >= 350000 ? 1 : master.initialFunds >= 240000 ? 3 : 4;

    teams[master.id] = {
      id: master.id,
      name: master.name,
      shortName: master.shortName,
      leagueId: master.leagueId,
      primaryColor: master.primaryColor,
      secondaryColor: master.secondaryColor,
      stadiumName: master.stadiumName,
      stadiumCapacity: master.stadiumCapacity,
      parkFactorHR: master.parkFactorHR,
      parkFactorHit: master.parkFactorHit,
      traitDescription: master.traitDescription,
      lineupNoDH: [],
      lineupDH: [],
      rotation: [],
      rotationIndex: 0,
      relieverRoles: {
        closerId: null,
        setupIds: [],
        middleIds: [],
      },
      facilities: {
        training: 1,
        medical: 1,
        scouting: 1,
        stadium: 1,
      },
      finance: {
        funds: master.initialFunds,
        ticketPrice: 3500,
        fanCount: master.initialFans,
        sponsorRank: master.initialSponsorRank,
        yearlyIncome: createEmptyIncome(),
        yearlyExpense: {
          ...createEmptyExpense(),
          playerSalaries: totalSalaries,
        },
        yearlyAttendance: 0,
        yearlyHomeGames: 0,
        consecutiveDeficitYears: 0,
        ownerSatisfaction: 65,
        targetRank,
      },
      coaches: generateInitialCoaches(master.id, rng),
      winterLeagueUsedCount: 0,
      hasWonLeague: false,
      hasWonJapanSeries: false,
    };
  }

  // 全12球団の初期1軍/2軍・オーダー・ローテーションを自動編成
  for (const teamId of Object.keys(teams)) {
    autoManageTeamRoster(teams[teamId], players);
  }

  // 当年ペナント日程を生成
  const schedule = generateRegularSeasonSchedule(year, config.gamesPerSeason, rng);
  const maxDateIndex = schedule.reduce((max, g) => Math.max(max, g.dateIndex), 0);

  const state: GameState = {
    saveId,
    schemaVersion: 1,
    seed: rng.getSeed(),
    year,
    currentDateIndex: 0,
    maxDateIndex,
    phase: 'REGULAR_SEASON',
    userTeamId,
    config,
    teams,
    players,
    schedule,
    postseason: [],
    news: [
      {
        id: `news_${year}_open`,
        year,
        dateLabel: '開幕前',
        category: 'SYSTEM',
        title: `${year}年シーズン開幕！`,
        detail: `${teams[userTeamId].name}のGMに就任しました（${config.gamesPerSeason}試合制）。`,
      },
    ],
    history: [],
    hallOfFame: [],
  };

  // 開幕初日からシーズン中トレード・新外国人獲得が使えるよう補強市場を確定初期化
  ensureOffseasonState(state);
  return state;
}
