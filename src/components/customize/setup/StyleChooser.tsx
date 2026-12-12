"use client";

import { useRef, type KeyboardEvent } from "react";
import { cx } from "@/lib/utils/format";

/**
 * Setup step 1 (ADR 0027; owner: "a white popup window, no special
 * formatting or words"): one white rounded card holding two cards, Abstract
 * and Standard, each with a sample visual that plays on hover. The samples
 * are placeholders for now; Abstract is on hold, so it is shown but can't be
 * picked.
 *
 * Standard is a tile (ADR 0048): it rises to the pointer and to the keyboard
 * focus it opens with, and settles when pressed.
 */
export function StyleChooser({ onStandard }: { onStandard: () => void }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const i = refs.current.findIndex((el) => el === document.activeElement);
    refs.current[(i + 1) % 2]?.focus();
  };

  return (
    <div className="grid flex-1 place-items-center p-4">
      <h1 className="sr-only">Choose a style</h1>
      <div className="fade-up grid w-full max-w-[880px] gap-4 rounded-[20px] bg-paper-2 p-4 shadow-md sm:grid-cols-2 sm:p-5" role="group" aria-label="Style" onKeyDown={onKeyDown}>
        <StyleCard cardRef={(el) => void (refs.current[0] = el)} label="Abstract" disabled sample={<AbstractSample />} />
        <StyleCard cardRef={(el) => void (refs.current[1] = el)} label="Standard" onPick={onStandard} sample={<StandardSample />} autoFocus />
      </div>
    </div>
  );
}

function StyleCard({
  cardRef,
  label,
  sample,
  disabled,
  onPick,
  autoFocus,
}: {
  cardRef: (el: HTMLButtonElement | null) => void;
  label: string;
  sample: React.ReactNode;
  disabled?: boolean;
  onPick?: () => void;
  autoFocus?: boolean;
}) {
  return (
    <button
      ref={cardRef}
      type="button"
      // aria-disabled, not disabled: it stays focusable and its sample still plays
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onPick}
      autoFocus={autoFocus}
      data-style-card={label.toLowerCase()}
      // no `focus-round`: the focus must follow the tile's own corners. `lift` raises the focused tile and
      // gives it a soft shadow in place of the global ring; the border darkens to a calm ring around it.
      className={cx(
        "group flex flex-col overflow-hidden rounded-[14px] border border-line bg-paper text-left",
        disabled ? "cursor-default opacity-50" : "lift hover:border-line-strong focus-visible:border-ink-3",
      )}
    >
      <span className="setup-sample relative block aspect-video w-full overflow-hidden bg-stage">{sample}</span>
      <span className="block px-3 py-2.5 text-center text-[13px] font-medium text-ink">
        {label}
        {disabled && <span className="ml-1.5 text-[12px] font-normal text-ink-3">· Coming later</span>}
      </span>
    </button>
  );
}

/** Placeholder loop for Standard: soft glows on a seating arc. */
function StandardSample() {
  const dots: Array<[number, number, string, number]> = [
    [22, 62, "var(--sec-strings)", 0],
    [38, 48, "var(--sec-strings)", 0.3],
    [62, 48, "var(--sec-strings)", 0.6],
    [78, 62, "var(--sec-strings)", 0.9],
    [42, 30, "var(--sec-woodwinds)", 0.45],
    [58, 30, "var(--sec-woodwinds)", 1.1],
    [50, 16, "var(--sec-brass)", 0.75],
  ];
  return (
    <>
      {dots.map(([x, y, c, d], i) => (
        <span
          key={i}
          aria-hidden
          className="absolute h-[22%] w-[14%] rounded-full blur-md"
          style={{ left: `${x - 7}%`, top: `${y - 11}%`, background: c, animationDelay: `${d}s` }}
        />
      ))}
    </>
  );
}

/** Placeholder loop for Abstract: free shapes, no seating. */
function AbstractSample() {
  const shapes: Array<[number, number, number, string, number]> = [
    [18, 24, 30, "var(--sec-percussion)", 0],
    [52, 50, 38, "var(--sec-other)", 0.5],
    [70, 14, 22, "var(--sec-brass)", 1],
  ];
  return (
    <>
      {shapes.map(([x, y, s, c, d], i) => (
        <span
          key={i}
          aria-hidden
          className="absolute rounded-[40%] blur-lg"
          style={{ left: `${x}%`, top: `${y}%`, width: `${s}%`, height: `${s * 1.4}%`, background: c, animationDelay: `${d}s` }}
        />
      ))}
    </>
  );
}
