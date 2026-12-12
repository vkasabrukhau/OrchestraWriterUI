import { DYNAMICS } from "@/shared/dynamics";
import { Dyn } from "./Dyn";
import { cx } from "@/lib/utils/format";

/** The pp → fff brightness ladder with its caption. Every color encoding gets a legend. */
export function DynamicLegend({ onStage, compact, className }: { onStage?: boolean; compact?: boolean; className?: string }) {
  const text = onStage ? "text-stage-text-2" : "text-ink-3";
  const marks = compact ? (["pp", "mf", "fff"] as const) : DYNAMICS;
  return (
    <div className={className}>
      {!compact && (
        <p className={cx("text-[12.5px] leading-relaxed mb-2.5", text)}>
          Brightness follows the written dynamic, from <Dyn value="pp" size="sm" className={onStage ? "text-stage-text" : "text-ink"} /> to{" "}
          <Dyn value="fff" size="sm" className={onStage ? "text-stage-text" : "text-ink"} />.
        </p>
      )}
      <div className="ladder-gradient h-[6px] rounded-full" />
      <div className={cx("mt-1.5 flex justify-between", onStage ? "text-stage-text" : "text-ink-2")}>
        {marks.map((d) => (
          <Dyn key={d} value={d} size="sm" />
        ))}
      </div>
    </div>
  );
}
