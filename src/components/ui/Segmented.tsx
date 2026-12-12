"use client";

import { useRef } from "react";
import { ToggleGroup } from "radix-ui";
import { cx } from "@/lib/utils/format";
import { useThumb } from "./useThumb";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

/**
 * Pick one of a few options (Radix ToggleGroup, single). Renders a radiogroup
 * of radios; arrow keys move between options, Space/Enter selects. One option
 * is always selected: clicking the active one does nothing.
 *
 * The selection is one raised thumb that slides to the chosen option, so the
 * control reads as a physical switch. Until the thumb has been measured (the
 * server render, the first paint) the selected option carries the same look.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  className,
  onStage,
  ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: SegmentedOption<T>[];
  size?: "sm" | "md";
  className?: string;
  onStage?: boolean;
  ariaLabel?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  // labels change the options' widths; the array itself is usually a new one each render
  const thumb = useThumb(rootRef, '[data-state="on"]', `${value}/${size}/${options.map((o) => `${o.value}:${o.label}`).join("|")}`);

  const raised = onStage ? "bg-white text-stage-text shadow-sm" : "bg-paper-2 text-ink shadow-sm";

  return (
    <ToggleGroup.Root
      ref={rootRef}
      type="single"
      orientation="horizontal"
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as T);
      }}
      aria-label={ariaLabel}
      className={cx("relative inline-flex items-center rounded-full p-0.5", onStage ? "bg-ink/[0.06]" : "bg-paper-3", className)}
    >
      {thumb && (
        <span
          aria-hidden
          className={cx("pointer-events-none absolute bottom-0.5 top-0.5 rounded-full transition-[left,width] duration-300 ease-spring", raised)}
          style={{ left: thumb.left, width: thumb.width }}
        />
      )}
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          className={cx(
            "press focus-round relative z-10 rounded-full font-medium disabled:cursor-not-allowed disabled:opacity-40",
            // sm keeps its 28 px look; ::before grows the hit area to 32 px
            size === "sm" ? "h-7 px-3 text-[12px] before:absolute before:inset-x-0 before:-inset-y-0.5" : "h-8 px-3.5 text-[13px]",
            o.value === value ? (thumb ? (onStage ? "text-stage-text" : "text-ink") : raised) : onStage ? "text-stage-text-2 hover:text-stage-text" : "text-ink-3 hover:text-ink",
          )}
        >
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
