import type { Player, Position } from '../types/player';
import type { LineupSlot, Team } from '../types/team';
import { calcBatterOverall, calcPitcherOverall, getEffectivePositionFit } from './rank';

const FIELD_POSITIONS: Exclude<Position, 'P'>[] = [
  'C',
  '1B',
  '2B',
  '3B',
  'SS',
  'LF',
  'CF',
  'RF',
];

/** NPB現実ルール準拠：1軍外国人枠上限（合計4名・投手最大3名・野手最大3名） */
export const MAX_ICHI_GUN_FOREIGN_TOTAL = 4;
export const MAX_ICHI_GUN_FOREIGN_BY_ROLE = 3;

export interface IchiGunForeignStatus {
  pitchers: number;
  batters: number;
  total: number;
}

/** 球団の現在の1軍外国人登録人数（投手・野手・合計）を取得 */
export function getIchiGunForeignStatus(
  teamId: string,
  players: Record<string, Player>,
): IchiGunForeignStatus {
  let pitchers = 0;
  let batters = 0;
  for (const p of Object.values(players)) {
    if (p.teamId === teamId && !p.isRetired && p.rosterStatus === 'ICHI_GUN' && p.isForeign) {
      if (p.primaryPosition === 'P') pitchers += 1;
      else batters += 1;
    }
  }
  return { pitchers, batters, total: pitchers + batters };
}

/** 指定の1軍登録（または1・2軍入替）後に外国人枠ルールを満たすか検証する */
export function validateForeignLimitAfterMove(
  teamId: string,
  players: Record<string, Player>,
  incomingPlayer: Player,
  outgoingPlayer?: Player,
): { ok: boolean; reason?: string } {
  if (!incomingPlayer.isForeign) return { ok: true };
  const status = getIchiGunForeignStatus(teamId, players);
  let pitchers = status.pitchers;
  let batters = status.batters;

  if (outgoingPlayer?.isForeign && outgoingPlayer.rosterStatus === 'ICHI_GUN') {
    if (outgoingPlayer.primaryPosition === 'P') pitchers -= 1;
    else batters -= 1;
  }

  if (incomingPlayer.primaryPosition === 'P') pitchers += 1;
  else batters += 1;

  const total = pitchers + batters;
  if (total > MAX_ICHI_GUN_FOREIGN_TOTAL) {
    return {
      ok: false,
      reason: `1軍外国人枠の上限（最大${MAX_ICHI_GUN_FOREIGN_TOTAL}名）に達しています（現在 投${status.pitchers}/野${status.batters}）。1軍の外国人選手を降格または入替してください。`,
    };
  }
  if (pitchers > MAX_ICHI_GUN_FOREIGN_BY_ROLE) {
    return {
      ok: false,
      reason: `1軍の外国人投手は最大${MAX_ICHI_GUN_FOREIGN_BY_ROLE}名までです（投手のみ4名不可・現在 投${status.pitchers}/野${status.batters}）。`,
    };
  }
  if (batters > MAX_ICHI_GUN_FOREIGN_BY_ROLE) {
    return {
      ok: false,
      reason: `1軍の外国人野手は最大${MAX_ICHI_GUN_FOREIGN_BY_ROLE}名までです（野手のみ4名不可・現在 投${status.pitchers}/野${status.batters}）。`,
    };
  }
  return { ok: true };
}

/** 球団に所属する全選手を取得 */
export function getTeamPlayers(teamId: string, players: Record<string, Player>): Player[] {
  return Object.values(players).filter((p) => p.teamId === teamId && !p.isRetired);
}

/**
 * 選手の特定ポジションでの起用スコア（能力×ポジション適性×コンディション）
 */
function positionScore(player: Player, pos: Exclude<Position, 'P'>): number {
  const fit = getEffectivePositionFit(player, pos);
  if (fit <= 0) return -1;
  const ovr = calcBatterOverall(player);
  const condBonus = player.condition * 2.5;
  const fatiguePenalty = Math.max(0, (player.fatigue - 65) * 0.4);
  return ovr * (0.65 + (fit / 100) * 0.35) + condBonus - fatiguePenalty;
}

/**
 * 1軍野手から最適なスタメン（DHなし／DHあり）を自動編成する
 */
export function buildOptimalLineup(
  batters: Player[],
  useDH: boolean,
  startingPitcherId: string | null,
): LineupSlot[] {
  const available = batters.filter((p) => p.injuryDays === 0);
  const chosen = new Map<Exclude<Position, 'P'>, Player>();
  const usedIds = new Set<string>();

  // 希少ポジション（捕・遊・二・中）から順に最適選手を割り当てる
  const assignOrder: Exclude<Position, 'P'>[] = ['C', 'SS', '2B', 'CF', '3B', 'RF', 'LF', '1B'];

  for (const pos of assignOrder) {
    let best: Player | null = null;
    let bestScore = -Infinity;
    for (const p of available) {
      if (usedIds.has(p.id)) continue;
      const sc = positionScore(p, pos);
      if (sc > bestScore) {
        bestScore = sc;
        best = p;
      }
    }
    // 適性持ちがいない場合は残りで総合力最高の選手を充当
    if (!best) {
      const remaining = available
        .filter((p) => !usedIds.has(p.id))
        .sort((a, b) => calcBatterOverall(b) - calcBatterOverall(a));
      best = remaining[0] ?? null;
    }
    if (best) {
      chosen.set(pos, best);
      usedIds.add(best.id);
    }
  }

  const starters: Array<{ player: Player; pos: Exclude<Position, 'P'> | 'DH' }> = [];
  for (const pos of FIELD_POSITIONS) {
    const p = chosen.get(pos);
    if (p) starters.push({ player: p, pos });
  }

  // DH枠は残りの野手の中で打撃能力（ミート＋パワー）が最も高い選手を選出
  if (useDH) {
    const dhCandidate = available
      .filter((p) => !usedIds.has(p.id))
      .sort(
        (a, b) =>
          b.batter.contact + b.batter.power * 1.2 - (a.batter.contact + a.batter.power * 1.2),
      )[0];
    if (dhCandidate) {
      starters.push({ player: dhCandidate, pos: 'DH' });
      usedIds.add(dhCandidate.id);
    }
  }

  // 打順の最適化（1番:走力+ミート、3〜5番:パワー+ミート重視、2番:バランス）
  const ordered = orderBattingLineup(starters);

  const slots: LineupSlot[] = ordered.map((item, idx) => ({
    order: idx + 1,
    playerId: item.player.id,
    position: item.pos,
  }));

  // DHなしの場合は9番に先発投手を入れる
  if (!useDH && startingPitcherId) {
    slots.push({
      order: 9,
      playerId: startingPitcherId,
      position: 'P',
    });
  }

  return slots;
}

/** 選ばれた8〜9人の野手を野球のセオリーに沿って打順並び替え */
function orderBattingLineup(
  starters: Array<{ player: Player; pos: Exclude<Position, 'P'> | 'DH' }>,
): Array<{ player: Player; pos: Exclude<Position, 'P'> | 'DH' }> {
  const pool = [...starters];
  const takeBest = (scoreFn: (p: Player) => number) => {
    if (pool.length === 0) return null;
    let bestIdx = 0;
    let bestVal = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const v = scoreFn(pool[i].player);
      if (v > bestVal) {
        bestVal = v;
        bestIdx = i;
      }
    }
    return pool.splice(bestIdx, 1)[0];
  };

  // 4番: 最高の長打力＋ミート
  const clean4 = takeBest((p) => p.batter.power * 1.4 + p.batter.contact * 0.9);
  // 3番: 最高の総合打撃力
  const clean3 = takeBest((p) => p.batter.contact * 1.2 + p.batter.power * 1.1);
  // 1番: 走力＋ミート
  const lead1 = takeBest((p) => p.batter.contact * 1.1 + p.batter.speed * 1.15);
  // 5番: パワー重視
  const clean5 = takeBest((p) => p.batter.power * 1.25 + p.batter.contact * 0.8);
  // 2番: ミート＋走力
  const second2 = takeBest((p) => p.batter.contact * 1.1 + p.batter.speed * 0.7 + p.batter.power * 0.4);

  // 残りは総合打撃力順に 6, 7, 8, (9)番
  pool.sort(
    (a, b) =>
      b.player.batter.contact + b.player.batter.power - (a.player.batter.contact + a.player.batter.power),
  );

  const result = [lead1, second2, clean3, clean4, clean5, ...pool].filter(
    (x): x is { player: Player; pos: Exclude<Position, 'P'> | 'DH' } => x !== null,
  );
  return result;
}

/**
 * 球団の1軍(31名)/2軍、先発ローテ(6名)、リリーフ役割、スタメン(DH有/無)を一括自動編成する
 * ※NPB準拠の1軍外国人枠（計4名・投手最大3名・野手最大3名）を厳守する
 */
export function autoManageTeamRoster(team: Team, players: Record<string, Player>): void {
  const roster = getTeamPlayers(team.id, players);
  const pitchers = roster.filter((p) => p.primaryPosition === 'P' && p.pitcher);
  const batters = roster.filter((p) => p.primaryPosition !== 'P');

  // 外国人枠の事前配分：健康な外国人選手から総合力上位4名（投最大3・野最大3）だけ1軍候補として許可
  const healthyForeigns = roster
    .filter((p) => p.isForeign && p.injuryDays === 0)
    .sort((a, b) => {
      const ovrA = a.primaryPosition === 'P' ? calcPitcherOverall(a) : calcBatterOverall(a);
      const ovrB = b.primaryPosition === 'P' ? calcPitcherOverall(b) : calcBatterOverall(b);
      return ovrB - ovrA;
    });
  const allowedForeignIds = new Set<string>();
  let fP = 0;
  let fB = 0;
  for (const fp of healthyForeigns) {
    if (fP + fB >= MAX_ICHI_GUN_FOREIGN_TOTAL) break;
    if (fp.primaryPosition === 'P') {
      if (fP >= MAX_ICHI_GUN_FOREIGN_BY_ROLE) continue;
      fP += 1;
      allowedForeignIds.add(fp.id);
    } else {
      if (fB >= MAX_ICHI_GUN_FOREIGN_BY_ROLE) continue;
      fB += 1;
      allowedForeignIds.add(fp.id);
    }
  }
  const canJoinIchiGun = (p: Player) => !p.isForeign || allowedForeignIds.has(p.id);

  // 投手を選出（健康優先・外国人枠準拠・先発適性6名＋抑え1名＋リリーフ7名＝計14名を1軍へ）
  const healthyPitchers = pitchers.filter((p) => p.injuryDays === 0 && canJoinIchiGun(p));
  const excludedPitchers = pitchers.filter((p) => p.injuryDays > 0 || !canJoinIchiGun(p));

  const starterCandidates = [...healthyPitchers].sort((a, b) => {
    const scoreA = calcPitcherOverall(a) * 0.65 + (a.pitcher!.starterFit * 0.2 + a.pitcher!.stamina * 0.15);
    const scoreB = calcPitcherOverall(b) * 0.65 + (b.pitcher!.starterFit * 0.2 + b.pitcher!.stamina * 0.15);
    return scoreB - scoreA;
  });

  const rotationPlayers = starterCandidates.slice(0, 6);
  const rotationIds = new Set(rotationPlayers.map((p) => p.id));

  const bullpenCandidates = healthyPitchers
    .filter((p) => !rotationIds.has(p.id))
    .sort((a, b) => calcPitcherOverall(b) - calcPitcherOverall(a));

  // 抑え投手選出（closerFit と総合力）
  const closerSorted = [...bullpenCandidates].sort((a, b) => {
    const scoreA = calcPitcherOverall(a) * 0.65 + a.pitcher!.closerFit * 0.35;
    const scoreB = calcPitcherOverall(b) * 0.65 + b.pitcher!.closerFit * 0.35;
    return scoreB - scoreA;
  });
  const closer = closerSorted[0] ?? null;

  const remainingBullpen = bullpenCandidates
    .filter((p) => p.id !== closer?.id)
    .slice(0, 7);

  const ichiGunPitcherIds = new Set<string>([
    ...rotationPlayers.map((p) => p.id),
    ...(closer ? [closer.id] : []),
    ...remainingBullpen.map((p) => p.id),
  ]);

  for (const p of [...healthyPitchers, ...excludedPitchers]) {
    p.rosterStatus = ichiGunPitcherIds.has(p.id) ? 'ICHI_GUN' : 'NI_GUN';
  }

  team.rotation = rotationPlayers.map((p) => p.id);
  team.rotationIndex = team.rotationIndex % Math.max(1, team.rotation.length);
  team.relieverRoles = {
    closerId: closer?.id ?? null,
    setupIds: remainingBullpen.slice(0, 3).map((p) => p.id),
    middleIds: remainingBullpen.slice(3).map((p) => p.id),
  };

  // 野手17名を1軍へ（捕手は最低2名確保・外国人枠準拠）
  const healthyBatters = batters.filter((p) => p.injuryDays === 0 && canJoinIchiGun(p));
  const catchers = healthyBatters
    .filter((p) => (p.positionFit.C ?? 0) >= 60)
    .sort((a, b) => calcBatterOverall(b) - calcBatterOverall(a));
  const guaranteedCatchers = catchers.slice(0, 2);
  const selectedBatterIds = new Set<string>(guaranteedCatchers.map((p) => p.id));

  const otherBatters = healthyBatters
    .filter((p) => !selectedBatterIds.has(p.id))
    .sort((a, b) => calcBatterOverall(b) - calcBatterOverall(a));
  for (const b of otherBatters.slice(0, 17 - selectedBatterIds.size)) {
    selectedBatterIds.add(b.id);
  }

  for (const b of batters) {
    b.rosterStatus = selectedBatterIds.has(b.id) ? 'ICHI_GUN' : 'NI_GUN';
  }

  const ichiGunBatters = batters.filter((b) => b.rosterStatus === 'ICHI_GUN');
  const defaultStarterId = team.rotation[0] ?? null;
  team.lineupNoDH = buildOptimalLineup(ichiGunBatters, false, defaultStarterId);
  team.lineupDH = buildOptimalLineup(ichiGunBatters, true, defaultStarterId);
}

/**
 * 試合開始時に有効なオーダーを取得する（欠員・2軍降格時のフォールバック込み）
 */
export function resolveGameLineup(
  team: Team,
  players: Record<string, Player>,
  useDH: boolean,
  startingPitcherId: string,
): LineupSlot[] {
  const baseLineup = useDH ? team.lineupDH : team.lineupNoDH;
  const ichiGunBatters = getTeamPlayers(team.id, players).filter(
    (p) => p.primaryPosition !== 'P' && p.rosterStatus === 'ICHI_GUN' && p.injuryDays === 0,
  );

  // 既存オーダーが有効（9人揃っていて全員1軍かつ健康）なら採用（DHなし時は9番を当日先発投手へ差し替え）
  const validCount = baseLineup.filter((slot) => {
    if (slot.position === 'P') return true;
    const p = players[slot.playerId];
    return p && p.teamId === team.id && p.rosterStatus === 'ICHI_GUN' && p.injuryDays === 0;
  }).length;

  if (baseLineup.length === 9 && validCount === 9) {
    return baseLineup.map((slot) =>
      slot.position === 'P' ? { ...slot, playerId: startingPitcherId } : { ...slot },
    );
  }

  // 欠員がある場合は自動再編成
  return buildOptimalLineup(ichiGunBatters, useDH, startingPitcherId);
}

/** 1軍から降格した野手がスタメンに含まれていれば1軍控え野手と差し替える */
function replaceDemotedBatterInLineups(
  team: Team,
  players: Record<string, Player>,
  demotedId: string,
  preferredReplacementId?: string,
): void {
  const getBestBench = (lineup: LineupSlot[]): string | null => {
    const usedIds = new Set(lineup.map((s) => s.playerId));
    if (
      preferredReplacementId &&
      players[preferredReplacementId]?.rosterStatus === 'ICHI_GUN' &&
      players[preferredReplacementId]?.primaryPosition !== 'P' &&
      !usedIds.has(preferredReplacementId)
    ) {
      return preferredReplacementId;
    }
    const candidates = getTeamPlayers(team.id, players)
      .filter(
        (p) =>
          p.primaryPosition !== 'P' &&
          p.rosterStatus === 'ICHI_GUN' &&
          p.injuryDays === 0 &&
          !usedIds.has(p.id),
      )
      .sort((a, b) => calcBatterOverall(b) - calcBatterOverall(a));
    return candidates[0]?.id ?? null;
  };

  for (const lineup of [team.lineupNoDH, team.lineupDH]) {
    for (const slot of lineup) {
      if (slot.playerId === demotedId) {
        const replacement = getBestBench(lineup);
        if (replacement) {
          slot.playerId = replacement;
        }
      }
    }
  }
}

/** 1軍昇格・2軍降格を安全に実行する（最大31名・ケガ制限・役割整理込み） */
export function toggleRosterStatusInTeam(
  team: Team,
  players: Record<string, Player>,
  playerId: string,
): { ok: boolean; newStatus?: 'ICHI_GUN' | 'NI_GUN'; reason?: string } {
  const player = players[playerId];
  if (!player || player.teamId !== team.id || player.isRetired) {
    return { ok: false, reason: '自球団の選手ではありません' };
  }

  if (player.rosterStatus === 'NI_GUN') {
    if (player.injuryDays > 0) {
      return {
        ok: false,
        reason: `${player.name}は現在ケガ療養中（復帰まであと${player.injuryDays}日）のため1軍登録できません。`,
      };
    }
    const ichiCount = Object.values(players).filter(
      (p) => p.teamId === team.id && p.rosterStatus === 'ICHI_GUN' && !p.isRetired,
    ).length;
    if (ichiCount >= 31) {
      return {
        ok: false,
        reason: '1軍登録枠（最大31名）がいっぱいです。1軍選手も選択して「1・2軍入替」してください。',
      };
    }
    const foreignCheck = validateForeignLimitAfterMove(team.id, players, player);
    if (!foreignCheck.ok) {
      return { ok: false, reason: foreignCheck.reason };
    }
    player.rosterStatus = 'ICHI_GUN';

    // 投手を昇格させた場合、どの役割にも入っていなければ中継ぎへ編入
    if (
      player.primaryPosition === 'P' &&
      !team.rotation.includes(player.id) &&
      team.relieverRoles.closerId !== player.id &&
      !team.relieverRoles.setupIds.includes(player.id) &&
      !team.relieverRoles.middleIds.includes(player.id)
    ) {
      team.relieverRoles.middleIds.push(player.id);
    }

    return { ok: true, newStatus: 'ICHI_GUN' };
  }

  // 1軍 → 2軍へ降格
  player.rosterStatus = 'NI_GUN';
  if (player.primaryPosition === 'P') {
    team.rotation = team.rotation.filter((id) => id !== player.id);
    if (team.relieverRoles.closerId === player.id) {
      team.relieverRoles.closerId = null;
    }
    team.relieverRoles.setupIds = team.relieverRoles.setupIds.filter((id) => id !== player.id);
    team.relieverRoles.middleIds = team.relieverRoles.middleIds.filter((id) => id !== player.id);
  } else {
    replaceDemotedBatterInLineups(team, players, player.id);
  }

  return { ok: true, newStatus: 'NI_GUN' };
}

/** 1軍選手と2軍選手を直接入れ替える（31名満員時でも一発入替可能） */
export function swapIchiNiGunInTeam(
  team: Team,
  players: Record<string, Player>,
  ichiGunPlayerId: string,
  niGunPlayerId: string,
): { ok: boolean; reason?: string } {
  const p1 = players[ichiGunPlayerId];
  const p2 = players[niGunPlayerId];
  if (!p1 || !p2 || p1.teamId !== team.id || p2.teamId !== team.id || p1.isRetired || p2.isRetired) {
    return { ok: false, reason: '自球団の選手ではありません' };
  }
  if (p1.rosterStatus !== 'ICHI_GUN' || p2.rosterStatus !== 'NI_GUN') {
    return { ok: false, reason: '1軍選手と2軍選手を1名ずつ選択してください' };
  }
  if (p2.injuryDays > 0) {
    return {
      ok: false,
      reason: `${p2.name}は現在ケガ療養中（残${p2.injuryDays}日）のため1軍登録できません`,
    };
  }
  const foreignCheck = validateForeignLimitAfterMove(team.id, players, p2, p1);
  if (!foreignCheck.ok) {
    return { ok: false, reason: foreignCheck.reason };
  }

  p1.rosterStatus = 'NI_GUN';
  p2.rosterStatus = 'ICHI_GUN';

  // 投手枠の引き継ぎ／クリーンアップ
  const rotIdx = team.rotation.indexOf(p1.id);
  if (rotIdx >= 0) {
    if (p2.primaryPosition === 'P') {
      team.rotation[rotIdx] = p2.id;
    } else {
      team.rotation.splice(rotIdx, 1);
    }
  }
  if (team.relieverRoles.closerId === p1.id) {
    team.relieverRoles.closerId = p2.primaryPosition === 'P' ? p2.id : null;
  }
  team.relieverRoles.setupIds = team.relieverRoles.setupIds
    .map((id) => (id === p1.id ? (p2.primaryPosition === 'P' ? p2.id : '') : id))
    .filter(Boolean);
  team.relieverRoles.middleIds = team.relieverRoles.middleIds
    .map((id) => (id === p1.id ? (p2.primaryPosition === 'P' ? p2.id : '') : id))
    .filter(Boolean);

  if (
    p2.primaryPosition === 'P' &&
    !team.rotation.includes(p2.id) &&
    team.relieverRoles.closerId !== p2.id &&
    !team.relieverRoles.setupIds.includes(p2.id) &&
    !team.relieverRoles.middleIds.includes(p2.id)
  ) {
    team.relieverRoles.middleIds.push(p2.id);
  }

  // 野手降格時のスタメン差し替え
  if (p1.primaryPosition !== 'P') {
    replaceDemotedBatterInLineups(
      team,
      players,
      p1.id,
      p2.primaryPosition !== 'P' ? p2.id : undefined,
    );
  }

  return { ok: true };
}

/** 1軍投手の起用区分 */
export type PitcherUsageRole = 'ROTATION' | 'SETUP' | 'MIDDLE' | 'CLOSER';

/** チーム内の1軍投手役割リストから重複や2軍・他球団IDを除去して正規化する */
function normalizePitcherRoles(team: Team, players: Record<string, Player>): void {
  const isValidIchiPitcher = (id: string | null | undefined): id is string => {
    if (!id) return false;
    const p = players[id];
    return Boolean(p && p.teamId === team.id && p.primaryPosition === 'P' && p.rosterStatus === 'ICHI_GUN' && !p.isRetired);
  };

  const seen = new Set<string>();
  const takeUnique = (ids: string[]) => {
    const out: string[] = [];
    for (const id of ids) {
      if (isValidIchiPitcher(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  };

  team.rotation = takeUnique(team.rotation);
  const closer =
    isValidIchiPitcher(team.relieverRoles.closerId) && !seen.has(team.relieverRoles.closerId)
      ? team.relieverRoles.closerId
      : null;
  if (closer) seen.add(closer);
  team.relieverRoles.closerId = closer;
  team.relieverRoles.setupIds = takeUnique(team.relieverRoles.setupIds);
  team.relieverRoles.middleIds = takeUnique(team.relieverRoles.middleIds);

  // 未割当の1軍投手がいれば中継ぎへ自動編入
  for (const p of getTeamPlayers(team.id, players)) {
    if (p.primaryPosition === 'P' && p.rosterStatus === 'ICHI_GUN' && !seen.has(p.id)) {
      seen.add(p.id);
      team.relieverRoles.middleIds.push(p.id);
    }
  }

  team.rotationIndex =
    team.rotation.length > 0 ? team.rotationIndex % team.rotation.length : 0;
}

/**
 * 1軍投手2名の起用（先発ローテ・勝ち継投・中継ぎ・抑え）を直接入れ替える。
 * 先発同士・リリーフ同士・先発↔リリーフのどの組み合わせにも対応。
 */
export function swapPitcherUsageInTeam(
  team: Team,
  players: Record<string, Player>,
  playerIdA: string,
  playerIdB: string,
): { ok: boolean; reason?: string } {
  if (playerIdA === playerIdB) {
    return { ok: false, reason: '同じ投手が選択されています' };
  }
  const pA = players[playerIdA];
  const pB = players[playerIdB];
  if (
    !pA ||
    !pB ||
    pA.teamId !== team.id ||
    pB.teamId !== team.id ||
    pA.primaryPosition !== 'P' ||
    pB.primaryPosition !== 'P' ||
    pA.rosterStatus !== 'ICHI_GUN' ||
    pB.rosterStatus !== 'ICHI_GUN'
  ) {
    return { ok: false, reason: '自球団の1軍投手を2名選択してください' };
  }

  normalizePitcherRoles(team, players);

  const swapId = (id: string) =>
    id === playerIdA ? playerIdB : id === playerIdB ? playerIdA : id;

  team.rotation = team.rotation.map(swapId);
  team.relieverRoles.setupIds = team.relieverRoles.setupIds.map(swapId);
  team.relieverRoles.middleIds = team.relieverRoles.middleIds.map(swapId);
  if (team.relieverRoles.closerId) {
    team.relieverRoles.closerId = swapId(team.relieverRoles.closerId);
  }

  return { ok: true };
}

/**
 * 1軍投手1名の起用役割（先発・勝ち継投・中継ぎ・抑え）を変更する。
 * 抑えへ移動した際、元の抑え投手は自動的に勝ち継投へ移される。
 */
export function assignPitcherRoleInTeam(
  team: Team,
  players: Record<string, Player>,
  playerId: string,
  targetRole: PitcherUsageRole,
): { ok: boolean; reason?: string } {
  const p = players[playerId];
  if (
    !p ||
    p.teamId !== team.id ||
    p.primaryPosition !== 'P' ||
    p.rosterStatus !== 'ICHI_GUN' ||
    p.isRetired
  ) {
    return { ok: false, reason: '自球団の1軍投手を選択してください' };
  }

  normalizePitcherRoles(team, players);

  const inRotation = team.rotation.includes(playerId);
  if (inRotation && targetRole !== 'ROTATION' && team.rotation.length <= 1) {
    return { ok: false, reason: '先発ローテーションは最低1名必要です' };
  }
  if (!inRotation && targetRole === 'ROTATION' && team.rotation.length >= 7) {
    return {
      ok: false,
      reason: '先発ローテーションは最大7名までです。先発投手と入れ替えてください',
    };
  }

  // 既に同じ役割なら何もしない
  if (
    (targetRole === 'ROTATION' && inRotation) ||
    (targetRole === 'CLOSER' && team.relieverRoles.closerId === playerId) ||
    (targetRole === 'SETUP' && team.relieverRoles.setupIds.includes(playerId)) ||
    (targetRole === 'MIDDLE' && team.relieverRoles.middleIds.includes(playerId))
  ) {
    return { ok: true };
  }

  // 元の役割から除外
  team.rotation = team.rotation.filter((id) => id !== playerId);
  if (team.relieverRoles.closerId === playerId) {
    team.relieverRoles.closerId = null;
  }
  team.relieverRoles.setupIds = team.relieverRoles.setupIds.filter((id) => id !== playerId);
  team.relieverRoles.middleIds = team.relieverRoles.middleIds.filter((id) => id !== playerId);

  // 新しい役割へ配置
  if (targetRole === 'ROTATION') {
    team.rotation.push(playerId);
  } else if (targetRole === 'SETUP') {
    team.relieverRoles.setupIds.push(playerId);
  } else if (targetRole === 'MIDDLE') {
    team.relieverRoles.middleIds.push(playerId);
  } else if (targetRole === 'CLOSER') {
    if (team.relieverRoles.closerId && team.relieverRoles.closerId !== playerId) {
      team.relieverRoles.setupIds.unshift(team.relieverRoles.closerId);
    }
    team.relieverRoles.closerId = playerId;
  }

  team.rotationIndex =
    team.rotation.length > 0 ? team.rotationIndex % team.rotation.length : 0;

  return { ok: true };
}
