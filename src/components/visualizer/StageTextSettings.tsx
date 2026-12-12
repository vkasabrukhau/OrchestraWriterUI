"use client";

import type { DisplaySettings } from "@/shared/project-file";
import { STAGE_TEXT_MAX, stageTextOn } from "@/shared/display";
import { useProject } from "@/lib/store/project";
import { Toggle } from "@/components/ui/Toggle";
import { FieldBox, bareInput } from "@/components/editor/parts";

/** The text besides the part labels, on the stage, in Preview and in the video (ADR 0051). */
export function StageTextSettings({ display }: { display: DisplaySettings }) {
  const title = useProject((s) => s.summary?.title ?? "");
  const set = useProject.getState().setStageText;
  const text = display.stageText ?? {};
  const on = (key: Parameters<typeof stageTextOn>[1]) => stageTextOn(display, key);
  // false is saved; true goes back to the default (absent)
  const flip = (key: Parameters<typeof stageTextOn>[1]) => (v: boolean) => set({ [key]: v ? undefined : false });
  return (
    <div className="space-y-1.5">
      <SwitchRow label="Color key" hint={display.showLabels ? "Shows when labels are off" : undefined} checked={on("colorKey")} onChange={flip("colorKey")} />
      <SwitchRow label="Transform notes" hint="What a transform changes" checked={on("notes")} onChange={flip("notes")} />
      <SwitchRow label="Effects key" checked={on("effectsKey")} onChange={flip("effectsKey")} />
      {on("effectsKey") && (
        <WordsField label="Heading" value={text.effectsKeyTitle} placeholder="Motifs or Effects, by what it lists" onChange={(v) => set({ effectsKeyTitle: v }, { merge: "stage-text-key" })} ariaLabel="Effects key heading" />
      )}
      <SwitchRow label="Caption" hint="Title and bar, along the bottom" checked={on("caption")} onChange={flip("caption")} />
      {on("caption") && (
        <>
          <WordsField label="Title" value={text.captionTitle} initial={title} placeholder={title} onChange={(v) => set({ captionTitle: v }, { merge: "stage-text-title" })} ariaLabel="Caption title" />
          <SwitchRow label="Bar number" checked={on("barNumber")} onChange={flip("barNumber")} />
        </>
      )}
      <p className="text-[11.5px] leading-snug text-ink-2">Leave a field empty to drop that text. To reword a line in the effects key, rename its clip.</p>
    </div>
  );
}

/** Text with a default: unset shows `initial` (or the placeholder); empty means none; "Default" puts it back. */
function WordsField({
  label,
  value,
  initial = "",
  placeholder,
  onChange,
  ariaLabel,
}: {
  label: string;
  value: string | undefined;
  initial?: string;
  placeholder: string;
  onChange: (v: string | undefined) => void;
  ariaLabel: string;
}) {
  return (
    <div className="flex items-center gap-2 pl-3">
      <span className="w-12 shrink-0 text-[11.5px] text-ink-2">{label}</span>
      <FieldBox className="min-w-0 flex-1">
        <input
          type="text"
          value={value ?? initial}
          placeholder={value === "" ? "None" : placeholder}
          maxLength={STAGE_TEXT_MAX}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              (e.target as HTMLInputElement).blur();
            }
          }}
          aria-label={ariaLabel}
          className={bareInput}
        />
      </FieldBox>
      {value !== undefined && (
        <button type="button" onClick={() => onChange(undefined)} className="press shrink-0 text-[11.5px] font-medium text-ink-2 hover:text-ink hover:underline" title="Back to the default">
          Default
        </button>
      )}
    </div>
  );
}

function SwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <div className="min-w-0 flex-1">
        <span className="block text-[12px] text-ink">{label}</span>
        {hint && <span className="block text-[11.5px] text-ink-2">{hint}</span>}
      </div>
      <Toggle size="sm" checked={checked} onChange={onChange} ariaLabel={label} />
    </div>
  );
}
