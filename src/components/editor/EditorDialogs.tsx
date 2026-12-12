"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Kbd } from "@/components/ui/Kbd";
import { DynamicLegend } from "@/components/music/DynamicLegend";
import { formatShortcut, isMacPlatform, type CommandId, type Commands } from "@/lib/editor/commands";
import { useEditor } from "@/lib/store/editor";
import { useProject } from "@/lib/store/project";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { FieldBox, bareInput } from "./parts";

/** Rename, Go to bar, Keyboard shortcuts and "How the display works". */
export function EditorDialogs({ commands }: { commands: Commands }) {
  const dialog = useEditor((s) => s.dialog);
  const openDialog = useEditor((s) => s.openDialog);
  const close = () => openDialog(null);
  return (
    <>
      {dialog === "rename" && <RenameDialog onClose={close} />}
      {dialog === "goto" && <GoToBarDialog onClose={close} />}
      <ShortcutsDialog open={dialog === "shortcuts"} onClose={close} commands={commands} />
      <AboutDialog open={dialog === "about"} onClose={close} />
    </>
  );
}

function RenameDialog({ onClose }: { onClose: () => void }) {
  const current = useProject((s) => s.summary?.title ?? "");
  const rename = useProject((s) => s.rename);
  const [title, setTitle] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await rename(title);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename the project");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Rename project"
      width="sm"
      // one action; the dialog's own close button (and Esc) is the way out
      footer={
        <Button size="sm" onClick={() => void submit()} disabled={busy || !title.trim()}>
          Rename
        </Button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor="rename-title" className="sr-only">
          Title
        </label>
        <FieldBox>
          <input id="rename-title" className={bareInput} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus maxLength={200} />
        </FieldBox>
        {error && <p className="mt-2 text-[12px] text-danger">{error}</p>}
      </form>
    </Dialog>
  );
}

function GoToBarDialog({ onClose }: { onClose: () => void }) {
  const total = useProject((s) => s.infoMap?.measures.length ?? 0);
  const { seekMeasure } = useProjectTiming();
  const [value, setValue] = useState("");
  const n = Number(value);
  const valid = Number.isInteger(n) && n >= 1 && n <= total;
  const go = () => {
    if (!valid) return;
    seekMeasure(n);
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Go to bar"
      width="sm"
      footer={
        <Button size="sm" onClick={go} disabled={!valid}>
          Go
        </Button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        {/* the title names the field; the range is its placeholder */}
        <label htmlFor="goto-bar" className="sr-only">
          Bar (1–{total}, in playback order)
        </label>
        <FieldBox>
          <input
            id="goto-bar"
            className={bareInput}
            inputMode="numeric"
            placeholder={`1–${total}`}
            title="Bars are counted in playback order"
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
            autoFocus
          />
        </FieldBox>
      </form>
    </Dialog>
  );
}

const SHORTCUT_GROUPS: Array<{ title: string; ids: CommandId[] }> = [
  { title: "File", ids: ["file.save", "file.export", "file.open"] },
  { title: "Edit", ids: ["edit.undo", "edit.redo", "edit.deselect"] },
  { title: "Parts", ids: ["parts.toggleVisible", "parts.solo"] },
  { title: "Transforms (one selected)", ids: ["layer.copy", "layer.paste", "layer.duplicate", "layer.split"] },
  { title: "Layers", ids: ["layer.forward", "layer.back"] },
  { title: "View", ids: ["view.editorPanel", "view.timeline", "view.score", "view.playback", "view.lock", "view.fullscreen"] },
  { title: "Playback", ids: ["play.toggle", "play.start", "play.back", "play.forward", "play.goto", "play.mute"] },
];

function ShortcutsDialog({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: Commands }) {
  return (
    <Dialog open={open} onClose={onClose} title="Keyboard shortcuts" width="lg">
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {SHORTCUT_GROUPS.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h3 className="mb-1.5 text-[12px] font-medium text-ink-3">{g.title}</h3>
            <dl className="space-y-1">
              {g.ids.map((id) => {
                const c = commands[id];
                return (
                  <Row key={id} label={id === "play.toggle" ? "Play / Pause" : c.label} keys={c.shortcut ? formatShortcut(c.shortcut) : ""} />
                );
              })}
            </dl>
          </section>
        ))}
        <section aria-label="Stage">
          <h3 className="mb-1.5 text-[12px] font-medium text-ink-3">Stage (when focused)</h3>
          <dl className="space-y-1">
            <Row label="Previous / next part" keys="[ ]" />
            <Row label="Move selected part" keys="← → ↑ ↓" />
            <Row label="Move further" keys={isMacPlatform() ? "⇧ + arrows" : "Shift + arrows"} />
            <Row label="Click again where glows overlap" keys="next part" />
          </dl>
        </section>
      </div>
    </Dialog>
  );
}

function Row({ label, keys }: { label: string; keys: string }) {
  return (
    <div className="flex items-center justify-between gap-4 text-[13px]">
      <dt className="text-ink">{label}</dt>
      <dd>{keys && <Kbd>{keys}</Kbd>}</dd>
    </div>
  );
}

function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="How the display works" width="md">
      <div className="space-y-4 text-[13px] leading-relaxed text-ink-2">
        <p>Each glow is one part from the score: filled with color while the part plays, an empty ring while it rests.</p>
        <DynamicLegend />
        <p>
          <strong className="font-semibold text-ink">Color shows the section.</strong> Strings, woodwinds, brass and percussion each have their own color. You can change any of
          them, or give a single part its own color.
        </p>
        <p>The depth follows what the score says, not how loud the recording is. Hiding a part changes the picture only; the audio stays the same.</p>
      </div>
    </Dialog>
  );
}
