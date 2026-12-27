import type { Player } from '../types/player';
import type { PRNG } from '../engine/prng';

export type AbilityTier = 'GOLD' | 'BLUE' | 'RED';
export type AbilityTarget = 'BATTER' | 'PITCHER';

export interface SpecialAbilityDef {
  id: string;
  name: string;
  tier: AbilityTier;
  target: AbilityTarget;
  description: string;
}

/** パワプロ風の特殊能力マスター定義（金特・青特・赤特） */
export const SPECIAL_ABILITIES: SpecialAbilityDef[] = [
  // 野手：金特
  {
    id: 'ARTIST',
    name: 'アーチスト',
    tier: 'GOLD',
    target: 'BATTER',
    description: '高弾道のアーチを描き、本塁打率が大きく上昇する',
  },
  {
    id: 'ANOTHER_DIM_CONTACT',
    name: '安打製造機',
    tier: 'GOLD',
    target: 'BATTER',
    description: '驚異的なバットコントロールで安打率・ミートが大きく上昇する',
  },
  {
    id: 'CLUTCH_GOD',
    name: '勝負師',
    tier: 'GOLD',
    target: 'BATTER',
    description: '得点圏での打撃能力が劇的に上昇する',
  },

  // 野手：青特
  {
    id: 'CLUTCH_UP',
    name: 'チャンス○',
    tier: 'BLUE',
    target: 'BATTER',
    description: '得点圏（2塁または3塁に走者あり）でミート・パワー上昇',
  },
  {
    id: 'VS_LEFT_UP',
    name: '対左投手○',
    tier: 'BLUE',
    target: 'BATTER',
    description: '左投手との対戦時に打撃能力が上昇する',
  },
  {
    id: 'POWER_HITTER',
    name: 'パワーヒッター',
    tier: 'BLUE',
    target: 'BATTER',
    description: '強振・通常打撃時に本塁打が出やすくなる',
  },
  {
    id: 'AVERAGE_HITTER',
    name: 'アベレージヒッター',
    tier: 'BLUE',
    target: 'BATTER',
    description: 'ヒット性の打球が増え、三振しにくくなる',
  },
  {
    id: 'STEAL_UP',
    name: '盗塁○',
    tier: 'BLUE',
    target: 'BATTER',
    description: '盗塁成功率が上昇する',
  },
  {
    id: 'STICKY_BAT',
    name: '粘り打ち',
    tier: 'BLUE',
    target: 'BATTER',
    description: '三振率が下がり四球を選びやすくなる',
  },
  {
    id: 'INTIMIDATION',
    name: '威圧感',
    tier: 'BLUE',
    target: 'BATTER',
    description: '相手投手の制球・球威をわずかに低下させる',
  },

  // 野手：赤特
  {
    id: 'CLUTCH_DOWN',
    name: 'チャンス×',
    tier: 'RED',
    target: 'BATTER',
    description: '得点圏で力みやすく打撃能力が低下する',
  },
  {
    id: 'VS_LEFT_DOWN',
    name: '対左投手×',
    tier: 'RED',
    target: 'BATTER',
    description: '左投手との対戦時に打撃能力が低下する',
  },
  {
    id: 'STRIKEOUT_PRONE',
    name: '三振',
    tier: 'RED',
    target: 'BATTER',
    description: '空振り三振が増えやすくなる',
  },

  // 投手：金特
  {
    id: 'DOCTOR_K',
    name: 'ドクターK',
    tier: 'GOLD',
    target: 'PITCHER',
    description: '圧倒的な奪三振能力を発揮する',
  },
  {
    id: 'IRON_HEART',
    name: '強心臓',
    tier: 'GOLD',
    target: 'PITCHER',
    description: '得点圏のピンチで球威・制球が大きく上昇する',
  },

  // 投手：青特
  {
    id: 'PINCH_UP',
    name: '対ピンチ○',
    tier: 'BLUE',
    target: 'PITCHER',
    description: '得点圏に走者を背負った場面で球威・制球が上昇',
  },
  {
    id: 'FASTBALL_LIFE',
    name: 'ノビ○',
    tier: 'BLUE',
    target: 'PITCHER',
    description: '直球の威力が増し、三振率アップ・被安打率ダウン',
  },
  {
    id: 'SHARP_BREAK',
    name: 'キレ○',
    tier: 'BLUE',
    target: 'PITCHER',
    description: '変化球のキレが増し空振りを奪いやすい',
  },
  {
    id: 'HEAVY_BALL',
    name: '重い球',
    tier: 'BLUE',
    target: 'PITCHER',
    description: '打球が飛びにくくなり被本塁打率が低下する',
  },
  {
    id: 'STRIKEOUT_PITCHER',
    name: '奪三振',
    tier: 'BLUE',
    target: 'PITCHER',
    description: '三振を奪う確率が上昇する',
  },
  {
    id: 'RESILIENT',
    name: '打たれ強さ○',
    tier: 'BLUE',
    target: 'PITCHER',
    description: '連打や疲労による能力低下を抑える',
  },

  // 投手：赤特
  {
    id: 'PINCH_DOWN',
    name: '対ピンチ×',
    tier: 'RED',
    target: 'PITCHER',
    description: '得点圏のピンチで制球・球威が低下しやすい',
  },
  {
    id: 'HOMER_PRONE',
    name: '一発',
    tier: 'RED',
    target: 'PITCHER',
    description: '甘い球を痛打され被本塁打率が上昇する',
  },
  {
    id: 'WALK_PRONE',
    name: '四球',
    tier: 'RED',
    target: 'PITCHER',
    description: '制球を乱しやすく四球が増える',
  },
];

export const SPECIAL_ABILITY_MAP: Record<string, SpecialAbilityDef> = Object.fromEntries(
  SPECIAL_ABILITIES.map((a) => [a.id, a]),
);

/** 特殊能力バッジのカラークラス */
export function getSpecialAbilityClass(tier: AbilityTier): string {
  switch (tier) {
    case 'GOLD':
      return 'border-amber-400/70 bg-gradient-to-r from-amber-500/25 to-yellow-500/20 text-amber-200';
    case 'BLUE':
      return 'border-sky-400/50 bg-sky-500/15 text-sky-200';
    case 'RED':
      return 'border-red-400/50 bg-red-500/15 text-red-300';
  }
}

/** 選手生成時に能力傾向に応じて自然な特殊能力を割り当てる */
export function assignInitialSpecialAbilities(
  rng: PRNG,
  player: Player,
  isStar: boolean,
): string[] {
  const result = new Set<string>();

  if (player.primaryPosition === 'P' && player.pitcher) {
    const p = player.pitcher;
    if (isStar && rng.chance(0.28)) {
      result.add(rng.chance(0.55) ? 'DOCTOR_K' : 'IRON_HEART');
    }
    if (p.velocity >= 150 && rng.chance(0.38)) result.add('FASTBALL_LIFE');
    if (p.pitches.some((pt) => pt.level >= 5) && rng.chance(0.35)) result.add('SHARP_BREAK');
    if (rng.chance(isStar ? 0.35 : 0.16)) result.add('PINCH_UP');
    if (rng.chance(isStar ? 0.30 : 0.14)) result.add('STRIKEOUT_PITCHER');
    if (rng.chance(0.18)) result.add('HEAVY_BALL');
    if (rng.chance(0.15)) result.add('RESILIENT');

    // 赤特（バランス用）
    if (p.control <= 52 && rng.chance(0.32)) result.add('WALK_PRONE');
    if (!result.has('HEAVY_BALL') && rng.chance(0.12)) result.add('HOMER_PRONE');
    if (!result.has('PINCH_UP') && !result.has('IRON_HEART') && rng.chance(0.1)) {
      result.add('PINCH_DOWN');
    }
  } else {
    const b = player.batter;
    if (isStar && rng.chance(0.28)) {
      if (b.power >= 78) result.add('ARTIST');
      else if (b.contact >= 78) result.add('ANOTHER_DIM_CONTACT');
      else result.add('CLUTCH_GOD');
    }
    if (b.power >= 72 && !result.has('ARTIST') && rng.chance(0.38)) result.add('POWER_HITTER');
    if (b.contact >= 72 && !result.has('ANOTHER_DIM_CONTACT') && rng.chance(0.38)) {
      result.add('AVERAGE_HITTER');
    }
    if (b.speed >= 74 && rng.chance(0.35)) result.add('STEAL_UP');
    if (!result.has('CLUTCH_GOD') && rng.chance(isStar ? 0.32 : 0.16)) result.add('CLUTCH_UP');
    if (rng.chance(0.18)) result.add('VS_LEFT_UP');
    if (rng.chance(0.16)) result.add('STICKY_BAT');
    if (isStar && b.power >= 80 && rng.chance(0.22)) result.add('INTIMIDATION');

    // 赤特
    if (b.contact <= 54 && b.power >= 65 && rng.chance(0.28)) result.add('STRIKEOUT_PRONE');
    if (!result.has('CLUTCH_UP') && !result.has('CLUTCH_GOD') && rng.chance(0.11)) {
      result.add('CLUTCH_DOWN');
    }
    if (!result.has('VS_LEFT_UP') && rng.chance(0.1)) result.add('VS_LEFT_DOWN');
  }

  return Array.from(result);
}
