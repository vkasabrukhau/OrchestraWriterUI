"use client";

import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cx } from "@/lib/utils/format";
import { Tooltip, type TooltipSide } from "@/components/ui/Tooltip";

/** A one-line text field for the sidebar and the marker details: `Input` (ui/Field) at the workspace's density. */
export const compactField =
  "h-8 min-w-0 rounded-[var(--radius-sm)] border border-line bg-paper-2 px-2.5 text-[13px] text-ink placeholder:text-ink-4 transition-colors hover:border-line-strong focus:border-ink focus:outline-none disabled:opacity-50";

/** A text button inside a sentence or a row of fields: ink among the secondary text, underlined under the pointer. */
export const textButton = "press rounded-[var(--radius-xs)] text-ink underline-offset-2 hover:underline disabled:opacity-40";

/**
 * A small icon button for the workspace's tool rows (ADR 0048): the icon is
 * what shows, `label` is the accessible name, and the tooltip says the same,
 * or `tip` when there is more to say (a shortcut, what it is for). It forwards
 * its ref and props to the button, so it works as a Radix `asChild` trigger.
 */
export const ToolButton = forwardRef<
  HTMLButtonElement,
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "title"> & {
    label: string;
    tip?: string;
    side?: TooltipSide;
    /** 24 px in a tool row, 28 px where it stands alone */
    size?: "sm" | "md";
    /** `danger`: turns red under the pointer (delete) */
    tone?: "default" | "danger";
  }
>(function ToolButton({ label, tip, side, size = "sm", tone = "default", className, children, ...rest }, ref) {
  return (
    <Tooltip label={tip ?? label} side={side}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        className={cx(
          "press focus-round grid shrink-0 place-items-center rounded-full text-ink-3 hover:bg-paper-3 disabled:cursor-not-allowed disabled:opacity-40",
          size === "sm" ? "h-6 w-6" : "h-7 w-7",
          tone === "danger" ? "hover:text-danger" : "hover:text-ink",
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    </Tooltip>
  );
});
