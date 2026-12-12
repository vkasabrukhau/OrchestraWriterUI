"use client";

import { cx } from "@/lib/utils/format";

/** Native color input dressed as a swatch (round by default, square inside editor fields). */
export function ColorSwatch({
  value,
  onChange,
  size = "md",
  label,
  className,
  shape = "round",
  disabled,
}: {
  value: string;
  onChange: (hex: string) => void;
  size?: "sm" | "md" | "lg";
  label: string;
  className?: string;
  shape?: "round" | "square";
  disabled?: boolean;
}) {
  const s = size === "sm" ? "h-4 w-4" : size === "lg" ? "h-9 w-9" : "h-6 w-6";
  return (
    <span
      // the input is invisible, so the swatch shows its keyboard focus; the hairline keeps a pale color's edge on paper
      className={cx(
        "press relative inline-flex shrink-0 ring-1 ring-line-strong focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent",
        disabled ? "opacity-45" : "hover:ring-ink-3",
        shape === "round" ? "rounded-full" : "rounded-[var(--radius-xs)]",
        s,
        className,
      )}
      style={{ background: value }}
    >
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        disabled={disabled}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
    </span>
  );
}
