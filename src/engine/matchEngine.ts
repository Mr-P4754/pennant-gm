import type {
  BatterBoxLine,
  GameBoxScore,
  ManagerCommand,
  MatchLiveSnapshot,
  PitcherBoxLine,
  PlayByPlayEvent,
  ScheduleGame,
} from '../types/match';
import type { Player } from '../types/player';
import type { LineupSlot, Team } from '../types/team';
import { getTeamPlayers, resolveGameLineup } from './aiManager';
import { clamp, PRNG } from './prng';

/** チームごとの試合内ランタイム状態 */
interface SideRuntime {
  team: Team;
  lineup: LineupSlot[];
  batterIndex: number;
  pitcherId: string;
  usedPitcherIds: Set<string>;
  usedBatterIds: Set<string>;
  pitcherPitches: number;
  pitcherOuts: number;
  pitcherRuns: number;
  innings: number[];
  hits: number;
  errors: number;
  batterBoxes: Map<string, BatterBoxLine>;
  pitcherBoxes: Map<string, PitcherBoxLine>;
  /** チーム平均守備力・捕球・捕手肩力（キャッシュ） */
  teamFielding: number;
  teamCatching: number;
  catcherArm: number;
}

/** 塁上の走者情報（責任投手追跡用） */
interface RunnerOnBase {
  playerId: string;
  responsiblePitcherId: string;
  isEarned: boolean;
}

/** 確率を対数オッズでスケーリングするヘルパー */
function adjustProb(baseProb: number, logOddsDelta: number): number {
  const clampedBase = clamp(baseProb, 0.001, 0.999);
  const logit = Math.log(clampedBase / (1 - clampedBase)) + logOddsDelta;
  return 1 / (1 + Math.exp(-logit));
}

function hasAbility(player: Player, id: string): boolean {
  return player.specialAbilities.includes(id);
}

/**
 * 打席単位（Play-by-Play）の試合シミュレーションステートマシン。
 * 高速オート進行（runToEnd）と1打席観戦・采配（step）で完全に同一ロジックを共有する。
 */
export class MatchSession {
  public readonly game: ScheduleGame;
  public readonly saveId: string;
  private readonly rng: PRNG;
  private readonly players: Record<string, Player>;
  private readonly home: SideRuntime;
  private readonly away: SideRuntime;

  public inning = 1;
  public half: 'TOP' | 'BOTTOM' = 'TOP';
  public outs = 0;
  public bases: [RunnerOnBase | null, RunnerOnBase | null, RunnerOnBase | null] = [
    null,
    null,
    null,
  ];
  public homeScore = 0;
  public awayScore = 0;
  public finished = false;
  public events: PlayByPlayEvent[] = [];
  public highlights: string[] = [];

  /** 勝敗・ホールド判定用のスコア遷移記録 */
  private winCandidateId: string | null = null;
  private loseCandidateId: string | null = null;
  private holdPitcherIds = new Set<string>();
  private readonly attendance: number;
  private readonly allowDraw: boolean;
  /** ユーザー手動采配時、自球団の自動継投を抑止するためのチームID */
  private manualDefenseTeamId: string | null;

  constructor(params: {
    saveId: string;
    game: ScheduleGame;
    homeTeam: Team;
    awayTeam: Team;
    players: Record<string, Player>;
    rng: PRNG;
    attendance: number;
    homeStarterId: string;
    awayStarterId: string;
    manualDefenseTeamId?: string | null;
  }) {
    this.saveId = params.saveId;
    this.game = params.game;
    this.players = params.players;
    this.rng = params.rng;
    this.attendance = params.attendance;
    this.manualDefenseTeamId = params.manualDefenseTeamId ?? null;
    this.allowDraw =
      params.game.gameType === 'REGULAR' || params.game.gameType === 'INTERLEAGUE';

    this.home = this.initSide(params.homeTeam, params.homeStarterId, params.game.useDH);
    this.away = this.initSide(params.awayTeam, params.awayStarterId, params.game.useDH);
  }

  public setManualDefenseTeam(teamId: string | null): void {
    this.manualDefenseTeamId = teamId;
  }

  public getSeed(): number {
    return this.rng.getSeed();
  }

  private initSide(team: Team, starterId: string, useDH: boolean): SideRuntime {
    const lineup = resolveGameLineup(team, this.players, useDH, starterId);
    const batterBoxes = new Map<string, BatterBoxLine>();
    const usedBatterIds = new Set<string>();
    for (const slot of lineup) {
      usedBatterIds.add(slot.playerId);
      const p = this.players[slot.playerId];
      batterBoxes.set(slot.playerId, {
        playerId: slot.playerId,
        playerName: p?.name ?? '不明',
        order: slot.order,
        position: slot.position,
        ab: 0,
        runs: 0,
        hits: 0,
        doubles: 0,
        triples: 0,
        hr: 0,
        rbi: 0,
        bb: 0,
        so: 0,
        sb: 0,
      });
    }

    const starter = this.players[starterId];
    const pitcherBoxes = new Map<string, PitcherBoxLine>();
    pitcherBoxes.set(starterId, {
      playerId: starterId,
      playerName: starter?.name ?? '不明',
      outsPitched: 0,
      hitsAllowed: 0,
      hrAllowed: 0,
      bbAllowed: 0,
      so: 0,
      runsAllowed: 0,
      earnedRuns: 0,
      pitchesThrown: 0,
    });

    const fielders = lineup
      .filter((s) => s.position !== 'DH')
      .map((s) => this.players[s.playerId])
      .filter((p): p is Player => Boolean(p));

    const teamFielding =
      fielders.length > 0
        ? fielders.reduce((sum, p) => sum + p.batter.fielding, 0) / fielders.length
        : 60;
    const teamCatching =
      fielders.length > 0
        ? fielders.reduce((sum, p) => sum + p.batter.catching, 0) / fielders.length
        : 60;
    const catcherSlot = lineup.find((s) => s.position === 'C');
    const catcherArm = catcherSlot ? (this.players[catcherSlot.playerId]?.batter.arm ?? 60) : 60;

    return {
      team,
      lineup,
      batterIndex: 0,
      pitcherId: starterId,
      usedPitcherIds: new Set([starterId]),
      usedBatterIds,
      pitcherPitches: 0,
      pitcherOuts: 0,
      pitcherRuns: 0,
      innings: [],
      hits: 0,
      errors: 0,
      batterBoxes,
      pitcherBoxes,
      teamFielding,
      teamCatching,
      catcherArm,
    };
  }

  /** 観戦・采配画面へ渡す現在のライブスナップショットを生成 */
  public getLiveSnapshot(): MatchLiveSnapshot {
    const offense = this.half === 'TOP' ? this.away : this.home;
    const defense = this.half === 'TOP' ? this.home : this.away;
    const batterSlot = offense.lineup[offense.batterIndex % offense.lineup.length];

    const availableBenchBatterIds = getTeamPlayers(offense.team.id, this.players)
      .filter(
        (p) =>
          p.primaryPosition !== 'P' &&
          p.rosterStatus === 'ICHI_GUN' &&
          p.injuryDays === 0 &&
          !offense.usedBatterIds.has(p.id),
      )
      .map((p) => p.id);

    const availableBullpenPitcherIds = getTeamPlayers(defense.team.id, this.players)
      .filter(
        (p) =>
          p.primaryPosition === 'P' &&
          p.pitcher &&
          p.rosterStatus === 'ICHI_GUN' &&
          p.injuryDays === 0 &&
          !defense.usedPitcherIds.has(p.id),
      )
      .map((p) => p.id);

    return {
      gameId: this.game.id,
      dateLabel: this.game.dateLabel,
      stadiumName: this.home.team.stadiumName,
      attendance: this.attendance,
      inning: this.inning,
      half: this.half,
      outs: this.outs,
      finished: this.finished,
      homeTeamId: this.home.team.id,
      awayTeamId: this.away.team.id,
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      homeInnings: [...this.home.innings],
      awayInnings: [...this.away.innings],
      homeHits: this.home.hits,
      awayHits: this.away.hits,
      homeErrors: this.home.errors,
      awayErrors: this.away.errors,
      bases: [
        this.bases[0]
          ? { playerId: this.bases[0].playerId, name: this.players[this.bases[0].playerId]?.name ?? '' }
          : null,
        this.bases[1]
          ? { playerId: this.bases[1].playerId, name: this.players[this.bases[1].playerId]?.name ?? '' }
          : null,
        this.bases[2]
          ? { playerId: this.bases[2].playerId, name: this.players[this.bases[2].playerId]?.name ?? '' }
          : null,
      ],
      currentBatterId: batterSlot.playerId,
      currentBatterOrder: batterSlot.order,
      currentBatterBox: offense.batterBoxes.get(batterSlot.playerId) ?? null,
      currentPitcherId: defense.pitcherId,
      currentPitcherPitches: defense.pitcherPitches,
      currentPitcherBox: defense.pitcherBoxes.get(defense.pitcherId) ?? null,
      offenseTeamId: offense.team.id,
      defenseTeamId: defense.team.id,
      availableBenchBatterIds,
      availableBullpenPitcherIds,
      events: [...this.events],
      highlights: [...this.highlights],
    };
  }

  /** 1打席（または交代・盗塁イベント）を進行 */
  public step(command?: ManagerCommand): PlayByPlayEvent | null {
    if (this.finished) return null;

    const offense = this.half === 'TOP' ? this.away : this.home;
    const defense = this.half === 'TOP' ? this.home : this.away;

    // 9回裏開始時にホーム側が既に勝っていれば試合終了
    if (this.inning >= 9 && this.half === 'BOTTOM' && this.homeScore > this.awayScore) {
      this.finishGame();
      return null;
    }

    while (offense.innings.length < this.inning) {
      offense.innings.push(0);
    }

    // 交代系コマンド（打席を消費せず即座に反映してイベントを返す）
    if (command?.type === 'CHANGE_PITCHER') {
      const prevName = this.players[defense.pitcherId]?.name ?? '';
      this.switchPitcher(defense, command.bullpenPlayerId);
      const nextP = this.players[defense.pitcherId];
      const curBatter = this.players[offense.lineup[offense.batterIndex % offense.lineup.length].playerId];
      return this.recordEvent(
        curBatter,
        nextP,
        'SUBSTITUTION',
        0,
        0,
        `【投手交代】${prevName} → ${nextP.name}`,
      );
    }

    if (command?.type === 'PINCH_HIT') {
      const slot = offense.lineup[offense.batterIndex % offense.lineup.length];
      const bench = this.players[command.benchPlayerId];
      if (bench && !offense.usedBatterIds.has(bench.id)) {
        const prevName = this.players[slot.playerId]?.name ?? '';
        slot.playerId = bench.id;
        offense.usedBatterIds.add(bench.id);
        offense.batterBoxes.set(bench.id, {
          playerId: bench.id,
          playerName: bench.name,
          order: slot.order,
          position: slot.position,
          ab: 0,
          runs: 0,
          hits: 0,
          doubles: 0,
          triples: 0,
          hr: 0,
          rbi: 0,
          bb: 0,
          so: 0,
          sb: 0,
        });
        const pitcher = this.players[defense.pitcherId];
        return this.recordEvent(
          bench,
          pitcher,
          'SUBSTITUTION',
          0,
          0,
          `【代打】${prevName} に代わり ${bench.name} が打席へ！`,
        );
      }
    }

    if (command?.type === 'PINCH_RUN') {
      const baseIdx = command.base - 1;
      const runner = this.bases[baseIdx];
      const bench = this.players[command.benchPlayerId];
      if (runner && bench && !offense.usedBatterIds.has(bench.id)) {
        const prevName = this.players[runner.playerId]?.name ?? '';
        const slot = offense.lineup.find((s) => s.playerId === runner.playerId);
        if (slot) slot.playerId = bench.id;
        offense.usedBatterIds.add(bench.id);
        offense.batterBoxes.set(bench.id, {
          playerId: bench.id,
          playerName: bench.name,
          order: slot?.order ?? 0,
          position: slot?.position ?? 'DH',
          ab: 0,
          runs: 0,
          hits: 0,
          doubles: 0,
          triples: 0,
          hr: 0,
          rbi: 0,
          bb: 0,
          so: 0,
          sb: 0,
        });
        this.bases[baseIdx] = { ...runner, playerId: bench.id };
        const curBatter = this.players[offense.lineup[offense.batterIndex % offense.lineup.length].playerId];
        const pitcher = this.players[defense.pitcherId];
        return this.recordEvent(
          curBatter,
          pitcher,
          'SUBSTITUTION',
          0,
          0,
          `【代走】${command.base}塁走者 ${prevName} → ${bench.name}`,
        );
      }
    }

    // AI継投判断（ユーザー手動守備中は自動交代を行わない）
    if (defense.team.id !== this.manualDefenseTeamId) {
      this.maybeAutoChangePitcher(defense, offense);
    }

    const batterSlot = offense.lineup[offense.batterIndex % offense.lineup.length];
    const batter = this.players[batterSlot.playerId];
    const pitcher = this.players[defense.pitcherId];
    const batterBox = offense.batterBoxes.get(batter.id)!;
    const pitcherBox = defense.pitcherBoxes.get(pitcher.id)!;

    // 盗塁チェック（1塁走者あり＆2塁空き）
    if (
      this.bases[0] &&
      !this.bases[1] &&
      (command?.type === 'STEAL' || this.shouldAttemptSteal(this.bases[0].playerId))
    ) {
      const runner = this.players[this.bases[0].playerId];
      const stealAbilBonus = hasAbility(runner, 'STEAL_UP') ? 0.08 : 0;
      const stealProb = clamp(
        0.72 + (runner.batter.speed - defense.catcherArm) * 0.0045 + stealAbilBonus,
        0.35,
        0.95,
      );
      if (this.rng.chance(stealProb)) {
        this.bases[1] = this.bases[0];
        this.bases[0] = null;
        const rBox = offense.batterBoxes.get(runner.id);
        if (rBox) rBox.sb += 1;
        return this.recordEvent(
          batter,
          pitcher,
          'STEAL_SUCCESS',
          0,
          0,
          `${runner.name}が二塁盗塁に成功！`,
        );
      } else {
        this.bases[0] = null;
        this.outs += 1;
        pitcherBox.outsPitched += 1;
        defense.pitcherOuts += 1;
        const ev = this.recordEvent(
          batter,
          pitcher,
          'STEAL_CAUGHT',
          0,
          0,
          `${runner.name}、二塁盗塁失敗（タッチアウト）`,
        );
        if (this.outs >= 3) this.advanceHalfInning();
        return ev;
      }
    }

    // 敬遠コマンド
    if (command?.type === 'INTENTIONAL_WALK') {
      return this.resolveWalk(offense, defense, batter, pitcher, batterBox, pitcherBox, true);
    }

    // スクイズコマンド（2死未満・3塁走者あり）
    if (command?.type === 'SQUEEZE' && this.outs < 2 && this.bases[2]) {
      return this.resolveSqueeze(offense, defense, batter, pitcher, batterBox, pitcherBox);
    }

    // 得点圏判定（2塁または3塁に走者）
    const runnersInScoringPos = Boolean(this.bases[1] || this.bases[2]);
    const infieldIn = command?.type === 'INFIELD_IN';

    // 実効能力算出（調子・疲労・左右相性・特殊能力反映）
    const pAbil = pitcher.pitcher!;
    const staminaLimit = 62 + pAbil.stamina * 0.65;
    const fatigueOver = Math.max(0, defense.pitcherPitches - staminaLimit * 0.78);
    const resilientMult = hasAbility(pitcher, 'RESILIENT') ? 0.55 : 1.0;
    const inGameFatiguePen = Math.min(26, fatigueOver * 0.55 * resilientMult);
    const preGameFatiguePen = Math.max(0, (pitcher.fatigue - 55) * 0.25 * resilientMult);

    const pCond = pitcher.condition * 2.5;
    const bCond = batter.condition * 2.5;

    // 投手の球威・制球＋特殊能力
    let pStuffBonus = 0;
    let pCtrlBonus = 0;
    if (hasAbility(pitcher, 'FASTBALL_LIFE')) pStuffBonus += 4;
    if (hasAbility(pitcher, 'SHARP_BREAK')) pStuffBonus += 4;
    if (runnersInScoringPos) {
      if (hasAbility(pitcher, 'IRON_HEART')) {
        pStuffBonus += 8;
        pCtrlBonus += 7;
      } else if (hasAbility(pitcher, 'PINCH_UP')) {
        pStuffBonus += 4;
        pCtrlBonus += 4;
      } else if (hasAbility(pitcher, 'PINCH_DOWN')) {
        pStuffBonus -= 5;
        pCtrlBonus -= 5;
      }
    }
    if (hasAbility(batter, 'INTIMIDATION')) {
      pStuffBonus -= 3;
      pCtrlBonus -= 4;
    }

    const velRating = clamp((pAbil.velocity - 126) * 2.3 + 22, 20, 100);
    const breakSum = pAbil.pitches.reduce((s, e) => s + e.level, 0);
    const breakRating = clamp(breakSum * 6.2 + 22, 20, 100);
    const pStuff = clamp(
      velRating * 0.52 + breakRating * 0.48 + pCond + pStuffBonus - inGameFatiguePen - preGameFatiguePen,
      15,
      112,
    );
    const pControl = clamp(
      pAbil.control + pCond + pCtrlBonus - inGameFatiguePen * 0.7 - preGameFatiguePen,
      15,
      112,
    );

    // 左右相性＆特殊能力（打者）
    let handedBonus = 0;
    if (batter.batHand !== 'S') {
      handedBonus = batter.batHand === pitcher.throwHand ? -2.5 : 2.0;
    } else {
      handedBonus = 1.5;
    }

    let bContactBonus = 0;
    let bPowerBonus = 0;
    if (pitcher.throwHand === 'L') {
      if (hasAbility(batter, 'VS_LEFT_UP')) {
        bContactBonus += 5;
        bPowerBonus += 4;
      } else if (hasAbility(batter, 'VS_LEFT_DOWN')) {
        bContactBonus -= 5;
        bPowerBonus -= 4;
      }
    }
    if (runnersInScoringPos) {
      if (hasAbility(batter, 'CLUTCH_GOD')) {
        bContactBonus += 9;
        bPowerBonus += 9;
      } else if (hasAbility(batter, 'CLUTCH_UP')) {
        bContactBonus += 5;
        bPowerBonus += 4;
      } else if (hasAbility(batter, 'CLUTCH_DOWN')) {
        bContactBonus -= 5;
        bPowerBonus -= 5;
      }
    }
    if (hasAbility(batter, 'ANOTHER_DIM_CONTACT')) bContactBonus += 8;
    else if (hasAbility(batter, 'AVERAGE_HITTER')) bContactBonus += 4;
    if (hasAbility(batter, 'ARTIST')) bPowerBonus += 8;
    else if (hasAbility(batter, 'POWER_HITTER')) bPowerBonus += 4;

    // 采配によるスイング修正
    let swingContactMod = 0;
    let swingPowerMod = 0;
    if (command?.type === 'SWING') {
      if (command.mode === 'POWER') {
        swingContactMod = -7;
        swingPowerMod = 11;
      } else if (command.mode === 'CONTACT') {
        swingContactMod = 8;
        swingPowerMod = -9;
      }
    }

    const bContact = clamp(
      batter.batter.contact + bCond + handedBonus + bContactBonus + swingContactMod,
      10,
      112,
    );
    const bPower = clamp(
      batter.batter.power + bCond + handedBonus * 0.5 + bPowerBonus + swingPowerMod,
      10,
      112,
    );
    const bSpeed = clamp(batter.batter.speed + bCond * 0.5, 15, 100);

    // 送りバント判定
    const shouldBunt =
      (command?.type === 'BUNT' && this.outs < 2 && (this.bases[0] || this.bases[1])) ||
      (this.outs === 0 &&
        this.bases[0] &&
        !this.bases[2] &&
        batter.primaryPosition === 'P' &&
        this.rng.chance(0.65));

    if (shouldBunt) {
      return this.resolveSacBunt(offense, defense, batter, pitcher, batterBox, pitcherBox);
    }

    // 球数消費
    const pitchesInPA = this.rng.int(2, 6);
    defense.pitcherPitches += pitchesInPA;
    pitcherBox.pitchesThrown += pitchesInPA;

    // 1. 三振・四球確率（特殊能力反映）
    let soExtra = 0;
    if (hasAbility(pitcher, 'DOCTOR_K')) soExtra += 0.30;
    else if (hasAbility(pitcher, 'STRIKEOUT_PITCHER')) soExtra += 0.16;
    if (hasAbility(batter, 'STICKY_BAT')) soExtra -= 0.18;
    if (hasAbility(batter, 'STRIKEOUT_PRONE')) soExtra += 0.22;

    const soDelta = (pStuff - 67) * 0.015 - (bContact - 67) * 0.016 + soExtra;
    const pSO = clamp(adjustProb(0.212, soDelta), 0.05, 0.48);

    let bbExtra = 0;
    if (hasAbility(pitcher, 'WALK_PRONE')) bbExtra += 0.24;
    if (hasAbility(batter, 'STICKY_BAT')) bbExtra += 0.12;

    const bbDelta = (bContact - 67) * 0.007 - (pControl - 67) * 0.017 + bbExtra;
    const pBB = clamp(adjustProb(0.082, bbDelta), 0.02, 0.24);

    const roll1 = this.rng.next();

    if (roll1 < pSO) {
      batterBox.ab += 1;
      batterBox.so += 1;
      pitcherBox.so += 1;
      pitcherBox.outsPitched += 1;
      defense.pitcherOuts += 1;
      this.outs += 1;
      offense.batterIndex += 1;
      const ev = this.recordEvent(batter, pitcher, 'SO', 0, 0, `${batter.name}、空振り三振`);
      if (this.outs >= 3) this.advanceHalfInning();
      return ev;
    }

    if (roll1 < pSO + pBB) {
      return this.resolveWalk(offense, defense, batter, pitcher, batterBox, pitcherBox, false);
    }

    // 2. 本塁打判定（特殊能力：アーチスト/PH/重い球/一発反映）
    const stadium = this.home.team;
    const trajBonus = (batter.batter.trajectory - 2.3) * 0.14;
    let hrExtra = 0;
    if (hasAbility(batter, 'ARTIST')) hrExtra += 0.26;
    else if (hasAbility(batter, 'POWER_HITTER')) hrExtra += 0.14;
    if (hasAbility(pitcher, 'HEAVY_BALL')) hrExtra -= 0.20;
    if (hasAbility(pitcher, 'HOMER_PRONE')) hrExtra += 0.24;

    const hrDelta =
      (bPower - 67) * 0.022 +
      trajBonus -
      (pStuff - 67) * 0.012 +
      hrExtra +
      Math.log(stadium.parkFactorHR);
    const pHRinBIP = clamp(adjustProb(0.022, hrDelta), 0.001, 0.14);

    const roll2 = this.rng.next();
    if (roll2 < pHRinBIP) {
      return this.resolveHit(offense, defense, batter, pitcher, batterBox, pitcherBox, 4);
    }

    // 3. BABIP（前進守備時は抜けやすくヒット率微増・代わりに3塁生還阻止）
    const infieldInHitPenalty = infieldIn ? 0.18 : 0;
    const babipDelta =
      (bContact - 67) * 0.010 +
      (bSpeed - 65) * 0.0035 -
      (pStuff - 67) * 0.006 -
      (defense.teamFielding - 65) * 0.005 +
      infieldInHitPenalty +
      Math.log(stadium.parkFactorHit);
    const pHitInBIP = clamp(adjustProb(0.302, babipDelta), 0.15, 0.50);

    if (roll2 < pHRinBIP + (1 - pHRinBIP) * pHitInBIP) {
      const doubleShare = clamp(0.19 + (bPower - 60) * 0.002 + (bSpeed - 60) * 0.0015, 0.08, 0.34);
      const tripleShare = clamp(0.018 + (bSpeed - 60) * 0.001, 0.004, 0.06);
      const rHit = this.rng.next();
      const basesHit = rHit < tripleShare ? 3 : rHit < tripleShare + doubleShare ? 2 : 1;
      return this.resolveHit(offense, defense, batter, pitcher, batterBox, pitcherBox, basesHit);
    }

    // 4. アウト系打球
    const errorProb = clamp(0.022 - (defense.teamCatching - 60) * 0.0004, 0.006, 0.045);
    if (this.rng.chance(errorProb)) {
      return this.resolveError(offense, defense, batter, pitcher, batterBox);
    }

    if (this.outs < 2 && this.bases[2] && this.rng.chance(0.32)) {
      return this.resolveSacFly(offense, defense, batter, pitcher, batterBox, pitcherBox);
    }

    const gidpProb = clamp(
      0.18 - (bSpeed - 60) * 0.0025 + (defense.teamFielding - 60) * 0.0015,
      0.06,
      0.28,
    );
    if (this.outs < 2 && this.bases[0] && !infieldIn && this.rng.chance(gidpProb)) {
      batterBox.ab += 1;
      this.bases[0] = null;
      this.outs += 2;
      pitcherBox.outsPitched += 2;
      defense.pitcherOuts += 2;
      offense.batterIndex += 1;

      let runs = 0;
      if (this.outs < 3 && this.bases[2]) {
        runs = this.scoreRunner(offense, defense, this.bases[2]);
        this.bases[2] = null;
      }
      if (this.outs < 3 && this.bases[1]) {
        this.bases[2] = this.bases[1];
        this.bases[1] = null;
      }

      const ev = this.recordEvent(
        batter,
        pitcher,
        'GIDP',
        runs,
        0,
        `${batter.name}、併殺打${runs > 0 ? '（その間に1点）' : ''}`,
      );
      if (this.checkWalkoff()) return ev;
      if (this.outs >= 3) this.advanceHalfInning();
      return ev;
    }

    // 通常アウト（前進守備なら内野ゴロでの3塁生還を阻止）
    const isGround = this.rng.chance(0.52);
    batterBox.ab += 1;
    this.outs += 1;
    pitcherBox.outsPitched += 1;
    defense.pitcherOuts += 1;
    offense.batterIndex += 1;

    let runs = 0;
    if (isGround && this.outs < 3 && this.bases[2] && !this.bases[1]) {
      const scoreChance = infieldIn ? 0.06 : 0.35;
      if (this.rng.chance(scoreChance)) {
        runs = this.scoreRunner(offense, defense, this.bases[2]);
        this.bases[2] = null;
        if (runs > 0) batterBox.rbi += runs;
      }
    }

    const ev = this.recordEvent(
      batter,
      pitcher,
      isGround ? 'GROUND_OUT' : 'FLY_OUT',
      runs,
      runs,
      `${batter.name}、${isGround ? '内野ゴロ' : '外野フライ'}でアウト${
        infieldIn && isGround && this.bases[2] && runs === 0 ? '（前進守備で本塁阻止！）' : ''
      }${runs > 0 ? '（1点追加）' : ''}`,
    );
    if (this.checkWalkoff()) return ev;
    if (this.outs >= 3) this.advanceHalfInning();
    return ev;
  }

  /** 現在の半イニング終了まで一気に進行（観戦の「イニングスキップ」用） */
  public stepHalfInning(): void {
    const startInning = this.inning;
    const startHalf = this.half;
    let guard = 0;
    while (!this.finished && this.inning === startInning && this.half === startHalf && guard < 40) {
      this.step();
      guard++;
    }
  }

  /** 試合終了まで一気に実行して詳細 BoxScore を返す */
  public runToEnd(): GameBoxScore {
    let safety = 0;
    while (!this.finished && safety < 420) {
      this.step();
      safety++;
    }
    if (!this.finished) {
      this.finishGame();
    }
    return this.buildBoxScore();
  }

  /** 終了済みセッションから最終 BoxScore を取得 */
  public getFinalBoxScore(): GameBoxScore {
    if (!this.finished) {
      this.runToEnd();
    }
    return this.buildBoxScore();
  }

  private resolveSqueeze(
    offense: SideRuntime,
    defense: SideRuntime,
    batter: Player,
    pitcher: Player,
    batterBox: BatterBoxLine,
    pitcherBox: PitcherBoxLine,
  ): PlayByPlayEvent {
    const thirdRunner = this.bases[2]!;
    const runnerPlayer = this.players[thirdRunner.playerId];
    const successProb = clamp(
      0.56 + (batter.batter.contact - 55) * 0.004 + ((runnerPlayer?.batter.speed ?? 60) - 60) * 0.004,
      0.32,
      0.84,
    );
    pitcherBox.pitchesThrown += 2;
    defense.pitcherPitches += 2;
    offense.batterIndex += 1;

    if (this.rng.chance(successProb)) {
      this.outs += 1;
      pitcherBox.outsPitched += 1;
      defense.pitcherOuts += 1;
      const runs = this.scoreRunner(offense, defense, thirdRunner);
      this.bases[2] = null;
      if (this.bases[1]) {
        this.bases[2] = this.bases[1];
        this.bases[1] = null;
      }
      if (this.bases[0]) {
        this.bases[1] = this.bases[0];
        this.bases[0] = null;
      }
      batterBox.rbi += runs;
      const ev = this.recordEvent(
        batter,
        pitcher,
        'SQUEEZE_SUCCESS',
        runs,
        runs,
        `${batter.name}、スクイズ成功！貴重な1点をもぎ取った！`,
      );
      if (this.checkWalkoff()) return ev;
      if (this.outs >= 3) this.advanceHalfInning();
      return ev;
    } else {
      // 失敗：三塁走者が本塁タッチアウト
      batterBox.ab += 1;
      this.bases[2] = null;
      this.outs += 1;
      pitcherBox.outsPitched += 1;
      defense.pitcherOuts += 1;
      const ev = this.recordEvent(
        batter,
        pitcher,
        'SQUEEZE_FAIL',
        0,
        0,
        `${batter.name}、スクイズ失敗！三塁走者は本塁タッチアウト…`,
      );
      if (this.outs >= 3) this.advanceHalfInning();
      return ev;
    }
  }

  private shouldAttemptSteal(runnerId: string): boolean {
    const runner = this.players[runnerId];
    if (!runner || this.outs >= 2) return false;
    if (runner.batter.speed < 66) return false;
    const attemptProb = clamp((runner.batter.speed - 62) * 0.0055, 0.01, 0.16);
    return this.rng.chance(attemptProb);
  }

  private resolveWalk(
    offense: SideRuntime,
    defense: SideRuntime,
    batter: Player,
    pitcher: Player,
    batterBox: BatterBoxLine,
    pitcherBox: PitcherBoxLine,
    isIntentional: boolean,
  ): PlayByPlayEvent {
    batterBox.bb += 1;
    pitcherBox.bbAllowed += 1;
    offense.batterIndex += 1;

    let runs = 0;
    const newRunner: RunnerOnBase = {
      playerId: batter.id,
      responsiblePitcherId: pitcher.id,
      isEarned: true,
    };

    if (this.bases[0] && this.bases[1] && this.bases[2]) {
      runs += this.scoreRunner(offense, defense, this.bases[2]);
      this.bases[2] = this.bases[1];
      this.bases[1] = this.bases[0];
      this.bases[0] = newRunner;
    } else if (this.bases[0] && this.bases[1]) {
      this.bases[2] = this.bases[1];
      this.bases[1] = this.bases[0];
      this.bases[0] = newRunner;
    } else if (this.bases[0]) {
      this.bases[1] = this.bases[0];
      this.bases[0] = newRunner;
    } else {
      this.bases[0] = newRunner;
    }

    if (runs > 0) batterBox.rbi += runs;
    const ev = this.recordEvent(
      batter,
      pitcher,
      'BB',
      runs,
      runs,
      `${batter.name}、${isIntentional ? '申告敬遠' : '四球'}${runs > 0 ? '（押し出し！）' : ''}`,
    );
    this.checkWalkoff();
    return ev;
  }

  private resolveHit(
    offense: SideRuntime,
    defense: SideRuntime,
    batter: Player,
    pitcher: Player,
    batterBox: BatterBoxLine,
    pitcherBox: PitcherBoxLine,
    basesHit: 1 | 2 | 3 | 4,
  ): PlayByPlayEvent {
    batterBox.ab += 1;
    batterBox.hits += 1;
    offense.hits += 1;
    pitcherBox.hitsAllowed += 1;
    if (basesHit === 2) batterBox.doubles += 1;
    if (basesHit === 3) batterBox.triples += 1;
    if (basesHit === 4) {
      batterBox.hr += 1;
      pitcherBox.hrAllowed += 1;
    }
    offense.batterIndex += 1;

    let runs = 0;
    const batterRunner: RunnerOnBase = {
      playerId: batter.id,
      responsiblePitcherId: pitcher.id,
      isEarned: true,
    };

    if (basesHit === 4) {
      for (let b = 2; b >= 0; b--) {
        if (this.bases[b]) {
          runs += this.scoreRunner(offense, defense, this.bases[b]!);
          this.bases[b] = null;
        }
      }
      runs += this.scoreRunner(offense, defense, batterRunner);
      this.highlights.push(
        `${this.inning}回${this.half === 'TOP' ? '表' : '裏'} ${batter.name} ${
          runs === 1 ? 'ソロ' : runs === 4 ? '満塁' : `${runs}ラン`
        }本塁打`,
      );
    } else if (basesHit === 3) {
      for (let b = 2; b >= 0; b--) {
        if (this.bases[b]) {
          runs += this.scoreRunner(offense, defense, this.bases[b]!);
          this.bases[b] = null;
        }
      }
      this.bases[2] = batterRunner;
    } else if (basesHit === 2) {
      if (this.bases[2]) {
        runs += this.scoreRunner(offense, defense, this.bases[2]!);
        this.bases[2] = null;
      }
      if (this.bases[1]) {
        runs += this.scoreRunner(offense, defense, this.bases[1]!);
        this.bases[1] = null;
      }
      if (this.bases[0]) {
        const rPlayer = this.players[this.bases[0].playerId];
        const extraScore = this.rng.chance(
          clamp(0.42 + ((rPlayer?.batter.speed ?? 55) - 60) * 0.008, 0.15, 0.8),
        );
        if (extraScore) {
          runs += this.scoreRunner(offense, defense, this.bases[0]!);
        } else {
          this.bases[2] = this.bases[0];
        }
        this.bases[0] = null;
      }
      this.bases[1] = batterRunner;
    } else {
      if (this.bases[2]) {
        runs += this.scoreRunner(offense, defense, this.bases[2]!);
        this.bases[2] = null;
      }
      if (this.bases[1]) {
        const rPlayer = this.players[this.bases[1].playerId];
        const homeChance = clamp(
          0.58 + ((rPlayer?.batter.speed ?? 55) - 60) * 0.008,
          0.25,
          0.88,
        );
        if (this.rng.chance(homeChance)) {
          runs += this.scoreRunner(offense, defense, this.bases[1]!);
        } else {
          this.bases[2] = this.bases[1];
        }
        this.bases[1] = null;
      }
      if (this.bases[0]) {
        if (!this.bases[2] && this.rng.chance(0.28)) {
          this.bases[2] = this.bases[0];
        } else {
          this.bases[1] = this.bases[0];
        }
        this.bases[0] = null;
      }
      this.bases[0] = batterRunner;
    }

    batterBox.rbi += runs;
    const hitTypeLabel =
      basesHit === 4 ? '本塁打' : basesHit === 3 ? '三塁打' : basesHit === 2 ? '二塁打' : 'ヒット';
    const resultType =
      basesHit === 4 ? 'HR' : basesHit === 3 ? 'TRIPLE' : basesHit === 2 ? 'DOUBLE' : 'SINGLE';

    const ev = this.recordEvent(
      batter,
      pitcher,
      resultType,
      runs,
      runs,
      `${batter.name}、${hitTypeLabel}！${runs > 0 ? `（${runs}打点）` : ''}`,
    );
    this.checkWalkoff();
    return ev;
  }

  private resolveSacBunt(
    offense: SideRuntime,
    defense: SideRuntime,
    batter: Player,
    pitcher: Player,
    _batterBox: BatterBoxLine,
    pitcherBox: PitcherBoxLine,
  ): PlayByPlayEvent {
    this.outs += 1;
    pitcherBox.outsPitched += 1;
    defense.pitcherOuts += 1;
    offense.batterIndex += 1;
    pitcherBox.pitchesThrown += this.rng.int(1, 3);
    defense.pitcherPitches += 2;

    if (this.bases[1] && !this.bases[2]) {
      this.bases[2] = this.bases[1];
      this.bases[1] = null;
    }
    if (this.bases[0] && !this.bases[1]) {
      this.bases[1] = this.bases[0];
      this.bases[0] = null;
    }

    const ev = this.recordEvent(batter, pitcher, 'SAC_BUNT', 0, 0, `${batter.name}、送りバント成功`);
    if (this.outs >= 3) this.advanceHalfInning();
    return ev;
  }

  private resolveSacFly(
    offense: SideRuntime,
    defense: SideRuntime,
    batter: Player,
    pitcher: Player,
    batterBox: BatterBoxLine,
    pitcherBox: PitcherBoxLine,
  ): PlayByPlayEvent {
    this.outs += 1;
    pitcherBox.outsPitched += 1;
    defense.pitcherOuts += 1;
    offense.batterIndex += 1;

    const runs = this.bases[2] ? this.scoreRunner(offense, defense, this.bases[2]) : 0;
    this.bases[2] = null;
    batterBox.rbi += runs;

    const ev = this.recordEvent(
      batter,
      pitcher,
      'SAC_FLY',
      runs,
      runs,
      `${batter.name}、犠牲フライで1点追加`,
    );
    this.checkWalkoff();
    return ev;
  }

  private resolveError(
    offense: SideRuntime,
    defense: SideRuntime,
    batter: Player,
    pitcher: Player,
    batterBox: BatterBoxLine,
  ): PlayByPlayEvent {
    batterBox.ab += 1;
    defense.errors += 1;
    offense.batterIndex += 1;

    let runs = 0;
    if (this.bases[2]) {
      runs += this.scoreRunner(offense, defense, { ...this.bases[2], isEarned: false });
      this.bases[2] = null;
    }
    if (this.bases[1]) {
      this.bases[2] = this.bases[1];
      this.bases[1] = null;
    }
    if (this.bases[0]) {
      this.bases[1] = this.bases[0];
      this.bases[0] = null;
    }
    this.bases[0] = {
      playerId: batter.id,
      responsiblePitcherId: pitcher.id,
      isEarned: false,
    };

    const ev = this.recordEvent(
      batter,
      pitcher,
      'ERROR',
      runs,
      0,
      `${batter.name}、相手のエラーで出塁${runs > 0 ? '（1点）' : ''}`,
    );
    this.checkWalkoff();
    return ev;
  }

  private scoreRunner(offense: SideRuntime, defense: SideRuntime, runner: RunnerOnBase): number {
    const prevDiff = this.homeScore - this.awayScore;

    if (this.half === 'TOP') {
      this.awayScore += 1;
      this.away.innings[this.inning - 1] += 1;
    } else {
      this.homeScore += 1;
      this.home.innings[this.inning - 1] += 1;
    }

    const rBox = offense.batterBoxes.get(runner.playerId);
    if (rBox) rBox.runs += 1;

    const respPBox = defense.pitcherBoxes.get(runner.responsiblePitcherId);
    if (respPBox) {
      respPBox.runsAllowed += 1;
      if (runner.isEarned) respPBox.earnedRuns += 1;
    }
    if (runner.responsiblePitcherId === defense.pitcherId) {
      defense.pitcherRuns += 1;
    }

    const nextDiff = this.homeScore - this.awayScore;
    if (prevDiff <= 0 && nextDiff > 0) {
      this.winCandidateId = this.home.pitcherId;
      this.loseCandidateId = runner.responsiblePitcherId;
    } else if (prevDiff >= 0 && nextDiff < 0) {
      this.winCandidateId = this.away.pitcherId;
      this.loseCandidateId = runner.responsiblePitcherId;
    } else if (nextDiff === 0) {
      this.winCandidateId = null;
      this.loseCandidateId = null;
    }

    return 1;
  }

  private checkWalkoff(): boolean {
    if (this.inning >= 9 && this.half === 'BOTTOM' && this.homeScore > this.awayScore) {
      this.highlights.push(`${this.inning}回裏 サヨナラ勝ち！`);
      this.finishGame();
      return true;
    }
    return false;
  }

  private advanceHalfInning(): void {
    this.outs = 0;
    this.bases = [null, null, null];

    if (this.half === 'TOP') {
      if (this.inning >= 9 && this.homeScore > this.awayScore) {
        this.finishGame();
        return;
      }
      this.half = 'BOTTOM';
    } else {
      const maxInnings = this.allowDraw ? 12 : 18;
      if (this.inning >= 9 && this.homeScore !== this.awayScore) {
        this.finishGame();
        return;
      }
      if (this.inning >= maxInnings) {
        this.finishGame();
        return;
      }
      this.inning += 1;
      this.half = 'TOP';
    }
  }

  private maybeAutoChangePitcher(defense: SideRuntime, _offense: SideRuntime): void {
    const current = this.players[defense.pitcherId];
    if (!current?.pitcher) return;

    const isStarter = defense.usedPitcherIds.size === 1;
    const scoreDiff =
      defense === this.home
        ? this.homeScore - this.awayScore
        : this.awayScore - this.homeScore;

    let shouldChange = false;
    if (isStarter) {
      const pitchCap = 72 + current.pitcher.stamina * 0.55;
      if (defense.pitcherPitches >= pitchCap) shouldChange = true;
      if (defense.pitcherRuns >= 5 && this.inning >= 4) shouldChange = true;
      if (this.inning >= 8 && Math.abs(scoreDiff) <= 3 && defense.pitcherPitches >= 90) {
        shouldChange = true;
      }
      if (this.inning >= 9 && scoreDiff > 0 && scoreDiff <= 3) {
        shouldChange = true;
      }
    } else {
      if (defense.pitcherOuts >= 3 && this.outs === 0) shouldChange = true;
      if (defense.pitcherPitches >= 32) shouldChange = true;
      if (defense.pitcherRuns >= 3) shouldChange = true;
    }

    if (!shouldChange) return;

    const nextPitcherId = this.pickBullpenPitcher(defense, scoreDiff);
    if (nextPitcherId) {
      if (!isStarter && this.inning >= 6 && scoreDiff > 0 && scoreDiff <= 3 && defense.pitcherOuts > 0) {
        this.holdPitcherIds.add(defense.pitcherId);
      }
      this.switchPitcher(defense, nextPitcherId);
    }
  }

  private pickBullpenPitcher(defense: SideRuntime, scoreDiff: number): string | null {
    const { closerId, setupIds, middleIds } = defense.team.relieverRoles;
    const isAvailable = (id: string | null | undefined): id is string => {
      if (!id || defense.usedPitcherIds.has(id)) return false;
      const p = this.players[id];
      return Boolean(p && p.pitcher && p.rosterStatus === 'ICHI_GUN' && p.injuryDays === 0);
    };

    if (this.inning >= 9 && scoreDiff > 0 && scoreDiff <= 3 && isAvailable(closerId)) {
      return closerId;
    }
    if (this.inning >= 7 && scoreDiff >= -1 && scoreDiff <= 3) {
      for (const id of setupIds) {
        if (isAvailable(id) && this.players[id].fatigue < 80) return id;
      }
    }
    const pool = [...middleIds, ...setupIds, ...(closerId ? [closerId] : [])].filter(isAvailable);
    if (pool.length > 0) {
      pool.sort((a, b) => this.players[a].fatigue - this.players[b].fatigue);
      return pool[0];
    }

    const emergency = getTeamPlayers(defense.team.id, this.players)
      .filter(
        (p) =>
          p.primaryPosition === 'P' &&
          p.rosterStatus === 'ICHI_GUN' &&
          !defense.usedPitcherIds.has(p.id),
      )
      .sort((a, b) => a.fatigue - b.fatigue);
    return emergency[0]?.id ?? null;
  }

  private switchPitcher(defense: SideRuntime, nextPitcherId: string): void {
    if (defense.usedPitcherIds.has(nextPitcherId)) return;
    const nextP = this.players[nextPitcherId];
    if (!nextP) return;

    defense.pitcherId = nextPitcherId;
    defense.usedPitcherIds.add(nextPitcherId);
    defense.pitcherPitches = 0;
    defense.pitcherOuts = 0;
    defense.pitcherRuns = 0;

    defense.pitcherBoxes.set(nextPitcherId, {
      playerId: nextPitcherId,
      playerName: nextP.name,
      outsPitched: 0,
      hitsAllowed: 0,
      hrAllowed: 0,
      bbAllowed: 0,
      so: 0,
      runsAllowed: 0,
      earnedRuns: 0,
      pitchesThrown: 0,
    });

    for (const slot of defense.lineup) {
      if (slot.position === 'P') {
        slot.playerId = nextPitcherId;
        if (!defense.batterBoxes.has(nextPitcherId)) {
          defense.batterBoxes.set(nextPitcherId, {
            playerId: nextPitcherId,
            playerName: nextP.name,
            order: slot.order,
            position: 'P',
            ab: 0,
            runs: 0,
            hits: 0,
            doubles: 0,
            triples: 0,
            hr: 0,
            rbi: 0,
            bb: 0,
            so: 0,
            sb: 0,
          });
        }
      }
    }
  }

  private recordEvent(
    batter: Player,
    pitcher: Player,
    resultType: PlayByPlayEvent['resultType'],
    runsScored: number,
    rbi: number,
    description: string,
  ): PlayByPlayEvent {
    const ev: PlayByPlayEvent = {
      inning: this.inning,
      half: this.half,
      outsBefore: this.outs,
      batterId: batter.id,
      batterName: batter.name,
      pitcherId: pitcher.id,
      pitcherName: pitcher.name,
      resultType,
      runsScored,
      rbi,
      homeScoreAfter: this.homeScore,
      awayScoreAfter: this.awayScore,
      description,
    };
    this.events.push(ev);
    return ev;
  }

  private finishGame(): void {
    this.finished = true;
    if (this.homeScore === this.awayScore) {
      this.winCandidateId = null;
      this.loseCandidateId = null;
      return;
    }

    const winSide = this.homeScore > this.awayScore ? this.home : this.away;
    const loseSide = this.homeScore > this.awayScore ? this.away : this.home;
    const winPitchers = Array.from(winSide.pitcherBoxes.values());

    let winId = this.winCandidateId;
    if (winId && winPitchers[0]?.playerId === winId && winPitchers[0].outsPitched < 15) {
      winId = winPitchers[1]?.playerId ?? winId;
    }
    if (!winId) {
      winId = winSide.pitcherId;
    }
    this.winCandidateId = winId;

    const winBox = winSide.pitcherBoxes.get(winId);
    if (winBox) winBox.decision = 'W';

    const loseId = this.loseCandidateId ?? loseSide.pitcherId;
    this.loseCandidateId = loseId;
    const loseBox = loseSide.pitcherBoxes.get(loseId);
    if (loseBox) loseBox.decision = 'L';

    const scoreDiff = Math.abs(this.homeScore - this.awayScore);
    const lastPitcherId = winSide.pitcherId;
    if (lastPitcherId !== winId && scoreDiff <= 3) {
      const lastBox = winSide.pitcherBoxes.get(lastPitcherId);
      if (lastBox && lastBox.outsPitched >= 1) {
        lastBox.decision = 'S';
      }
    }

    for (const hId of this.holdPitcherIds) {
      const hb = winSide.pitcherBoxes.get(hId);
      if (hb && !hb.decision) {
        hb.decision = 'H';
      }
    }
  }

  private buildBoxScore(): GameBoxScore {
    const winSide = this.homeScore > this.awayScore ? this.home : this.away;
    const saveLine = Array.from(winSide.pitcherBoxes.values()).find((p) => p.decision === 'S');

    return {
      id: `${this.saveId}:${this.game.id}`,
      saveId: this.saveId,
      gameId: this.game.id,
      year: this.game.year,
      dateIndex: this.game.dateIndex,
      dateLabel: this.game.dateLabel,
      gameType: this.game.gameType,
      homeTeamId: this.home.team.id,
      awayTeamId: this.away.team.id,
      stadiumName: this.home.team.stadiumName,
      attendance: this.attendance,
      useDH: this.game.useDH,
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      homeInnings: [...this.home.innings],
      awayInnings: [...this.away.innings],
      homeHits: this.home.hits,
      awayHits: this.away.hits,
      homeErrors: this.home.errors,
      awayErrors: this.away.errors,
      homeBatters: Array.from(this.home.batterBoxes.values()),
      awayBatters: Array.from(this.away.batterBoxes.values()),
      homePitchers: Array.from(this.home.pitcherBoxes.values()),
      awayPitchers: Array.from(this.away.pitcherBoxes.values()),
      winningPitcherId: this.winCandidateId,
      losingPitcherId: this.loseCandidateId,
      savePitcherId: saveLine?.playerId ?? null,
      highlights: this.highlights,
    };
  }
}

/**
 * 試合結果のボックススコアを選手のシーズン成績・通算成績・疲労度へ反映する。
 */
export function applyBoxScoreToPlayers(
  box: GameBoxScore,
  players: Record<string, Player>,
  countTowardsSeasonStats: boolean,
): void {
  const allBatters = [...box.homeBatters, ...box.awayBatters];
  for (const line of allBatters) {
    const p = players[line.playerId];
    if (!p) continue;
    p.fatigue = clamp(p.fatigue + 6, 0, 100);
    if (!countTowardsSeasonStats) continue;

    for (const target of [p.seasonStats.batting, p.careerStats.batting]) {
      target.games += 1;
      target.ab += line.ab;
      target.pa += line.ab + line.bb;
      target.hits += line.hits;
      target.doubles += line.doubles;
      target.triples += line.triples;
      target.hr += line.hr;
      target.rbi += line.rbi;
      target.runs += line.runs;
      target.bb += line.bb;
      target.so += line.so;
      target.sb += line.sb;
    }
  }

  const allPitchers = [...box.homePitchers, ...box.awayPitchers];
  for (let i = 0; i < allPitchers.length; i++) {
    const line = allPitchers[i];
    const p = players[line.playerId];
    if (!p) continue;
    const isHomeStarter = box.homePitchers[0]?.playerId === line.playerId;
    const isAwayStarter = box.awayPitchers[0]?.playerId === line.playerId;
    const isStarter = isHomeStarter || isAwayStarter;

    const fatigueGain = Math.round(line.pitchesThrown * 0.65 + (isStarter ? 15 : 10));
    p.fatigue = clamp(p.fatigue + fatigueGain, 0, 100);
    if (!countTowardsSeasonStats) continue;

    for (const target of [p.seasonStats.pitching, p.careerStats.pitching]) {
      target.games += 1;
      if (isStarter) target.gamesStarted += 1;
      if (line.decision === 'W') target.wins += 1;
      if (line.decision === 'L') target.losses += 1;
      if (line.decision === 'S') target.saves += 1;
      if (line.decision === 'H') target.holds += 1;
      target.outsPitched += line.outsPitched;
      target.hitsAllowed += line.hitsAllowed;
      target.hrAllowed += line.hrAllowed;
      target.bbAllowed += line.bbAllowed;
      target.so += line.so;
      target.runsAllowed += line.runsAllowed;
      target.earnedRuns += line.earnedRuns;
      target.pitchesThrown += line.pitchesThrown;
    }
  }
}
