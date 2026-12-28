import { SPECIAL_ABILITY_MAP } from '../data/abilities';
import type {
  AwardWinner,
  GameState,
  HallOfFameEntry,
  LeagueAwards,
  NewsItem,
  SeasonAwards,
} from '../types/game';
import type { Player } from '../types/player';
import type { Coach, CoachRank, CoachRole, LeagueId } from '../types/team';
import { ensureTeamCoaches } from './growth';
import { calcPlayerOverall, formatAvg, formatEra, formatInnings, POSITION_LABELS } from './rank';
import {
  computeLeagueStandings,
  getBatterLeaders,
  getPitcherLeaders,
  getQualifyingOuts,
} from './standings';

function toWinner(player: Player | undefined, statLabel: string): AwardWinner | null {
  if (!player || !player.teamId) return null;
  return {
    playerId: player.id,
    playerName: player.name,
    teamId: player.teamId,
    statLabel,
  };
}

/** MVP評価スコアを算出（優勝・上位チーム補正込み） */
function calcMvpScore(player: Player, teamRank: number): number {
  const rankBonus = teamRank === 1 ? 1.28 : teamRank === 2 ? 1.12 : teamRank === 3 ? 1.04 : 0.92;
  if (player.primaryPosition === 'P') {
    const sp = player.seasonStats.pitching;
    if (sp.outsPitched < 60) return 0;
    const era = (sp.earnedRuns * 27) / Math.max(1, sp.outsPitched);
    const base =
      sp.wins * 14 -
      sp.losses * 4 +
      sp.saves * 5.5 +
      sp.holds * 3.8 +
      sp.so * 0.45 +
      Math.max(0, 4.5 - era) * 35 +
      (sp.outsPitched / 3) * 0.6;
    return base * rankBonus;
  }
  const sb = player.seasonStats.batting;
  if (sb.pa < 80) return 0;
  const avg = sb.hits / Math.max(1, sb.ab);
  const base =
    avg * 260 + sb.hr * 5.2 + sb.rbi * 1.8 + sb.hits * 0.95 + sb.sb * 1.4 + sb.bb * 0.55;
  return base * rankBonus;
}

/** 1リーグ分の年間タイトル・ベストナインを算出 */
function computeLeagueAwards(state: GameState, leagueId: LeagueId): LeagueAwards {
  const standings = computeLeagueStandings(state, leagueId);
  const rankMap = new Map(standings.map((r) => [r.teamId, r.rank]));

  const leaguePlayers = Object.values(state.players).filter(
    (p) => !p.isRetired && p.teamId && state.teams[p.teamId]?.leagueId === leagueId,
  );

  // MVP
  const mvpSorted = [...leaguePlayers].sort(
    (a, b) =>
      calcMvpScore(b, rankMap.get(b.teamId!) ?? 6) - calcMvpScore(a, rankMap.get(a.teamId!) ?? 6),
  );
  const mvpPlayer = mvpSorted[0];
  const mvpStat = mvpPlayer
    ? mvpPlayer.primaryPosition === 'P'
      ? `防${formatEra(mvpPlayer.seasonStats.pitching.earnedRuns, mvpPlayer.seasonStats.pitching.outsPitched)} ${mvpPlayer.seasonStats.pitching.wins}勝${mvpPlayer.seasonStats.pitching.saves > 0 ? ` ${mvpPlayer.seasonStats.pitching.saves}S` : ''}`
      : `${formatAvg(mvpPlayer.seasonStats.batting.hits, mvpPlayer.seasonStats.batting.ab)} ${mvpPlayer.seasonStats.batting.hr}本 ${mvpPlayer.seasonStats.batting.rbi}点`
    : '';

  // 新人王（プロ3年目以内かつ24歳以下、またはプロ1年目）
  const rookieCandidates = leaguePlayers
    .filter((p) => p.proYears <= 1 || (p.proYears <= 3 && p.age <= 24))
    .sort((a, b) => calcMvpScore(b, 3) - calcMvpScore(a, 3));
  const rookiePlayer = rookieCandidates[0];
  const rookieStat = rookiePlayer
    ? rookiePlayer.primaryPosition === 'P'
      ? `防${formatEra(rookiePlayer.seasonStats.pitching.earnedRuns, rookiePlayer.seasonStats.pitching.outsPitched)} ${rookiePlayer.seasonStats.pitching.wins}勝`
      : `${formatAvg(rookiePlayer.seasonStats.batting.hits, rookiePlayer.seasonStats.batting.ab)} ${rookiePlayer.seasonStats.batting.hr}本 ${rookiePlayer.seasonStats.batting.rbi}点`
    : '';

  // 打撃タイトル5部門
  const avgLead = getBatterLeaders(state, 'AVG', leagueId, 1)[0];
  const hrLead = getBatterLeaders(state, 'HR', leagueId, 1)[0];
  const rbiLead = getBatterLeaders(state, 'RBI', leagueId, 1)[0];
  const hitsLead = getBatterLeaders(state, 'HITS', leagueId, 1)[0];
  const sbLead = getBatterLeaders(state, 'SB', leagueId, 1)[0];

  // 投手タイトル5部門
  const eraLead = getPitcherLeaders(state, 'ERA', leagueId, 1)[0];
  const winsLead = getPitcherLeaders(state, 'WINS', leagueId, 1)[0];
  const soLead = getPitcherLeaders(state, 'SO', leagueId, 1)[0];
  const savesLead = getPitcherLeaders(state, 'SAVES', leagueId, 1)[0];
  const holdsLead = getPitcherLeaders(state, 'HOLDS', leagueId, 1)[0];

  // ベストナイン（投・捕・一・二・三・遊・外×3）
  const bestNine: Array<{ positionLabel: string; winner: AwardWinner }> = [];
  const pickPosBest = (posLabel: string, filterFn: (p: Player) => boolean, count = 1) => {
    const sorted = leaguePlayers
      .filter(filterFn)
      .sort((a, b) => calcMvpScore(b, 3) - calcMvpScore(a, 3));
    for (const p of sorted.slice(0, count)) {
      const stat =
        p.primaryPosition === 'P'
          ? `防${formatEra(p.seasonStats.pitching.earnedRuns, p.seasonStats.pitching.outsPitched)} ${p.seasonStats.pitching.wins}勝`
          : `${formatAvg(p.seasonStats.batting.hits, p.seasonStats.batting.ab)} ${p.seasonStats.batting.hr}本 ${p.seasonStats.batting.rbi}点`;
      const w = toWinner(p, stat);
      if (w) bestNine.push({ positionLabel: posLabel, winner: w });
    }
  };
  pickPosBest('投手', (p) => p.primaryPosition === 'P');
  pickPosBest('捕手', (p) => p.primaryPosition === 'C');
  pickPosBest('一塁', (p) => p.primaryPosition === '1B');
  pickPosBest('二塁', (p) => p.primaryPosition === '2B');
  pickPosBest('三塁', (p) => p.primaryPosition === '3B');
  pickPosBest('遊撃', (p) => p.primaryPosition === 'SS');
  pickPosBest(
    '外野',
    (p) => p.primaryPosition === 'LF' || p.primaryPosition === 'CF' || p.primaryPosition === 'RF',
    3,
  );

  return {
    leagueId,
    mvp: toWinner(mvpPlayer, mvpStat),
    rookie: toWinner(rookiePlayer, rookieStat),
    battingAvg: toWinner(
      avgLead,
      avgLead ? formatAvg(avgLead.seasonStats.batting.hits, avgLead.seasonStats.batting.ab) : '',
    ),
    homeRuns: toWinner(hrLead, hrLead ? `${hrLead.seasonStats.batting.hr}本` : ''),
    rbi: toWinner(rbiLead, rbiLead ? `${rbiLead.seasonStats.batting.rbi}打点` : ''),
    hits: toWinner(hitsLead, hitsLead ? `${hitsLead.seasonStats.batting.hits}安打` : ''),
    stolenBases: toWinner(sbLead, sbLead ? `${sbLead.seasonStats.batting.sb}盗塁` : ''),
    era: toWinner(
      eraLead,
      eraLead
        ? formatEra(eraLead.seasonStats.pitching.earnedRuns, eraLead.seasonStats.pitching.outsPitched)
        : '',
    ),
    wins: toWinner(winsLead, winsLead ? `${winsLead.seasonStats.pitching.wins}勝` : ''),
    strikeouts: toWinner(soLead, soLead ? `${soLead.seasonStats.pitching.so}奪三振` : ''),
    saves: toWinner(savesLead, savesLead ? `${savesLead.seasonStats.pitching.saves}S` : ''),
    holds: toWinner(holdsLead, holdsLead ? `${holdsLead.seasonStats.pitching.holds}H` : ''),
    bestNine,
  };
}

/** 12球団全体の年間タイトル（沢村賞＋セ・パ両リーグ表彰）を算出 */
export function computeSeasonAwards(state: GameState): SeasonAwards {
  const cu = computeLeagueAwards(state, 'CU');
  const pf = computeLeagueAwards(state, 'PF');

  // 沢村賞（12球団の先発投手から規定投球回以上＆最優秀スコアを選出）
  const minOuts = getQualifyingOuts(state);
  const starters = Object.values(state.players)
    .filter(
      (p) =>
        !p.isRetired &&
        p.teamId &&
        p.primaryPosition === 'P' &&
        p.seasonStats.pitching.gamesStarted >= 5 &&
        p.seasonStats.pitching.outsPitched >= minOuts * 0.85,
    )
    .sort((a, b) => calcMvpScore(b, 2) - calcMvpScore(a, 2));
  const sawamuraP = starters[0];
  const sawamura = toWinner(
    sawamuraP,
    sawamuraP
      ? `防${formatEra(sawamuraP.seasonStats.pitching.earnedRuns, sawamuraP.seasonStats.pitching.outsPitched)} ${sawamuraP.seasonStats.pitching.wins}勝 ${sawamuraP.seasonStats.pitching.so}K`
      : '',
  );

  return { year: state.year, sawamura, cu, pf };
}

/** 算出した年間タイトルを各選手の awardsHistory へ刻み、自球団受賞者をニュース通知する */
export function recordSeasonAwardsToPlayers(
  state: GameState,
  awards: SeasonAwards,
  onNews: (item: Omit<NewsItem, 'id'>) => void,
): void {
  const grant = (winner: AwardWinner | null, titleName: string) => {
    if (!winner) return;
    const p = state.players[winner.playerId];
    if (!p) return;
    if (!p.awardsHistory) p.awardsHistory = [];
    p.awardsHistory.push({ year: awards.year, title: titleName });

    if (winner.teamId === state.userTeamId) {
      onNews({
        year: awards.year,
        dateLabel: 'タイトル表彰',
        category: 'RECORD',
        title: `【タイトル受賞！】${p.name}が「${titleName}」を獲得！`,
        detail: `成績：${winner.statLabel}`,
      });
    }
  };

  grant(awards.sawamura, '沢村賞');
  for (const lg of [awards.cu, awards.pf]) {
    grant(lg.mvp, 'MVP');
    grant(lg.rookie, '新人王');
    grant(lg.battingAvg, '首位打者');
    grant(lg.homeRuns, '本塁打王');
    grant(lg.rbi, '打点王');
    grant(lg.hits, '最多安打');
    grant(lg.stolenBases, '盗塁王');
    grant(lg.era, '最優秀防御率');
    grant(lg.wins, '最多勝');
    grant(lg.strikeouts, '最多奪三振');
    grant(lg.saves, '最多セーブ');
    grant(lg.holds, '最優秀中継ぎ');
  }
}

// =========================================================================
// 通算記録ランキング（現役＋引退選手横断）
// =========================================================================

export type CareerBatterMetric = 'HITS' | 'HR' | 'RBI' | 'SB' | 'AVG';
export type CareerPitcherMetric = 'WINS' | 'SO' | 'SAVES' | 'HOLDS' | 'ERA';

export interface CareerRankRow {
  player: Player;
  displayValue: string;
  subLabel: string;
}

export function getCareerBatterRankings(
  state: GameState,
  metric: CareerBatterMetric,
  opts?: { activeOnly?: boolean; userTeamOnly?: boolean; limit?: number },
): CareerRankRow[] {
  const limit = opts?.limit ?? 20;
  const list = Object.values(state.players).filter((p) => {
    if (p.primaryPosition === 'P') return false;
    if (opts?.activeOnly && p.isRetired) return false;
    if (opts?.userTeamOnly && p.teamId !== state.userTeamId) return false;
    const cb = p.careerStats.batting;
    if (metric === 'AVG') return cb.ab >= 200;
    return cb.games > 0;
  });

  list.sort((a, b) => {
    const ba = a.careerStats.batting;
    const bb = b.careerStats.batting;
    switch (metric) {
      case 'HITS':
        return bb.hits - ba.hits;
      case 'HR':
        return bb.hr - ba.hr || bb.rbi - ba.rbi;
      case 'RBI':
        return bb.rbi - ba.rbi;
      case 'SB':
        return bb.sb - ba.sb;
      case 'AVG':
        return bb.hits / Math.max(1, bb.ab) - ba.hits / Math.max(1, ba.ab);
    }
  });

  return list.slice(0, limit).map((p) => {
    const cb = p.careerStats.batting;
    const displayValue =
      metric === 'HITS'
        ? `${cb.hits}安打`
        : metric === 'HR'
          ? `${cb.hr}本`
          : metric === 'RBI'
            ? `${cb.rbi}打点`
            : metric === 'SB'
              ? `${cb.sb}盗塁`
              : formatAvg(cb.hits, cb.ab);
    return {
      player: p,
      displayValue,
      subLabel: `${cb.games}試合 ${formatAvg(cb.hits, cb.ab)} ${cb.hr}本 ${cb.rbi}点`,
    };
  });
}

export function getCareerPitcherRankings(
  state: GameState,
  metric: CareerPitcherMetric,
  opts?: { activeOnly?: boolean; userTeamOnly?: boolean; limit?: number },
): CareerRankRow[] {
  const limit = opts?.limit ?? 20;
  const list = Object.values(state.players).filter((p) => {
    if (p.primaryPosition !== 'P') return false;
    if (opts?.activeOnly && p.isRetired) return false;
    if (opts?.userTeamOnly && p.teamId !== state.userTeamId) return false;
    const cp = p.careerStats.pitching;
    if (metric === 'ERA') return cp.outsPitched >= 180; // 60回以上
    return cp.games > 0;
  });

  list.sort((a, b) => {
    const pa = a.careerStats.pitching;
    const pb = b.careerStats.pitching;
    switch (metric) {
      case 'WINS':
        return pb.wins - pa.wins || pa.losses - pb.losses;
      case 'SO':
        return pb.so - pa.so;
      case 'SAVES':
        return pb.saves - pa.saves;
      case 'HOLDS':
        return pb.holds - pa.holds;
      case 'ERA': {
        const eraA = (pa.earnedRuns * 27) / Math.max(1, pa.outsPitched);
        const eraB = (pb.earnedRuns * 27) / Math.max(1, pb.outsPitched);
        return eraA - eraB;
      }
    }
  });

  return list.slice(0, limit).map((p) => {
    const cp = p.careerStats.pitching;
    const displayValue =
      metric === 'WINS'
        ? `${cp.wins}勝`
        : metric === 'SO'
          ? `${cp.so}奪三振`
          : metric === 'SAVES'
            ? `${cp.saves}S`
            : metric === 'HOLDS'
              ? `${cp.holds}H`
              : formatEra(cp.earnedRuns, cp.outsPitched);
    return {
      player: p,
      displayValue,
      subLabel: `${cp.games}登板 ${formatInnings(cp.outsPitched)}回 ${cp.wins}勝${cp.losses}敗 防${formatEra(cp.earnedRuns, cp.outsPitched)}`,
    };
  });
}

// =========================================================================
// 殿堂入り審査 ＆ 引退選手のコーチ転身（パワプロ名物）
// =========================================================================

/** 試合数制（60/143）に応じた殿堂入り基準値を返す */
export function getHallOfFameThresholds(gamesPerSeason: 60 | 143) {
  const s = gamesPerSeason === 60 ? 0.5 : 1.0;
  return {
    hits: Math.round(1800 * s),
    hr: Math.round(250 * s),
    rbi: Math.round(950 * s),
    wins: Math.round(150 * s),
    saves: Math.round(150 * s),
    holds: Math.round(180 * s),
    so: Math.round(1500 * s),
    awards: 5,
  };
}

/** 選手の殿堂入り適格を審査し、達成していれば HallOfFameEntry を返す */
export function evaluateHallOfFame(
  player: Player,
  year: number,
  gamesPerSeason: 60 | 143,
): HallOfFameEntry | null {
  const th = getHallOfFameThresholds(gamesPerSeason);
  const awardsCount = player.awardsHistory?.length ?? 0;
  const reasons: string[] = [];

  if (player.primaryPosition === 'P') {
    const cp = player.careerStats.pitching;
    if (cp.wins >= th.wins) reasons.push(`通算${cp.wins}勝`);
    if (cp.saves >= th.saves) reasons.push(`通算${cp.saves}セーブ`);
    if (cp.holds >= th.holds) reasons.push(`通算${cp.holds}ホールド`);
    if (cp.so >= th.so) reasons.push(`通算${cp.so}奪三振`);
    if (awardsCount >= th.awards) reasons.push(`タイトル${awardsCount}回`);
    if (reasons.length === 0) return null;

    return {
      playerId: player.id,
      playerName: player.name,
      primaryPosition: player.primaryPosition,
      lastTeamId: player.teamId,
      inductedYear: year,
      retiredAge: player.age,
      careerSummary: `${cp.games}登板 ${cp.wins}勝${cp.losses}敗 ${cp.saves}S ${cp.holds}H ${cp.so}K 防${formatEra(cp.earnedRuns, cp.outsPitched)}`,
      reason: reasons.join('・'),
      awardCount: awardsCount,
    };
  }

  const cb = player.careerStats.batting;
  if (cb.hits >= th.hits) reasons.push(`通算${cb.hits}安打`);
  if (cb.hr >= th.hr) reasons.push(`通算${cb.hr}本塁打`);
  if (cb.rbi >= th.rbi) reasons.push(`通算${cb.rbi}打点`);
  if (awardsCount >= th.awards) reasons.push(`タイトル${awardsCount}回`);
  if (reasons.length === 0) return null;

  return {
    playerId: player.id,
    playerName: player.name,
    primaryPosition: player.primaryPosition,
    lastTeamId: player.teamId,
    inductedYear: year,
    retiredAge: player.age,
    careerSummary: `${cb.games}試合 ${cb.hits}安打 ${cb.hr}本 ${cb.rbi}打点 ${cb.sb}盗 打率${formatAvg(cb.hits, cb.ab)}`,
    reason: reasons.join('・'),
    awardCount: awardsCount,
  };
}

/** 現役選手の殿堂入りまでの進捗度（0〜100%＋目標ラベル）を計算 */
export function getHallOfFameProgress(
  player: Player,
  gamesPerSeason: 60 | 143,
): { pct: number; label: string } {
  const th = getHallOfFameThresholds(gamesPerSeason);
  const awards = player.awardsHistory?.length ?? 0;
  const awardPct = Math.min(100, Math.round((awards / th.awards) * 100));

  if (player.primaryPosition === 'P') {
    const cp = player.careerStats.pitching;
    const candidates = [
      { pct: Math.round((cp.wins / th.wins) * 100), label: `通算${cp.wins}/${th.wins}勝` },
      { pct: Math.round((cp.saves / th.saves) * 100), label: `通算${cp.saves}/${th.saves}S` },
      { pct: Math.round((cp.holds / th.holds) * 100), label: `通算${cp.holds}/${th.holds}H` },
      { pct: Math.round((cp.so / th.so) * 100), label: `通算${cp.so}/${th.so}K` },
      { pct: awardPct, label: `タイトル${awards}/${th.awards}回` },
    ].sort((a, b) => b.pct - a.pct);
    return { pct: Math.min(100, candidates[0].pct), label: candidates[0].label };
  }

  const cb = player.careerStats.batting;
  const candidates = [
    { pct: Math.round((cb.hits / th.hits) * 100), label: `通算${cb.hits}/${th.hits}安打` },
    { pct: Math.round((cb.hr / th.hr) * 100), label: `通算${cb.hr}/${th.hr}本` },
    { pct: Math.round((cb.rbi / th.rbi) * 100), label: `通算${cb.rbi}/${th.rbi}打点` },
    { pct: awardPct, label: `タイトル${awards}/${th.awards}回` },
  ].sort((a, b) => b.pct - a.pct);
  return { pct: Math.min(100, candidates[0].pct), label: candidates[0].label };
}

/**
 * 選手を引退させ、殿堂入り審査＋希望があれば「コーチ転身」を実行する（パワプロ名物機能）
 * 現役時代の実績・特殊能力に応じてS/Aランクの強力な自前コーチへ転身できる！
 */
export function retirePlayerAndOptionalCoach(
  state: GameState,
  playerId: string,
  convertToCoachRole?: CoachRole,
): { ok: boolean; inducted?: boolean; coachCreated?: Coach; message: string } {
  const player = state.players[playerId];
  if (!player || player.isRetired || player.teamId !== state.userTeamId) {
    return { ok: false, message: '自球団の現役選手ではありません' };
  }
  if (player.age < 30) {
    return { ok: false, message: '引退・監督/コーチ転身は30歳以上の選手から選択できます' };
  }

  const team = state.teams[state.userTeamId];
  // 殿堂入り審査
  const hofEntry = evaluateHallOfFame(player, state.year, state.config.gamesPerSeason);
  if (!state.hallOfFame) state.hallOfFame = [];
  if (hofEntry && !state.hallOfFame.some((h) => h.playerId === player.id)) {
    state.hallOfFame.unshift(hofEntry);
  }

  // 現役引退処理
  player.isRetired = true;
  player.rosterStatus = 'NI_GUN';
  team.rotation = team.rotation.filter((id) => id !== player.id);
  if (team.relieverRoles.closerId === player.id) team.relieverRoles.closerId = null;
  team.relieverRoles.setupIds = team.relieverRoles.setupIds.filter((id) => id !== player.id);
  team.relieverRoles.middleIds = team.relieverRoles.middleIds.filter((id) => id !== player.id);

  let coachCreated: Coach | undefined;
  if (convertToCoachRole) {
    const prog = getHallOfFameProgress(player, state.config.gamesPerSeason).pct;
    const awardCount = player.awardsHistory?.length ?? 0;
    const score = prog + awardCount * 15 + Math.max(0, player.proYears - 8) * 3;
    const rank: CoachRank =
      score >= 115 ? 'S' : score >= 80 ? 'A' : score >= 50 ? 'B' : 'C';
    const analysisRank: CoachRank =
      score >= 100 ? 'S' : score >= 70 ? 'A' : score >= 45 ? 'B' : 'C';

    // 現役時代に持っていた青特を指導可能特能として継承！（最大3つ）
    const inheritedAbilities = player.specialAbilities
      .filter((id) => SPECIAL_ABILITY_MAP[id]?.tier === 'BLUE')
      .slice(0, 3);
    if (inheritedAbilities.length === 0) {
      inheritedAbilities.push(
        player.primaryPosition === 'P' ? 'PINCH_UP' : 'CLUTCH_UP',
      );
    }

    const coaches = ensureTeamCoaches(team, state.year);
    coachCreated = {
      id: `COACH_OB_${player.id}_${state.year}`,
      name: player.name,
      role: convertToCoachRole,
      age: player.age,
      yearsInTeam: 1,
      trainingRank: rank,
      analysisRank,
      teachAbilityIds: inheritedAbilities,
      salary: rank === 'S' ? 7000 : rank === 'A' ? 5500 : 3500,
      abroadTrained: false,
    };
    const idx = coaches.findIndex((c) => c.role === convertToCoachRole);
    if (idx >= 0) coaches[idx] = coachCreated;
    else coaches.push(coachCreated);
    team.coaches = coaches;
  }

  const hofText = hofEntry ? '【殿堂入り決定！】' : '';
  const roleLabel =
    convertToCoachRole === 'MANAGER' ? '監督' : 'コーチ';
  const coachText = coachCreated
    ? ` ${POSITION_LABELS[player.primaryPosition]}出身の名指導者（育${coachCreated.trainingRank}/分${coachCreated.analysisRank}）として${roleLabel}就任！`
    : '';
  const msg = `${hofText}${player.name}（${player.age}歳）が現役引退しました。${coachText}`;

  state.news.unshift({
    id: `retire_${state.year}_${player.id}`,
    year: state.year,
    dateLabel: `${state.year}年`,
    category: 'RECORD',
    title: msg,
    detail: hofEntry ? `殿堂入り理由：${hofEntry.reason}` : undefined,
  });
  if (state.news.length > 80) state.news.length = 80;

  return { ok: true, inducted: Boolean(hofEntry), coachCreated, message: msg };
}

/** オフシーズン年次更新時：高齢・限界を迎えた他球団／自由契約選手の自然引退＆殿堂入り審査 */
export function processOffseasonAutoRetirements(state: GameState): void {
  if (!state.hallOfFame) state.hallOfFame = [];
  for (const player of Object.values(state.players)) {
    if (player.isRetired) continue;
    const ovr = calcPlayerOverall(player);
    const shouldRetire =
      player.age >= 41 ||
      (player.teamId === null && player.age >= 35 && ovr <= 52) ||
      (player.teamId !== state.userTeamId && player.age >= 38 && ovr <= 48);
    if (!shouldRetire) continue;

    const hof = evaluateHallOfFame(player, state.year, state.config.gamesPerSeason);
    if (hof && !state.hallOfFame.some((h) => h.playerId === player.id)) {
      state.hallOfFame.unshift(hof);
      state.news.unshift({
        id: `hof_${state.year}_${player.id}`,
        year: state.year,
        dateLabel: '殿堂入り',
        category: 'RECORD',
        title: `【殿堂入り！】${player.name}（${player.age}歳）が現役引退・野球殿堂入り！`,
        detail: `${hof.reason}（${hof.careerSummary}）`,
      });
    }
    player.isRetired = true;
    player.rosterStatus = 'NI_GUN';
  }
  if (state.news.length > 80) state.news.length = 80;
}
