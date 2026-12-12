"use client";

import { Slider as RadixSlider } from "radix-ui";
import { cx } from "@/lib/utils/format";

/**
 * Single-value slider (Radix). Arrow keys step, Page Up/Down step ×10,
 * Home/End jump. `formatValue` gives screen readers a readable value
 * ("110%") instead of the raw number.
 */
export function Slider({
  value,
  onChange,
  min,
  max,
  step,
  ariaLabel,
  onStage,
  disabled,
  className,
  formatValue,
  onCommit,
}: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step: number;
  ariaLabel: string;
  onStage?: boolean;
  disabled?: boolean;
  className?: string;
  formatValue?: (value: number) => string;
  /** fires once when the user releases the thumb or presses a key */
  onCommit?: (value: number) => void;
}) {
  return (
    <RadixSlider.Root
      value={[value]}
      onValueChange={(next) => onChange(next[0])}
      onValueCommit={onCommit ? (next) => onCommit(next[0]) : undefined}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      className={cx("relative flex h-8 w-full touch-none select-none items-center data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45", className)}
    >
      <RadixSlider.Track className={cx("relative h-1 grow overflow-hidden rounded-full", onStage ? "bg-ink/10" : "bg-paper-4")}>
        <RadixSlider.Range className="absolute h-full rounded-full bg-accent" />
      </RadixSlider.Track>
      <RadixSlider.Thumb
        aria-label={ariaLabel}
        aria-valuetext={formatValue?.(value)}
        // the thumb swells under the pointer and a little more while held
        className="focus-round block h-4 w-4 cursor-grab rounded-full bg-white shadow-[0_0_0_1px_var(--line-strong),0_2px_6px_-1px_rgba(22,23,26,0.25)] transition-transform duration-200 ease-spring hover:scale-125 active:scale-150 active:cursor-grabbing"
      />
    </RadixSlider.Root>
  );
}
