"use client";

import { EFFECT_TYPES, type EffectType } from "@/shared/effect-clips";
import { useProject } from "@/lib/store/project";
import { effectDef } from "@/lib/effects/registry";
import { Toggle } from "@/components/ui/Toggle";
import { cx } from "@/lib/utils/format";
import { EffectIcon } from "./EffectIcon";

/**
 * One switch per effect type (ADR 0040): a hidden type keeps its clips but
 * isn't drawn on the stage, in Preview or in the MP4. Saved with the display
 * settings. With "Show motifs" off every type is off, so the switches dim.
 */
export function EffectVisibility({ types = EFFECT_TYPES, size, className }: { types?: readonly EffectType[]; size?: "sm"; className?: string }) {
  const hiddenEffects = useProject((s) => s.display?.hiddenEffects);
  const allOff = useProject((s) => s.display?.showMotifs === false);
  if (types.length === 0) return null;
  return (
    <div role="group" aria-label="Effects shown on the stage" className={cx("space-y-2", allOff && "opacity-50", className)}>
      {types.map((type) => {
        const def = effectDef(type);
        return (
          <div key={type} className="flex items-center gap-2">
            <span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] bg-stage" aria-hidden>
              <EffectIcon type={type} size={18} />
            </span>
            <Toggle
              size={size}
              label={`Show ${def.name.toLowerCase()}`}
              checked={!(hiddenEffects ?? []).includes(type)}
              disabled={allOff}
              onChange={(on) => useProject.getState().setEffectHidden(type, !on)}
              className="min-w-0 flex-1"
            />
          </div>
        );
      })}
    </div>
  );
}
