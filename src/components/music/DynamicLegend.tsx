import { DYNAMICS } from "@/shared/dynamics";
import { Dyn } from "./Dyn";
import { cx } from "@/lib/utils/format";
import { LADDER_ALPHA } from "@/lib/visualizer";

/** The pp → fff ladder with its caption: on the paper stage a louder part is a deeper color. Every encoding gets a legend. */
export function DynamicLegend({ onStage, compact, className }: { onStage?: boolean; compact?: boolean; className?: string }) {
  const text = onStage ? "text-stage-text-2" : "text-ink-3";
  const marks = compact ? (["pp", "mf", "fff"] as const) : DYNAMICS;
  return (
    <div className={className}>
      {!compact && (
        <p className={cx("text-[12.5px] leading-relaxed mb-2.5", text)}>
          Color deepens with the written dynamic, from <Dyn value="pp" size="sm" className={onStage ? "text-stage-text" : "text-ink"} /> to{" "}
          <Dyn value="fff" size="sm" className={onStage ? "text-stage-text" : "text-ink"} />.
        </p>
      )}
      <div className="ladder-gradient h-1 rounded-full" />
      <div className={cx("mt-1.5 flex justify-between", onStage ? "text-stage-text" : "text-ink-2")}>
        {marks.map((d) => (
          <Dyn key={d} value={d} size="sm" />
        ))}
      </div>
    </div>
  );
}

/** Seven dots, a faint wash → full depth: the stage's ink ladder (drawLegend draws the same in the video). */
export function LadderDots({ className }: { className?: string }) {
  return (
    <div className={cx("stage-glass inline-flex flex-col items-center rounded-2xl px-3.5 py-2", className)}>
      <div className="flex items-end gap-3">
        {DYNAMICS.map((d, i) => {
          const t = i / (DYNAMICS.length - 1);
          return (
            <div key={d} className="flex flex-col items-center gap-1.5">
              <span
                className="h-3 w-3 rounded-full"
                style={{ background: `color-mix(in srgb, var(--stage-text) ${(LADDER_ALPHA.from + t * (LADDER_ALPHA.to - LADDER_ALPHA.from)) * 100}%, transparent)` }}
              />
              <Dyn value={d} size="sm" className="text-stage-text" />
            </div>
          );
        })}
      </div>
      <p className="mt-1.5 text-[9.5px] font-semibold uppercase tracking-[0.18em] text-stage-text-3">Softest to loudest</p>
    </div>
  );
}
