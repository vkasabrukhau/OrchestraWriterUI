"use client";

import { useState } from "react";
import { cx } from "@/lib/utils/format";
import { FieldBox, PropLabel, bareInput } from "@/components/editor/parts";
import { normalizeHex } from "../color";

/* Compact fields for the Editor panel (moved from the retired Inspector). */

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
