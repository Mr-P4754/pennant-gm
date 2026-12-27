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
