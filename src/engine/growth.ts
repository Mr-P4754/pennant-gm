import type { GameState, NewsItem } from '../types/game';
import type {
  GrowthType,
  PitchCategory,
  Player,
  Position,
  TrainingFocus,
  TrainingTargetPosition,
} from '../types/player';
import { clamp, PRNG } from './prng';
import { getEffectivePositionFit, PITCH_LABELS, POSITION_LABELS } from './rank';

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

/** 成長タイプ別のピーク年齢と成長・衰えカーブ係数 */
function getAgeCurveDelta(age: number, growthType: GrowthType, rng: PRNG): number {
  const peakStart: Record<GrowthType, number> = {
    EARLY: 22,
    NORMAL: 25,
    LATE: 28,
    SUPER_LATE: 30,
  };
  const declineStart: Record<GrowthType, number> = {
    EARLY: 29,
    NORMAL: 32,
    LATE: 34,
    SUPER_LATE: 36,
  };

  if (age < peakStart[growthType]) {
    return rng.int(2, 5);
  }
  if (age < declineStart[growthType]) {
    return rng.int(0, 2);
  }
  const yearsPast = age - declineStart[growthType];
  return -rng.int(1 + Math.floor(yearsPast / 2), 3 + Math.floor(yearsPast / 2));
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
    const trainMult = 1 + (trainLv - 1) * 0.15;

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
    } else if (player.age <= 25) {
      // 通常の若手実戦育成（2軍の25歳以下は練習＋実戦でコツコツ成長）
      const baseGrowthChance = player.rosterStatus === 'NI_GUN' ? 0.024 : 0.015;
      if (rng.chance(baseGrowthChance * trainMult)) {
        applyFocusedGrowth(player, 1, rng);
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
 * オフシーズンの年次成長・加齢衰え処理（成長タイプ・練習方針・出場経験・練習施設Lv反映）
 */
export function applyOffseasonGrowthAndAging(
  player: Player,
  trainingFacilityLv: number,
  rng: PRNG,
): void {
  const curve = getAgeCurveDelta(player.age, player.growthType, rng);
  const trainMult = 1 + (trainingFacilityLv - 1) * 0.15;

  const expBonus =
    player.seasonStats.batting.games >= 50 || player.seasonStats.pitching.games >= 15 ? 1 : 0;

  // サブポジ・指定変化球練習はベテランでもオフに確実に1段階進む
  if (player.trainingFocus === 'SUB_POSITION' || player.trainingFocus === 'PITCH_LEARN') {
    applyFocusedGrowth(player, Math.max(2, Math.round(2 * trainMult)), rng);
  }

  if (curve >= 0) {
    const gain = Math.max(0, Math.round((curve + expBonus) * trainMult));
    applyFocusedGrowth(player, gain, rng);
  } else {
    const decline = curve;
    if (player.primaryPosition === 'P' && player.pitcher) {
      player.pitcher.velocity = clamp(player.pitcher.velocity + Math.ceil(decline / 2), 126, 165);
      player.pitcher.stamina = clamp(player.pitcher.stamina + decline, 15, 99);
      player.pitcher.control = clamp(player.pitcher.control + Math.ceil(decline / 2), 15, 99);
    } else {
      player.batter.contact = clamp(player.batter.contact + Math.ceil(decline * 0.7), 15, 99);
      player.batter.power = clamp(player.batter.power + decline, 15, 99);
      player.batter.speed = clamp(player.batter.speed + decline - 1, 15, 99);
      player.batter.fielding = clamp(player.batter.fielding + Math.ceil(decline * 0.7), 15, 99);
    }
  }
}
