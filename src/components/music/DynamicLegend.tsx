import { DYNAMICS } from "@/shared/dynamics";
import { Dyn } from "./Dyn";
import { cx } from "@/lib/utils/format";
import { LADDER_ALPHA } from "@/lib/visualizer";
import { Tooltip } from "@/components/ui/Tooltip";

/** What the ladder means, in full. Shown by the About dialog's legend in its own words; the inline legend keeps it one hover away. */
const LEGEND_DETAIL = "Color deepens with the written dynamic, from pp (a faint wash) to fff (the full color). It follows the score, not how loud the recording is.";

/** The stage's ink for step `i` of the ladder, a faint wash → full depth (LadderDots and the video's legend use the same two numbers). */
function ladderInk(i: number): string {
  const t = i / (DYNAMICS.length - 1);
  return `color-mix(in srgb, var(--stage-text) ${(LADDER_ALPHA.from + t * (LADDER_ALPHA.to - LADDER_ALPHA.from)) * 100}%, transparent)`;
}

/**
 * The pp → fff ladder with its caption: on the paper stage a louder part is a deeper color. Every encoding gets a legend.
 *
 * `inline` is the one-line form for the row under a stage (Preview): the seven
 * steps as dots of deepening ink, as on the stage and in the video, and the
 * video's short caption. The full sentence is its tooltip and its description
 * for assistive tech.
 */
export function DynamicLegend({ onStage, compact, inline, className }: { onStage?: boolean; compact?: boolean; inline?: boolean; className?: string }) {
  const text = onStage ? "text-stage-text-2" : "text-ink-3";
  if (inline) {
    return (
      <Tooltip label={LEGEND_DETAIL}>
        {/* focusable, so the keyboard reaches the tooltip too */}
        <div role="group" aria-label="Dynamics legend" tabIndex={0} className={cx("flex items-center gap-3", className)}>
          <div className={cx("flex items-end gap-2", onStage ? "text-stage-text" : "text-ink-2")}>
            {DYNAMICS.map((d, i) => (
              <span key={d} className="flex flex-col items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ background: ladderInk(i) }} aria-hidden />
                <Dyn value={d} size="sm" />
              </span>
            ))}
          </div>
          <p className={cx("text-[12px] whitespace-nowrap", text)}>Softest to loudest</p>
          <span className="sr-only">{LEGEND_DETAIL}</span>
        </div>
      </Tooltip>
    );
  }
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
        {DYNAMICS.map((d, i) => (
          <div key={d} className="flex flex-col items-center gap-1.5">
            <span className="h-3 w-3 rounded-full" style={{ background: ladderInk(i) }} />
            <Dyn value={d} size="sm" className="text-stage-text" />
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-[9.5px] font-semibold uppercase tracking-[0.18em] text-stage-text-3">Softest to loudest</p>
    </div>
  );
}
