import type { ReactNode } from "react";
import { cx } from "@/lib/utils/format";

/**
 * The page's one `h1`, with an optional meta line under it and actions on the
 * right.
 *
 * `quiet` keeps the `h1` for assistive tech and hides it on screen. Use it
 * wherever the header already names the page (the Library and Programs tabs,
 * the project step): the title is then a repeat (ADR 0048). A visible title is
 * for the music's own names, a piece or a program, and those are set in the
 * serif.
 */
export function PageHeader({
  title,
  meta,
  actions,
  quiet,
  className,
}: {
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  quiet?: boolean;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="min-w-0">
        <h1 className={quiet ? "sr-only" : "display text-[1.75rem] leading-tight md:text-[2.1rem]"}>{title}</h1>
        {meta && <div className={cx("flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-ink-3", !quiet && "mt-1.5")}>{meta}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Dot() {
  return (
    <span className="text-ink-4" aria-hidden>
      ·
    </span>
  );
}
