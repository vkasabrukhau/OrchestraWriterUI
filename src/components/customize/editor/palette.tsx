"use client";

import { useState } from "react";
import { Popover } from "radix-ui";
import { ChevronDown, Plus, X } from "lucide-react";
import { MAX_PALETTES, MAX_PALETTE_COLORS, PRESET_PALETTES, allPalettes, type Palette } from "@/shared/palettes";
import { nextPaletteName, usePreferences } from "@/lib/store/preferences";
import { useProject } from "@/lib/store/project";
import { useCustomizeUi } from "@/lib/store/customize-ui";
import { groupsOf } from "@/lib/visualizer/scene";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { cx } from "@/lib/utils/format";
import { toast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/Tooltip";
import { EditorButton, FieldBox, bareInput } from "@/components/editor/parts";
import { ColorSwatch } from "../ColorSwatch";
import { Blocks, Row, TextButton } from "./fields";

/* Color palettes (ADR 0034): quick picks beside every color picker, and the Display → Palettes section. */

/** A palette color as a square: the hairline keeps a pale color's edge on paper. */
const swatch = "h-6 w-6 rounded-[var(--radius-xs)]";
const swatchEdge = "ring-1 ring-line-strong";

/** The palette the pickers offer: the chosen one, or Concert when it's gone. */
export function useActivePalette(): { palette: Palette; all: Palette[]; mine: Palette[] } {
  const mine = usePreferences((s) => s.palettes);
  const active = usePreferences((s) => s.activePalette);
  const all = allPalettes(mine);
  return { palette: all.find((p) => p.id === active) ?? PRESET_PALETTES[0], all, mine };
}

function PaletteSelect({ id, label = "Palette" }: { id: string; label?: string }) {
  const { palette, mine } = useActivePalette();
  return (
    <FieldBox className="min-w-0 flex-1 pr-1.5">
      <select id={id} aria-label={label} value={palette.id} onChange={(e) => usePreferences.getState().setActivePalette(e.target.value)} className={cx(bareInput, "w-full cursor-pointer")}>
        <optgroup label="Built in">
          {PRESET_PALETTES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </optgroup>
        {mine.length > 0 && (
          <optgroup label="Yours">
            {mine.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </FieldBox>
  );
}

/** One row of swatch buttons; the one matching `value` is pressed and wears a ring of ink. */
export function SwatchRow({ colors, value, onPick, name }: { colors: string[]; value?: string; onPick: (hex: string) => void; name: string }) {
  return (
    <div role="group" aria-label={`${name} colors`} className="flex flex-wrap gap-2">
      {colors.map((c, i) => {
        const on = value?.toLowerCase() === c;
        return (
          <button
            key={`${c}-${i}`}
            type="button"
            onClick={() => onPick(c)}
            aria-label={c.toUpperCase()}
            aria-pressed={on}
            title={c.toUpperCase()}
            className={cx("press", swatch, on ? "ring-2 ring-accent ring-offset-2 ring-offset-paper-2" : cx(swatchEdge, "hover:ring-ink-3"))}
            style={{ background: c }}
          />
        );
      })}
    </div>
  );
}

/**
 * A color picker that starts from the palette: the swatch opens the active
 * palette's colors (a click picks one and closes), a palette switch, the full
 * picker under "Custom color" (`onCustom`, live while dragging), and a way to
 * keep this color in your palette.
 */
export function PalettePopover({ value, onPick, onCustom, label }: { value: string; onPick: (hex: string) => void; onCustom?: (hex: string) => void; label: string }) {
  const { palette } = useActivePalette();
  const [open, setOpen] = useState(false);
  const own = !palette.id.startsWith("preset-");
  const has = palette.colors.includes(value.toLowerCase());
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          data-color={value.toLowerCase()}
          title={`${value.toUpperCase()}: pick from the palette`}
          className={cx("press inline-flex h-6 shrink-0 items-center gap-0.5 rounded-[var(--radius-xs)] pr-0.5 hover:bg-paper-3", open && "bg-paper-3")}
        >
          <span aria-hidden className={cx(swatch, swatchEdge)} style={{ background: value }} />
          <ChevronDown size={12} aria-hidden className={open ? "text-ink" : "text-ink-3"} />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={`${label}: palette`}
          className="pop-in z-50 w-60 space-y-2.5 rounded-[var(--radius)] bg-paper-2 p-2.5 text-[12px] shadow-lg ring-1 ring-line"
          sideOffset={6}
          align="start"
          collisionPadding={12}
          // Esc closes only this: the editor's Esc handler skips keys from inside a [role=dialog]
        >
          <PaletteSelect id={`pal-pop-${label.replace(/\W+/g, "-")}`} />
          <div className="p-0.5">
            <SwatchRow
              colors={palette.colors}
              value={value}
              name={palette.name}
              onPick={(c) => {
                onPick(c);
                setOpen(false);
              }}
            />
          </div>
          {onCustom && (
            <label className="flex items-center gap-2 border-t border-line pt-2 text-[11.5px] text-ink-2">
              <ColorSwatch shape="square" value={value} onChange={onCustom} label={`${label}: custom color`} />
              <span className="flex-1">Custom color</span>
              <span className="tnum text-ink-3">{value.toUpperCase()}</span>
            </label>
          )}
          <div className="flex items-center justify-between gap-2 border-t border-line pt-1.5">
            {own ? (
              <TextButton
                className="-ml-1.5"
                disabled={has || palette.colors.length >= MAX_PALETTE_COLORS}
                onClick={() => usePreferences.getState().updatePalette(palette.id, { colors: [...palette.colors, value.toLowerCase()] })}
              >
                {has ? "In this palette" : `Add ${value.toUpperCase()} here`}
              </TextButton>
            ) : (
              <span className="text-[11.5px] text-ink-3">Built-in palette</span>
            )}
            <TextButton
              className="-mr-1.5"
              onClick={() => {
                setOpen(false);
                openPalettes();
              }}
            >
              Palettes…
            </TextButton>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Display → Palettes, opened (and scrolled to) from any picker. */
export function openPalettes() {
  useCustomizeUi.getState().openSection("palettes");
  requestAnimationFrame(() => document.getElementById("editor-palettes")?.scrollIntoView({ block: "nearest" }));
}

/** Display → Palettes: choose one, apply it to the groups, make and edit your own. */
export function Palettes({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const { palette, mine } = useActivePalette();
  const prefs = usePreferences.getState;
  const own = !palette.id.startsWith("preset-");
  const groups = groupsOf(infoMap, display).groups;
  const short = groups.length > palette.colors.length;

  const fromGroups = () => {
    const colors = [...new Set(groups.map((g) => g.rule.hue.base.toLowerCase()))].slice(0, MAX_PALETTE_COLORS);
    prefs().addPalette(nextPaletteName(mine), colors);
  };
  const copy = () => prefs().addPalette(`${palette.name} copy`, palette.colors);

  return (
    <Blocks>
      <div className="space-y-2">
        <Row label="Palette" hint="A palette is offered beside every color picker. Yours are saved to your account." htmlFor="palette-select">
          <PaletteSelect id="palette-select" />
        </Row>
        {own ? (
          <PaletteEditor palette={palette} />
        ) : (
          <ul aria-label={`${palette.name} colors`} className="flex flex-wrap gap-1.5">
            {palette.colors.map((c, i) => (
              <li key={i} title={c.toUpperCase()} aria-label={c.toUpperCase()} className={cx(swatch, swatchEdge)} style={{ background: c }} />
            ))}
          </ul>
        )}
        <div className="flex items-center pt-1">
          <Tooltip label={short ? "Parts with their own color keep it. ⌘Z undoes it." : `The ${groups.length} groups take the first ${groups.length} colors, in order. Parts with their own color keep it. ⌘Z undoes it.`}>
            <EditorButton onClick={() => useProject.getState().applyPalette(palette.colors)}>Apply to color groups</EditorButton>
          </Tooltip>
        </div>
        {/* the result differs from what the button promises: said before the click */}
        {short && (
          <p className="text-[11.5px] leading-snug text-ink-3">
            {groups.length} groups, {palette.colors.length} colors: the colors repeat, so some groups will share one.
          </p>
        )}
      </div>
      <div className="-mx-1.5 flex flex-wrap gap-x-1 gap-y-0.5">
        <TextButton onClick={fromGroups} disabled={mine.length >= MAX_PALETTES}>
          New palette from the groups
        </TextButton>
        <TextButton onClick={copy} disabled={mine.length >= MAX_PALETTES}>
          {own ? "Duplicate" : "Copy to edit"}
        </TextButton>
        {own && (
          <TextButton
            onClick={() => {
              const { name, colors } = palette;
              prefs().removePalette(palette.id);
              // account data has no undo stack: offer it back for a moment
              toast.success(`Deleted ${name}`, { action: { label: "Undo", onClick: () => prefs().addPalette(name, colors) } });
            }}
          >
            Delete
          </TextButton>
        )}
      </div>
    </Blocks>
  );
}

function PaletteEditor({ palette }: { palette: Palette }) {
  const prefs = usePreferences.getState;
  const [draft, setDraft] = useState<string | null>(null);
  const set = (colors: string[]) => prefs().updatePalette(palette.id, { colors });
  const commitName = () => {
    if (draft !== null && draft.trim()) prefs().updatePalette(palette.id, { name: draft });
    setDraft(null);
  };
  return (
    <div className="space-y-2" aria-label={`Edit ${palette.name}`} role="group">
      <Row label="Name" htmlFor="palette-name">
        <FieldBox className="min-w-0 flex-1">
          <input
            id="palette-name"
            aria-label="Palette name"
            value={draft ?? palette.name}
            maxLength={60}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitName();
              if (e.key === "Escape") {
                e.stopPropagation();
                setDraft(null);
              }
            }}
            className={cx(bareInput, "w-full")}
          />
        </FieldBox>
      </Row>
      <ul aria-label={`${palette.name} colors`} className="flex flex-wrap gap-1.5">
        {palette.colors.map((c, i) => (
          <li key={i} className="group relative flex">
            <ColorSwatch
              shape="square"
              value={c}
              label={`Color ${i + 1}`}
              onChange={(hex) => set(palette.colors.map((x, j) => (j === i ? hex : x)))}
            />
            {palette.colors.length > 1 && (
              <button
                type="button"
                aria-label={`Remove color ${i + 1}`}
                onClick={() => set(palette.colors.filter((_, j) => j !== i))}
                className="press focus-round absolute -right-1.5 -top-1.5 hidden h-4 w-4 place-items-center rounded-full bg-accent text-paper ring-2 ring-paper group-focus-within:grid group-hover:grid"
              >
                <X size={9} aria-hidden />
              </button>
            )}
          </li>
        ))}
        {palette.colors.length < MAX_PALETTE_COLORS && (
          <li className="flex">
            <button
              type="button"
              aria-label="Add a color"
              title="Add a color"
              onClick={() => set([...palette.colors, palette.colors[palette.colors.length - 1] ?? "#e2b04c"])}
              className={cx("press grid place-items-center bg-paper-3 text-ink-2 hover:bg-paper-4 hover:text-ink", swatch)}
            >
              <Plus size={12} aria-hidden />
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

/** A color picker that starts from the palette: `onPick` for a palette color, `onChange` for the custom color (live while dragging). */
export function PaletteColor({ value, onChange, onPick, label }: { value: string; onChange: (hex: string) => void; onPick?: (hex: string) => void; label: string }) {
  return <PalettePopover value={value} onPick={onPick ?? onChange} onCustom={onChange} label={label} />;
}

/** The Palettes section's closed summary: the active palette as a strip. */
export function PaletteSummary() {
  const { palette } = useActivePalette();
  return (
    <span className="flex items-center gap-1.5" title={palette.name}>
      <span className="flex h-2 w-12 overflow-hidden rounded-full ring-1 ring-line" aria-hidden>
        {palette.colors.map((c, i) => (
          <span key={i} className="flex-1" style={{ background: c }} />
        ))}
      </span>
      <span className="max-w-20 truncate">{palette.name}</span>
    </span>
  );
}
