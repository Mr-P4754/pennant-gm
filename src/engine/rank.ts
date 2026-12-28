import type { Player, PitchCategory } from '../types/player';

export type AbilityRank = 'S' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

/** 0〜100 の能力値をパワプロ風 S〜G ランクへ変換 */
export function toRank(value: number): AbilityRank {
  if (value >= 90) return 'S';
  if (value >= 80) return 'A';
  if (value >= 70) return 'B';
  if (value >= 60) return 'C';
  if (value >= 50) return 'D';
  if (value >= 40) return 'E';
  if (value >= 30) return 'F';
  return 'G';
}

/** ランクに対応するバッジスタイルクラス */
export function getRankBadgeClass(rank: AbilityRank): string {
  switch (rank) {
    case 'S':
      return 'bg-pink-500/20 text-pink-300 border-pink-400/60';
    case 'A':
      return 'bg-red-500/20 text-red-300 border-red-400/60';
    case 'B':
      return 'bg-orange-500/20 text-orange-300 border-orange-400/60';
    case 'C':
      return 'bg-amber-400/20 text-amber-200 border-amber-400/60';
    case 'D':
      return 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60';
    case 'E':
      return 'bg-sky-500/20 text-sky-300 border-sky-400/60';
    case 'F':
      return 'bg-indigo-500/20 text-indigo-300 border-indigo-400/60';
    case 'G':
      return 'bg-slate-600/30 text-slate-300 border-slate-500/50';
  }
}

/** 野手の総合評価（0〜100 目安） */
export function calcBatterOverall(player: Player): number {
  const b = player.batter;
  const raw =
    b.contact * 0.30 +
    b.power * 0.28 +
    b.speed * 0.14 +
    b.fielding * 0.12 +
    b.arm * 0.08 +
    b.catching * 0.08 +
    (b.trajectory - 2) * 2.5;
  return Math.round(Math.max(15, Math.min(99, raw)));
}

/** 投手の総合評価（0〜100 目安） */
export function calcPitcherOverall(player: Player): number {
  const p = player.pitcher;
  if (!p) return 20;
  // 球速を 130->35, 160->95 程度へ正規化
  const velScore = Math.max(20, Math.min(100, (p.velocity - 125) * 2.4 + 20));
  const breakingTotal = p.pitches.reduce((sum, entry) => sum + entry.level, 0);
  const breakingScore = Math.min(100, breakingTotal * 6.5 + 20);
  const raw = velScore * 0.30 + p.control * 0.28 + breakingScore * 0.26 + p.stamina * 0.16;
  return Math.round(Math.max(15, Math.min(99, raw)));
}

/** ポジションに応じた選手の総合評価 */
export function calcPlayerOverall(player: Player): number {
  if (player.primaryPosition === 'P') {
    return calcPitcherOverall(player);
  }
  return calcBatterOverall(player);
}

/** 打率・出塁率などのフォーマット (.305 / .000 / ---) */
export function formatAvg(hits: number, ab: number): string {
  if (ab <= 0) return '---';
  const val = hits / ab;
  if (val >= 1) return val.toFixed(3);
  return val.toFixed(3).replace(/^0/, '');
}

/** 防御率フォーマット (2.45 / ---) */
export function formatEra(earnedRuns: number, outsPitched: number): string {
  if (outsPitched <= 0) return earnedRuns > 0 ? '99.99' : '---';
  const innings = outsPitched / 3;
  return ((earnedRuns * 9) / innings).toFixed(2);
}

/** 投球回フォーマット (123.1, 45.2, 60.0) */
export function formatInnings(outsPitched: number): string {
  const full = Math.floor(outsPitched / 3);
  const rem = outsPitched % 3;
  return `${full}.${rem}`;
}

/** 金額フォーマット（万円単位 -> "1億2,500万円" / "4,500万円"） */
export function formatMoney(manYen: number): string {
  const sign = manYen < 0 ? '-' : '';
  const abs = Math.round(Math.abs(manYen));
  const oku = Math.floor(abs / 10000);
  const man = abs % 10000;
  if (oku > 0) {
    return `${sign}${oku.toLocaleString()}億${man > 0 ? `${man.toLocaleString()}万` : ''}円`;
  }
  return `${sign}${man.toLocaleString()}万円`;
}

/** 変化球の日本語名 */
export const PITCH_LABELS: Record<PitchCategory, string> = {
  SLIDER: 'スライダー',
  CURVE: 'カーブ',
  FORK: 'フォーク',
  CHANGEUP: 'チェンジアップ',
  SINKER: 'シンカー',
  CUTTER: 'カットボール',
  SCHUT: 'シュート',
};

/** 一覧表示用に選手名を名字のみ（外国人はファミリーネームのみ）へ短縮 */
export function getShortPlayerName(name: string, isForeign = false): string {
  const trimmed = name.trim();
  if (isForeign || trimmed.includes('.')) {
    const dotIdx = trimmed.lastIndexOf('.');
    if (dotIdx >= 0 && dotIdx < trimmed.length - 1) {
      return trimmed.slice(dotIdx + 1).trim();
    }
  }
  const spaceIdx = trimmed.indexOf(' ');
  if (spaceIdx > 0) {
    return trimmed.slice(0, spaceIdx);
  }
  const fullSpaceIdx = trimmed.indexOf('　');
  if (fullSpaceIdx > 0) {
    return trimmed.slice(0, fullSpaceIdx);
  }
  return trimmed;
}

/** 外野ポジション判定 */
export function isOutfieldPosition(pos: string): boolean {
  return pos === 'LF' || pos === 'CF' || pos === 'RF';
}

/**
 * 選手の特定ポジションでの実効守備適性（0〜100）を返す。
 * 外野（LF/CF/RF）はパワプロ準拠で1つの「外」適性として統一評価する（既存セーブとも完全互換）。
 */
export function getEffectivePositionFit(player: Player, pos: string): number {
  if (pos === 'DH') return 100;
  if (isOutfieldPosition(pos)) {
    return Math.max(
      player.positionFit.LF ?? 0,
      player.positionFit.CF ?? 0,
      player.positionFit.RF ?? 0,
    );
  }
  return player.positionFit[pos as keyof typeof player.positionFit] ?? 0;
}

/** 守備位置区分（パワプロ4色グループ） */
export type PositionColorGroup = 'P' | 'C' | 'IF' | 'OF';

/** 投手の登板適性カラー区分（パワプロ準拠：先発=朱赤 / 中継ぎ=ピンク / 抑え=赤紫） */
export type PitcherRoleColorGroup = 'STARTER' | 'RELIEVER' | 'CLOSER';

/**
 * パワプロ風の投手登板適性ネームプレート用に、
 * 適性を持つ登板区分（先・中・抑）を「メイン適性を先頭にして最大3色」で返す。
 */
export function getPitcherRoleColorGroups(player: Player): PitcherRoleColorGroup[] {
  if (!player.pitcher) return ['STARTER'];
  const entries: Array<{ group: PitcherRoleColorGroup; fit: number }> = [
    { group: 'STARTER', fit: player.pitcher.starterFit },
    { group: 'RELIEVER', fit: player.pitcher.relieverFit },
    { group: 'CLOSER', fit: player.pitcher.closerFit },
  ];
  entries.sort((a, b) => b.fit - a.fit);

  // メイン適性（最大値）は必ず先頭に含め、残りは適性60以上ならサブ色として追加
  const groups: PitcherRoleColorGroup[] = [entries[0].group];
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].fit >= 60) {
      groups.push(entries[i].group);
    }
  }
  return groups;
}

export function toPositionColorGroup(pos: string): PositionColorGroup {
  if (pos === 'P') return 'P';
  if (pos === 'C') return 'C';
  if (isOutfieldPosition(pos)) return 'OF';
  return 'IF';
}

/**
 * パワプロ風マルチカラーネームプレート用に、選手が適性を持つポジション区分を
 * 「メイン区分を先頭にして最大3色」で返す。
 */
export function getPlayerColorGroups(player: Player): PositionColorGroup[] {
  const mainGroup = toPositionColorGroup(player.primaryPosition);
  const groups: PositionColorGroup[] = [mainGroup];

  // 適性値が高いサブポジション順に別区分を追加（最大3色）
  const entries = (Object.entries(player.positionFit) as Array<[string, number]>)
    .filter(([, fit]) => typeof fit === 'number' && fit > 0)
    .sort((a, b) => b[1] - a[1]);

  for (const [pos] of entries) {
    const g = toPositionColorGroup(pos);
    if (!groups.includes(g)) {
      groups.push(g);
      if (groups.length >= 3) break;
    }
  }
  return groups;
}

/**
 * 能力シート・一覧向けに統合した守備適性リスト（外野は「外」1つに統合）を返す。
 */
export function getConsolidatedPositionFits(
  player: Player,
): Array<{ key: string; label: string; group: PositionColorGroup; fit: number; isPrimary: boolean }> {
  const result: Array<{
    key: string;
    label: string;
    group: PositionColorGroup;
    fit: number;
    isPrimary: boolean;
  }> = [];

  const nonOfOrder = ['P', 'C', '1B', '2B', '3B', 'SS'] as const;
  for (const pos of nonOfOrder) {
    const fit = player.positionFit[pos] ?? 0;
    if (fit > 0) {
      result.push({
        key: pos,
        label: POSITION_LABELS[pos],
        group: toPositionColorGroup(pos),
        fit,
        isPrimary: player.primaryPosition === pos,
      });
    }
  }

  const ofFit = getEffectivePositionFit(player, 'CF');
  if (ofFit > 0) {
    result.push({
      key: 'OF',
      label: '外',
      group: 'OF',
      fit: ofFit,
      isPrimary: isOutfieldPosition(player.primaryPosition),
    });
  }

  // メインポジションを先頭、以降は適性値降順
  result.sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    return b.fit - a.fit;
  });

  return result;
}

/** ポジション日本語短縮表記 */
export const POSITION_LABELS: Record<string, string> = {
  P: '投',
  C: '捕',
  '1B': '一',
  '2B': '二',
  '3B': '三',
  SS: '遊',
  LF: '左',
  CF: '中',
  RF: '右',
  DH: '指',
};
