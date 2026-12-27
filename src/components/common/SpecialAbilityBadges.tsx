import { getSpecialAbilityClass, SPECIAL_ABILITY_MAP } from '../../data/abilities';

interface SpecialAbilityBadgesProps {
  ids: string[];
  compact?: boolean;
}

/** パワプロ風の金特・青特・赤特バッジ一覧 */
export function SpecialAbilityBadges({ ids, compact = false }: SpecialAbilityBadgesProps) {
  if (!ids || ids.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1">
      {ids.map((id) => {
        const def = SPECIAL_ABILITY_MAP[id];
        if (!def) return null;
        return (
          <span
            key={id}
            title={def.description}
            className={`inline-flex items-center rounded border font-bold ${getSpecialAbilityClass(
              def.tier,
            )} ${compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'}`}
          >
            {def.name}
          </span>
        );
      })}
    </div>
  );
}
