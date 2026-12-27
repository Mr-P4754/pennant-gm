import type { GameState } from '../types/game';
import type { Player } from '../types/player';
import type { LeagueId } from '../types/team';

/** 順位表の1球団分の行 */
export interface StandingRow {
  teamId: string;
  teamName: string;
  shortName: string;
  primaryColor: string;
  leagueId: LeagueId;
  rank: number;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  winPct: number;
  gamesBehind: number;
  runsScored: number;
  runsAllowed: number;
  runDiff: number;
  last10Wins: number;
  last10Losses: number;
  streak: string; // 例: "W3", "L2", "-"
}

/** 指定リーグの公式戦順位表を算出する */
export function computeLeagueStandings(
  state: GameState,
  leagueId: LeagueId,
): StandingRow[] {
  const leagueTeams = Object.values(state.teams).filter((t) => t.leagueId === leagueId);
  const map = new Map<
    string,
    {
      wins: number;
      losses: number;
      draws: number;
      rs: number;
      ra: number;
      recent: Array<'W' | 'L' | 'D'>;
    }
  >();

  for (const t of leagueTeams) {
    map.set(t.id, { wins: 0, losses: 0, draws: 0, rs: 0, ra: 0, recent: [] });
  }

  for (const g of state.schedule) {
    if (!g.played) continue;
    if (g.gameType !== 'REGULAR' && g.gameType !== 'INTERLEAGUE') continue;

    const homeRec = map.get(g.homeTeamId);
    const awayRec = map.get(g.awayTeamId);

    if (homeRec) {
      homeRec.rs += g.homeScore;
      homeRec.ra += g.awayScore;
      if (g.homeScore > g.awayScore) {
        homeRec.wins += 1;
        homeRec.recent.push('W');
      } else if (g.homeScore < g.awayScore) {
        homeRec.losses += 1;
        homeRec.recent.push('L');
      } else {
        homeRec.draws += 1;
        homeRec.recent.push('D');
      }
    }

    if (awayRec) {
      awayRec.rs += g.awayScore;
      awayRec.ra += g.homeScore;
      if (g.awayScore > g.homeScore) {
        awayRec.wins += 1;
        awayRec.recent.push('W');
      } else if (g.awayScore < g.homeScore) {
        awayRec.losses += 1;
        awayRec.recent.push('L');
      } else {
        awayRec.draws += 1;
        awayRec.recent.push('D');
      }
    }
  }

  const rows: StandingRow[] = leagueTeams.map((team) => {
    const rec = map.get(team.id)!;
    const decided = rec.wins + rec.losses;
    const winPct = decided > 0 ? rec.wins / decided : 0.5;
    const last10 = rec.recent.slice(-10);
    const last10Wins = last10.filter((r) => r === 'W').length;
    const last10Losses = last10.filter((r) => r === 'L').length;

    let streak = '-';
    if (rec.recent.length > 0) {
      const last = rec.recent[rec.recent.length - 1];
      let count = 0;
      for (let i = rec.recent.length - 1; i >= 0; i--) {
        if (rec.recent[i] === last) count++;
        else break;
      }
      streak = `${last}${count}`;
    }

    return {
      teamId: team.id,
      teamName: team.name,
      shortName: team.shortName,
      primaryColor: team.primaryColor,
      leagueId,
      rank: 1,
      games: rec.wins + rec.losses + rec.draws,
      wins: rec.wins,
      losses: rec.losses,
      draws: rec.draws,
      winPct,
      gamesBehind: 0,
      runsScored: rec.rs,
      runsAllowed: rec.ra,
      runDiff: rec.rs - rec.ra,
      last10Wins,
      last10Losses,
      streak,
    };
  });

  // 勝率 → 勝利数 → 得失点差 でソート
  rows.sort((a, b) => {
    if (b.winPct !== a.winPct) return b.winPct - a.winPct;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return b.runDiff - a.runDiff;
  });

  const leader = rows[0];
  rows.forEach((row, idx) => {
    row.rank = idx + 1;
    if (idx === 0) {
      row.gamesBehind = 0;
    } else {
      row.gamesBehind = ((leader.wins - row.wins) + (row.losses - leader.losses)) / 2;
    }
  });

  return rows;
}

/** 現在の進行試合数に基づく暫定規定打席を算出 */
export function getQualifyingPA(state: GameState): number {
  const playedPerTeam = Math.max(
    1,
    Math.round(
      state.schedule.filter((g) => g.played && (g.gameType === 'REGULAR' || g.gameType === 'INTERLEAGUE'))
        .length / 6,
    ),
  );
  return Math.max(1, Math.floor(playedPerTeam * 3.1));
}

/** 現在の進行試合数に基づく暫定規定投球回（アウト数）を算出 */
export function getQualifyingOuts(state: GameState): number {
  const playedPerTeam = Math.max(
    1,
    Math.round(
      state.schedule.filter((g) => g.played && (g.gameType === 'REGULAR' || g.gameType === 'INTERLEAGUE'))
        .length / 6,
    ),
  );
  return playedPerTeam * 3;
}

export type BatterLeaderMetric = 'AVG' | 'HR' | 'RBI' | 'HITS' | 'SB' | 'OPS';
export type PitcherLeaderMetric = 'ERA' | 'WINS' | 'SO' | 'SAVES' | 'HOLDS';

/** 打撃個人ランキングを取得 */
export function getBatterLeaders(
  state: GameState,
  metric: BatterLeaderMetric,
  leagueFilter: LeagueId | 'ALL' = 'ALL',
  limit = 15,
): Player[] {
  const minPA = metric === 'AVG' || metric === 'OPS' ? getQualifyingPA(state) : 1;
  const list = Object.values(state.players).filter((p) => {
    if (!p.teamId || p.isRetired || p.primaryPosition === 'P') return false;
    if (leagueFilter !== 'ALL' && state.teams[p.teamId]?.leagueId !== leagueFilter) return false;
    return p.seasonStats.batting.pa >= minPA;
  });

  const calcOPS = (p: Player): number => {
    const b = p.seasonStats.batting;
    if (b.ab <= 0 || b.pa <= 0) return 0;
    const obp = (b.hits + b.bb) / b.pa;
    const singles = b.hits - b.doubles - b.triples - b.hr;
    const slg = (singles + b.doubles * 2 + b.triples * 3 + b.hr * 4) / b.ab;
    return obp + slg;
  };

  list.sort((a, b) => {
    const ba = a.seasonStats.batting;
    const bb = b.seasonStats.batting;
    switch (metric) {
      case 'AVG':
        return bb.hits / Math.max(1, bb.ab) - ba.hits / Math.max(1, ba.ab);
      case 'HR':
        return bb.hr - ba.hr || bb.rbi - ba.rbi;
      case 'RBI':
        return bb.rbi - ba.rbi || bb.hr - ba.hr;
      case 'HITS':
        return bb.hits - ba.hits;
      case 'SB':
        return bb.sb - ba.sb;
      case 'OPS':
        return calcOPS(b) - calcOPS(a);
    }
  });

  return list.slice(0, limit);
}

/** 投手個人ランキングを取得 */
export function getPitcherLeaders(
  state: GameState,
  metric: PitcherLeaderMetric,
  leagueFilter: LeagueId | 'ALL' = 'ALL',
  limit = 15,
): Player[] {
  const minOuts = metric === 'ERA' ? getQualifyingOuts(state) : 3;
  const list = Object.values(state.players).filter((p) => {
    if (!p.teamId || p.isRetired || !p.pitcher) return false;
    if (leagueFilter !== 'ALL' && state.teams[p.teamId]?.leagueId !== leagueFilter) return false;
    return p.seasonStats.pitching.outsPitched >= minOuts;
  });

  list.sort((a, b) => {
    const pa = a.seasonStats.pitching;
    const pb = b.seasonStats.pitching;
    switch (metric) {
      case 'ERA': {
        const eraA = (pa.earnedRuns * 27) / Math.max(1, pa.outsPitched);
        const eraB = (pb.earnedRuns * 27) / Math.max(1, pb.outsPitched);
        return eraA - eraB;
      }
      case 'WINS':
        return pb.wins - pa.wins || pa.losses - pb.losses;
      case 'SO':
        return pb.so - pa.so;
      case 'SAVES':
        return pb.saves - pa.saves;
      case 'HOLDS':
        return pb.holds - pa.holds;
    }
  });

  return list.slice(0, limit);
}
