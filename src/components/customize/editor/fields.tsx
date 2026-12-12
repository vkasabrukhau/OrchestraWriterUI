"use client";

import { forwardRef, useId, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Info } from "lucide-react";
import { cx } from "@/lib/utils/format";
import { Slider } from "@/components/ui/Slider";
import { Toggle } from "@/components/ui/Toggle";
import { Tooltip } from "@/components/ui/Tooltip";
import { FieldBox, PropLabel, bareInput } from "@/components/editor/parts";
import { normalizeHex } from "../color";

/*
 * Rows and compact fields for the Editor panel (ADR 0048). Every view lays
 * its settings on one grid: a small label in a fixed column, the control on
 * the rest, the value on the right edge. One label per control; what used to
 * be a helper sentence is a `Hint` on the label.
 */

/**
 * A helper sentence behind an info mark: a tooltip on hover and on keyboard
 * focus, and a note for assistive tech. Not a button, so it never answers a
 * search for one.
 */
export function Hint({ text, className }: { text: string; className?: string }) {
  return (
    <Tooltip label={text}>
      <span
        role="note"
        aria-label={text}
        tabIndex={0}
        className={cx("focus-round inline-grid h-4 w-4 shrink-0 cursor-help place-items-center rounded-full text-ink-4 transition-colors hover:text-ink-2 focus-visible:text-ink-2", className)}
      >
        <Info size={12} aria-hidden />
      </span>
    </Tooltip>
  );
}

/** One setting on the panel's grid: its label in the fixed column, its control on the rest. */
export function Row({ label, hint, htmlFor, children, className }: { label: string; hint?: string; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx("flex min-h-8 items-center gap-2", className)}>
      <div className="flex w-23 shrink-0 items-center gap-1">
        <label htmlFor={htmlFor} className="min-w-0 truncate text-[12px] text-ink-2">
          {label}
        </label>
        {hint && <Hint text={hint} />}
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">{children}</div>
    </div>
  );
}

/** Left padding that lines something up under the controls of the rows above it (the label column plus the gap). */
export const underControls = "pl-25";

/** A `Segmented` as wide as the panel, its options sharing the width. */
export const segmentedFull = "w-full [&>button]:flex-1 [&>button]:px-1";

/** A checkbox in a tick list: the interface's ink. */
export const tickBox = "h-3.5 w-3.5 shrink-0 cursor-pointer accent-accent";

/** A setting whose control needs the panel's whole width: the label on its own line, the control under it. */
export function Stack({ label, hint, detail, id, children }: { label: string; hint?: string; detail?: ReactNode; id?: string; children: ReactNode }) {
  return (
    <div className="space-y-1 py-1">
      <div className="flex min-h-5 items-center gap-1">
        <span id={id} className="min-w-0 truncate text-[12px] text-ink-2">
          {label}
        </span>
        {hint && <Hint text={hint} />}
        {detail && <span className="tnum ml-auto shrink-0 text-[12px] text-ink">{detail}</span>}
      </div>
      {children}
    </div>
  );
}

/** A quiet label over a group of rows; `detail` (a count, an action) sits on the right edge. */
export function Caption({ children, hint, detail, id }: { children: ReactNode; hint?: string; detail?: ReactNode; id?: string }) {
  return (
    <div className="flex min-h-7 items-center gap-1">
      <h3 id={id} className="text-[11px] font-medium text-ink-3">
        {children}
      </h3>
      {hint && <Hint text={hint} />}
      {detail && <div className="tnum ml-auto flex shrink-0 items-center gap-1 text-[11px] text-ink-3">{detail}</div>}
    </div>
  );
}

/** Groups of rows, one under the other, with a hairline between them (no boxes). */
export function Blocks({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("divide-y divide-line [&>*]:py-2.5 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0", className)}>{children}</div>;
}

/** An on/off setting: the label (click it to switch) on the left, the switch on the right edge. */
export function SwitchRow({
  label,
  hint,
  checked,
  onChange,
  ariaLabel,
  disabled,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  /** the switch's accessible name when it should say more than the label */
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex min-h-8 items-center gap-2">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <label htmlFor={id} className={cx("min-w-0 truncate text-[12px]", disabled ? "text-ink-3" : "cursor-pointer text-ink-2")}>
          {label}
        </label>
        {hint && <Hint text={hint} />}
      </div>
      <Toggle id={id} size="sm" checked={checked} onChange={onChange} ariaLabel={ariaLabel ?? label} disabled={disabled} />
    </div>
  );
}

/** A slider with its value beside it; clicking the value puts the default back. */
export function SliderRow({
  label,
  hint,
  ariaLabel,
  value,
  min,
  max,
  step,
  format,
  onChange,
  reset,
}: {
  label: string;
  hint?: string;
  /** the slider's accessible name when it should say more than the label */
  ariaLabel?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number, merge: boolean) => void;
  reset?: number;
}) {
  const name = ariaLabel ?? label;
  return (
    <Row label={label} hint={hint}>
      <Slider value={value} onChange={(v) => onChange(v, true)} min={min} max={max} step={step} ariaLabel={name} formatValue={format} className="h-5 flex-1" />
      {reset === undefined ? (
        <span className="tnum w-12 shrink-0 text-right text-[12px] whitespace-nowrap text-ink" aria-hidden>
          {format(value)}
        </span>
      ) : (
        <button
          type="button"
          onClick={() => onChange(reset, false)}
          title={`Back to ${format(reset)}`}
          aria-label={`${name} ${format(value)}. Reset to ${format(reset)}`}
          className="press tnum -mr-1 h-6 w-13 shrink-0 rounded-[var(--radius-sm)] pr-1 text-right text-[12px] whitespace-nowrap text-ink hover:bg-paper-3"
        >
          {format(value)}
        </button>
      )}
    </Row>
  );
}

/** A quiet word button for a secondary action; pull it flush with the text beside it with a negative margin. */
export const TextButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function TextButton({ className, children, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={cx(
        "press inline-flex h-6 shrink-0 items-center gap-1 rounded-[var(--radius-sm)] px-1.5 text-[12px] font-medium text-ink-2 hover:bg-paper-3 hover:text-ink disabled:pointer-events-none disabled:text-ink-4",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});

/**
 * For a row as wide as the panel that selects something: put `group/row` on
 * the button and this on its content, so the content sinks under the hand
 * and the row itself keeps its edges.
 */
export const rowPress = "origin-left transition-transform duration-100 ease-out group-active/row:scale-[0.98]";

export function HexInput({ id, value, onCommit }: { id: string; value: string; onCommit: (hex: string) => void }) {
  // null while not editing, so the field always shows the stored color
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value.replace("#", "").toUpperCase();
  const commit = () => {
    const hex = draft === null ? null : normalizeHex(draft);
    if (hex && hex !== value.toLowerCase()) onCommit(hex);
    setDraft(null);
  };
  return (
    <>
      <span className="text-[11px] text-ink-3" aria-hidden>
        #
      </span>
      <input
        id={id}
        value={shown}
        onChange={(e) => setDraft(e.target.value.replace(/[^0-9a-f#]/gi, "").slice(0, 7))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setDraft(null);
        }}
        aria-label="Hex color"
        spellCheck={false}
        // a fixed width (six digits), so the row fits a narrow Editor panel
        className={cx(bareInput, "tnum w-[7ch] flex-none uppercase")}
      />
    </>
  );
}

/** A 0–1 value edited as a percentage with one decimal; commits on Enter or blur, arrows step 1 %. */
export function PercentField({ id, label, hint, value, onCommit }: { id: string; label: string; hint?: string; value: number; onCommit: (v: number) => void }) {
  const fmt = (v: number) => (v * 100).toFixed(1);
  // null while not editing, so drags on the stage show up here live
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? fmt(value);
  const commit = (text = shown) => {
    const n = Number(text);
    if (text.trim() !== "" && Number.isFinite(n)) onCommit(n / 100);
    setDraft(null);
  };
  return (
    <div>
      <PropLabel htmlFor={id} detail={hint}>
        {label}
      </PropLabel>
      <FieldBox>
        <input
          id={id}
          inputMode="decimal"
          value={shown}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commit()}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setDraft(null);
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1);
              commit(String((Number(shown) || 0) + step));
            }
          }}
          className={cx(bareInput, "tnum")}
        />
        <span className="text-[11px] text-ink-3" aria-hidden>
          %
        </span>
      </FieldBox>
    </div>
  );
}
