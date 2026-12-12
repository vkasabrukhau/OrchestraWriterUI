"use client";

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Tooltip, type TooltipSide } from "@/components/ui/Tooltip";
import { cx } from "@/lib/utils/format";

/**
 * Small building blocks of the editor chrome (ADR 0022): square tool buttons,
 * docked panel headers, property sections and compact fields.
 */

const TOOL_SIZES = { xs: "h-5 w-5", sm: "h-6 w-6", md: "h-6.5 w-6.5" } as const;

/**
 * An icon button with its name as the tooltip (and the shortcut after it).
 * `tip` replaces the tooltip's text when it should say more or less than the
 * name; `quiet` is for chrome that recedes (panel headers).
 */
export const ToolButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    label: string;
    shortcut?: string;
    tip?: string;
    tipSide?: TooltipSide;
    pressed?: boolean;
    quiet?: boolean;
    size?: keyof typeof TOOL_SIZES;
  }
>(function ToolButton({ label, shortcut, tip, tipSide = "bottom", pressed, quiet, size = "md", className, children, ...rest }, ref) {
  const text = tip ?? label;
  return (
    <Tooltip label={shortcut ? `${text}  ${shortcut}` : text} side={tipSide}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        className={cx(
          "press inline-grid shrink-0 place-items-center rounded-[var(--radius-sm)] hover:bg-paper-3 hover:text-ink disabled:pointer-events-none disabled:text-ink-4",
          TOOL_SIZES[size],
          pressed ? "bg-accent-soft text-ink hover:bg-accent-soft" : quiet ? "text-ink-3" : "text-ink-2",
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    </Tooltip>
  );
});

export function ToolSeparator({ className }: { className?: string }) {
  return <span className={cx("mx-1 h-4 w-px shrink-0 bg-line", className)} aria-hidden />;
}

export function PropSection({ title, detail, children, className, labelledBy }: { title: string; detail?: ReactNode; children: ReactNode; className?: string; labelledBy?: string }) {
  return (
    <section className={cx("space-y-3 border-b border-line px-4 py-4 last:border-b-0", className)} aria-labelledby={labelledBy}>
      <div className="flex items-center justify-between">
        <h3 id={labelledBy} className="text-[12px] font-medium text-ink">
          {title}
        </h3>
        {detail && <span className="text-[11px] text-ink-3">{detail}</span>}
      </div>
      {children}
    </section>
  );
}

export function PropLabel({ children, htmlFor, detail, id }: { children: ReactNode; htmlFor?: string; detail?: ReactNode; id?: string }) {
  return (
    <div className="mb-1.5 flex items-center justify-between">
      <label htmlFor={htmlFor} id={id} className="text-[12px] text-ink-3">
        {children}
      </label>
      {detail && <span className="text-[11px] text-ink-3">{detail}</span>}
    </div>
  );
}

/**
 * Field shell: 30 px, a well with no border; with the focus inside it rises
 * to a white field with a hairline. Children are the bare input plus an
 * optional unit.
 */
export function FieldBox({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cx(
        "flex h-7.5 items-center gap-2 rounded-[var(--radius-sm)] border border-transparent bg-paper-3 px-2.5 text-[12px] text-ink transition-[background-color,border-color,box-shadow] duration-150 focus-within:border-line-strong focus-within:bg-paper-2 focus-within:shadow-[0_0_0_3px_var(--accent-soft)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** The input inside a `FieldBox`. The box shows the focus, so the input drops the global ring (`!`: that rule is unlayered). */
export const bareInput = "min-w-0 flex-1 bg-transparent text-[12px] text-ink outline-none placeholder:text-ink-3 focus-visible:shadow-none!";

/** A small text button in the editor style (no pill). Forwards its ref so it can be a Radix trigger. */
export const EditorButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "outline" | "primary" | "ghost" }>(function EditorButton(
  { children, variant = "outline", className, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={cx(
        "press inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-[12px] font-medium disabled:pointer-events-none disabled:opacity-45",
        variant === "primary" && "bg-accent text-paper hover:bg-accent-2",
        variant === "outline" && "border border-line bg-paper-2 text-ink hover:border-line-strong hover:bg-paper-3",
        variant === "ghost" && "text-ink-2 hover:bg-paper-3 hover:text-ink",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});
