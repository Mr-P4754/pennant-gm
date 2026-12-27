import { TEAM_MASTERS } from '../data/teams';
import type { GameType, ScheduleGame } from '../types/match';
import { PRNG } from './prng';

/**
 * 6チーム総当たり（5ラウンド）のペアリングをサークル法で生成する。
 * 各ラウンドで全6チームがちょうど1試合ずつ対戦する。
 */
function buildRoundRobin6(teamIds: string[]): Array<Array<[string, string]>> {
  const arr = [...teamIds];
  const homeCounts = new Map<string, number>(teamIds.map((id) => [id, 0]));
  const rounds: Array<Array<[string, string]>> = [];
  for (let r = 0; r < 5; r++) {
    const pairs: Array<[string, string]> = [];
    for (let i = 0; i < 3; i++) {
      const a = arr[i];
      const b = arr[5 - i];
      const ha = homeCounts.get(a) ?? 0;
      const hb = homeCounts.get(b) ?? 0;
      // ホーム回数が少ない方を優先してホームにし、5試合で必ず2勝3敗（差1）に収める
      const aIsHome = ha < hb ? true : hb < ha ? false : (r + i) % 2 === 0;
      if (aIsHome) {
        pairs.push([a, b]);
        homeCounts.set(a, ha + 1);
      } else {
        pairs.push([b, a]);
        homeCounts.set(b, hb + 1);
      }
    }
    rounds.push(pairs);
    // 0番目を固定し、1〜5番目を回転
    const last = arr.pop()!;
    arr.splice(1, 0, last);
  }
  return rounds;
}

/** 基準日（3月28日）から offset 日後の "M/D" ラベルを生成 */
export function formatSeasonDateLabel(year: number, dayOffset: number): string {
  const base = new Date(Date.UTC(year, 2, 28)); // 3/28
  base.setUTCDate(base.getUTCDate() + dayOffset);
  return `${base.getUTCMonth() + 1}/${base.getUTCDate()}`;
}

interface DayMatchup {
  homeTeamId: string;
  awayTeamId: string;
  gameType: GameType;
  useDH: boolean;
}

/**
 * 60試合または143試合の公式戦日程を生成する。
 * - 143試合: 同一リーグ 125試合（5相手×25試合）＋ 交流戦 18試合（6相手×3試合）
 * - 60試合 : 同一リーグ 50試合（5相手×10試合）＋ 交流戦 10試合（5相手×2試合）
 * 全12球団の試合数が正確に一致し、同日重複が発生しないことを保証する。
 */
export function generateRegularSeasonSchedule(
  year: number,
  gamesPerSeason: 60 | 143,
  rng: PRNG,
): ScheduleGame[] {
  const cuIds = rng.shuffle(TEAM_MASTERS.filter((t) => t.leagueId === 'CU').map((t) => t.id));
  const pfIds = rng.shuffle(TEAM_MASTERS.filter((t) => t.leagueId === 'PF').map((t) => t.id));

  const cuBaseRounds = buildRoundRobin6(cuIds);
  const pfBaseRounds = buildRoundRobin6(pfIds);

  const days: DayMatchup[][] = [];

  /** 同一リーグの1カード（seriesLength連戦）を追加 */
  const pushLeagueRound = (roundIndex: number, seriesLength: number, flipHome: boolean) => {
    const cuPairs = cuBaseRounds[roundIndex % 5];
    const pfPairs = pfBaseRounds[roundIndex % 5];
    for (let g = 0; g < seriesLength; g++) {
      const dayGames: DayMatchup[] = [];
      for (const [a, b] of cuPairs) {
        const home = flipHome ? b : a;
        const away = flipHome ? a : b;
        dayGames.push({ homeTeamId: home, awayTeamId: away, gameType: 'REGULAR', useDH: false });
      }
      for (const [a, b] of pfPairs) {
        const home = flipHome ? b : a;
        const away = flipHome ? a : b;
        dayGames.push({ homeTeamId: home, awayTeamId: away, gameType: 'REGULAR', useDH: true });
      }
      days.push(dayGames);
    }
  };

  /** 交流戦ブロックを構築 */
  const buildInterleagueDays = (): DayMatchup[][] => {
    const ilDays: DayMatchup[][] = [];
    if (gamesPerSeason === 143) {
      // 6相手 × 3連戦 = 18試合（各球団ホーム3カード・ビジター3カード）
      for (let r = 0; r < 6; r++) {
        const cuIsHome = (r + year) % 2 === 0;
        for (let g = 0; g < 3; g++) {
          const dayGames: DayMatchup[] = [];
          for (let i = 0; i < 6; i++) {
            const cu = cuIds[i];
            const pf = pfIds[(i + r) % 6];
            // ホーム球団のリーグのDHルールを適用（NPB交流戦準拠）
            dayGames.push(
              cuIsHome
                ? { homeTeamId: cu, awayTeamId: pf, gameType: 'INTERLEAGUE', useDH: false }
                : { homeTeamId: pf, awayTeamId: cu, gameType: 'INTERLEAGUE', useDH: true },
            );
          }
          ilDays.push(dayGames);
        }
      }
    } else {
      // 60試合モード: 5相手 × 2試合 = 10試合（ホーム1・ビジター1）
      for (let r = 0; r < 5; r++) {
        for (let g = 0; g < 2; g++) {
          const cuIsHome = (g + r + year) % 2 === 0;
          const dayGames: DayMatchup[] = [];
          for (let i = 0; i < 6; i++) {
            const cu = cuIds[i];
            const pf = pfIds[(i + r) % 6];
            dayGames.push(
              cuIsHome
                ? { homeTeamId: cu, awayTeamId: pf, gameType: 'INTERLEAGUE', useDH: false }
                : { homeTeamId: pf, awayTeamId: cu, gameType: 'INTERLEAGUE', useDH: true },
            );
          }
          ilDays.push(dayGames);
        }
      }
    }
    return ilDays;
  };

  if (gamesPerSeason === 143) {
    // 同一リーグ125試合 = 3連戦×8巡(120試合) + 1試合×1巡(5試合)
    // 前半 3巡(45試合) -> 交流戦(18試合) -> 後半 5巡+1試合(80試合)
    // 8巡(偶数)で完全均等化し、最後の1巡は各ラウンドのホーム/ビジター差が最大1に収まる
    const seriesLengths = [3, 3, 3, 3, 3, 3, 3, 3, 1];
    for (let cycle = 0; cycle < 3; cycle++) {
      for (let r = 0; r < 5; r++) {
        pushLeagueRound(r, seriesLengths[cycle], cycle % 2 === 1);
      }
    }
    days.push(...buildInterleagueDays());
    for (let cycle = 3; cycle < seriesLengths.length; cycle++) {
      for (let r = 0; r < 5; r++) {
        // 8巡(cycle 0..7)は偶数回で完全均等。9巡目(cycle 8)は反転せずそのまま使い最大差1に収める
        const flip = cycle === 8 ? false : cycle % 2 === 1;
        pushLeagueRound(r, seriesLengths[cycle], flip);
      }
    }
  } else {
    // 60試合モード: 同一リーグ50試合 = 2連戦×5巡(50試合)
    // 前半 2巡(20試合) -> 交流戦(10試合) -> 後半 3巡(30試合)
    // 4巡目までは巡ごとにホーム/ビジターを反転し、5巡目(2連戦)は1試合ごとに反転して完全均等化する
    for (let cycle = 0; cycle < 2; cycle++) {
      for (let r = 0; r < 5; r++) {
        pushLeagueRound(r, 2, cycle % 2 === 1);
      }
    }
    days.push(...buildInterleagueDays());
    for (let cycle = 2; cycle < 4; cycle++) {
      for (let r = 0; r < 5; r++) {
        pushLeagueRound(r, 2, cycle % 2 === 1);
      }
    }
    // 5巡目はホーム1・ビジター1で全チーム均等化
    for (let r = 0; r < 5; r++) {
      pushLeagueRound(r, 1, false);
      pushLeagueRound(r, 1, true);
    }
  }

  // 6試合ごとに1日の移動・休養日を入れてカレンダー上の日付を割り当てる
  const schedule: ScheduleGame[] = [];
  let calendarOffset = 0;
  let gameCounter = 1;

  for (let d = 0; d < days.length; d++) {
    if (d > 0 && d % 6 === 0) {
      calendarOffset += 1; // 週1日の休養日
    }
    const dateLabel = formatSeasonDateLabel(year, calendarOffset);
    for (const m of days[d]) {
      schedule.push({
        id: `G_${year}_${String(gameCounter++).padStart(4, '0')}`,
        year,
        dateIndex: d,
        dateLabel,
        gameType: m.gameType,
        homeTeamId: m.homeTeamId,
        awayTeamId: m.awayTeamId,
        useDH: m.useDH,
        played: false,
        homeScore: 0,
        awayScore: 0,
        innings: 9,
        winningPitcherId: null,
        losingPitcherId: null,
        savePitcherId: null,
        attendance: 0,
      });
    }
    calendarOffset += 1;
  }

  return schedule;
}
