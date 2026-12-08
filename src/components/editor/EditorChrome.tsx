"use client";

import { useMemo, type ReactNode } from "react";
import { ArrowRight, LayoutGrid, MoreHorizontal, Redo2, Undo2 } from "lucide-react";
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarItem,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarSub,
} from "@/components/ui/Menubar";
import { Button } from "@/components/ui/Button";
import { formatShortcut, type Command, type Commands } from "@/lib/editor/commands";
import { useEditor } from "@/lib/store/editor";
import { useProject } from "@/lib/store/project";
import { useCustomizeUi } from "@/lib/store/customize-ui";
import { SECTIONS, SECTION_ORDER, type Section } from "@/shared/sections";
import { EditorDialogs } from "./EditorDialogs";
import { EditorButton, ToolButton, ToolSeparator } from "./parts";
import { useEditorCommands, useEditorShortcuts } from "./useEditorCommands";

/**
 * The editor's tool bar, the top row of the editor window (ADR 0027): undo,
 * redo, Arrangement (back to the setup's arrangement step), a `⋯` menu with
 * every command (File, Edit, View, Playback, Parts, Help) and Continue to
 * Preview. The steps, Save and the account menu are in the workflow header
 * above it, as on Sync. Every entry is a command from
 * `src/lib/editor/commands.ts`; this also binds their keyboard shortcuts.
 */
export function EditorChrome({ projectId }: { projectId: string }) {
  const commands = useEditorCommands(projectId);
  useEditorShortcuts(commands);
  return (
    <div className="z-30 shrink-0 border-b border-line bg-paper">
      <ToolRow commands={commands} />
      <EditorDialogs commands={commands} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Menu bar                                                             */
/* ------------------------------------------------------------------ */

function sc(c: Command): string | undefined {
  return c.shortcut ? formatShortcut(c.shortcut) : undefined;
}

function Item({ c }: { c: Command }) {
  return (
    <MenubarItem onSelect={c.run} disabled={!c.enabled} shortcut={sc(c)}>
      {c.label}
    </MenubarItem>
  );
}

function Check({ c }: { c: Command }) {
  return (
    <MenubarCheckboxItem checked={Boolean(c.checked)} onCheckedChange={c.run} disabled={!c.enabled} shortcut={sc(c)}>
      {c.label}
    </MenubarCheckboxItem>
  );
}

/** The menus, as item lists, so the wide bar and the compact menu share them. */
const MENUS: Array<{ label: string; Items: (props: { commands: Commands }) => ReactNode }> = [
  { label: "File", Items: FileItems },
  { label: "Edit", Items: EditItems },
  { label: "View", Items: ViewItems },
  { label: "Playback", Items: PlaybackItems },
  { label: "Parts", Items: PartsItems },
  { label: "Help", Items: HelpItems },
];

/** Every menu in one `⋯` menu, grouped under their names. */
function Menus({ commands: k }: { commands: Commands }) {
  return (
    <Menubar>
      <MenubarMenu label={<MoreHorizontal size={15} aria-hidden />} ariaLabel="More" inlineSubs>
        {MENUS.map(({ label, Items }) => (
          <MenubarSub key={label} label={label}>
            <Items commands={k} />
          </MenubarSub>
        ))}
      </MenubarMenu>
    </Menubar>
  );
}

function FileItems({ commands: k }: { commands: Commands }) {
  return (
    <>
      <Item c={k["file.new"]} />
      <Item c={k["file.open"]} />
      <MenubarSeparator />
      <Item c={k["file.save"]} />
      <Item c={k["file.rename"]} />
      <Item c={k["file.export"]} />
      <MenubarSeparator />
      <Item c={k["file.library"]} />
    </>
  );
}

function EditItems({ commands: k }: { commands: Commands }) {
  return (
    <>
      <Item c={k["edit.undo"]} />
      <Item c={k["edit.redo"]} />
      <MenubarSeparator />
      <Item c={k["edit.deselect"]} />
      <MenubarSeparator />
      <Item c={k["edit.resetPart"]} />
      <Item c={k["edit.resetPositions"]} />
      <Item c={k["edit.resetColors"]} />
      <MenubarSeparator />
      <Item c={k["layer.copy"]} />
      <Item c={k["layer.paste"]} />
      <Item c={k["layer.duplicate"]} />
      <Item c={k["layer.split"]} />
      <Item c={k["layer.delete"]} />
      <MenubarSeparator />
      <Item c={k["layer.add"]} />
      <Item c={k["layer.forward"]} />
      <Item c={k["layer.back"]} />
      <Item c={k["layer.toggle"]} />
      <MenubarSeparator />
      <Item c={k["effects.insert"]} />
    </>
  );
}

function ViewItems({ commands: k }: { commands: Commands }) {
  return (
    <>
      <Check c={k["view.editorPanel"]} />
      <Check c={k["view.timeline"]} />
      <Check c={k["view.score"]} />
      <Check c={k["view.playback"]} />
      <Item c={k["view.resetLayout"]} />
      <MenubarSeparator />
      <Check c={k["view.labels"]} />
      <MenubarSub label="Label by" disabled={!k["view.labelSections"].enabled}>
        <MenubarRadioGroup value={k["view.labelParts"].checked ? "parts" : "sections"} onValueChange={(v) => (v === "parts" ? k["view.labelParts"] : k["view.labelSections"]).run()}>
          <MenubarRadioItem value="sections">Sections</MenubarRadioItem>
          <MenubarRadioItem value="parts">Every part</MenubarRadioItem>
        </MenubarRadioGroup>
      </MenubarSub>
      <Check c={k["view.seating"]} />
      <Check c={k["view.legend"]} />
      <MenubarSeparator />
      <Check c={k["view.lock"]} />
      <Item c={k["view.fullscreen"]} />
      <MenubarSeparator />
      <MenubarSub label="Theme">
        <MenubarRadioGroup value={k["view.themeDark"].checked ? "stage" : "program"} onValueChange={(v) => (v === "stage" ? k["view.themeDark"] : k["view.themeLight"]).run()}>
          <MenubarRadioItem value="program">Light</MenubarRadioItem>
          <MenubarRadioItem value="stage">Dark</MenubarRadioItem>
        </MenubarRadioGroup>
      </MenubarSub>
      <Check c={k["view.reducedMotion"]} />
    </>
  );
}

function PlaybackItems({ commands: k }: { commands: Commands }) {
  return (
    <>
      <Item c={k["play.toggle"]} />
      <Item c={k["play.start"]} />
      <Item c={k["play.back"]} />
      <Item c={k["play.forward"]} />
      <Item c={k["play.goto"]} />
      <MenubarSeparator />
      <Check c={k["play.loop"]} />
      <MenubarSub label="Speed">
        <MenubarRadioGroup
          value={k["play.rate05"].checked ? "0.5" : k["play.rate075"].checked ? "0.75" : "1"}
          onValueChange={(v) => (v === "0.5" ? k["play.rate05"] : v === "0.75" ? k["play.rate075"] : k["play.rate1"]).run()}
        >
          <MenubarRadioItem value="1">1×</MenubarRadioItem>
          <MenubarRadioItem value="0.75">0.75×</MenubarRadioItem>
          <MenubarRadioItem value="0.5">0.5×</MenubarRadioItem>
        </MenubarRadioGroup>
      </MenubarSub>
      <Check c={k["play.mute"]} />
    </>
  );
}

function HelpItems({ commands: k }: { commands: Commands }) {
  return (
    <>
      <Item c={k["help.shortcuts"]} />
      <Item c={k["help.about"]} />
    </>
  );
}

function PartsItems({ commands: k }: { commands: Commands }) {
  const infoMap = useProject((s) => s.infoMap);
  const display = useProject((s) => s.display);
  const setSectionVisible = useProject((s) => s.setSectionVisible);
  const setPartSection = useProject((s) => s.setPartSection);
  const selectedId = useEditor((s) => s.selectedId);

  const sections = useMemo(() => {
    if (!infoMap || !display) return [];
    const visible = new Set(display.visibleParts);
    return SECTION_ORDER.map((section) => {
      const members = infoMap.instruments.filter((i) => (display.sections[i.id] ?? i.section) === section);
      return { section, members: members.length, allShown: members.length > 0 && members.every((m) => visible.has(m.id)) };
    }).filter((s) => s.members > 0);
  }, [infoMap, display]);
  const selectedSection: Section | null = selectedId && infoMap && display ? (display.sections[selectedId] ?? infoMap.instruments.find((i) => i.id === selectedId)?.section ?? null) : null;

  return (
    <>
      <Item c={k["parts.toggleVisible"]} />
      <Item c={k["parts.solo"]} />
      <Item c={k["parts.showAll"]} />
      <MenubarSeparator />
      <MenubarSub label="Show sections" disabled={sections.length === 0}>
        {sections.map((s) => (
          <MenubarCheckboxItem key={s.section} checked={s.allShown} onCheckedChange={(v) => setSectionVisible(s.section, v)}>
            {s.section}
          </MenubarCheckboxItem>
        ))}
      </MenubarSub>
      <MenubarSub label="Move selected to section" disabled={!selectedId}>
        <MenubarRadioGroup value={selectedSection ?? ""} onValueChange={(v) => selectedId && setPartSection(selectedId, v as Section)}>
          {SECTIONS.map((s) => (
            <MenubarRadioItem key={s} value={s}>
              {s}
            </MenubarRadioItem>
          ))}
        </MenubarRadioGroup>
      </MenubarSub>
      <Item c={k["parts.useSectionColor"]} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Tool bar                                                             */
/* ------------------------------------------------------------------ */

function ToolRow({ commands: k }: { commands: Commands }) {
  return (
    <div className="relative flex h-11 items-center gap-1 px-2.5" role="toolbar" aria-label="Editing tools">
      <ToolButton label="Undo" shortcut={sc(k["edit.undo"])} onClick={k["edit.undo"].run} disabled={!k["edit.undo"].enabled}>
        <Undo2 size={15} aria-hidden />
      </ToolButton>
      <ToolButton label="Redo" shortcut={sc(k["edit.redo"])} onClick={k["edit.redo"].run} disabled={!k["edit.redo"].enabled}>
        <Redo2 size={15} aria-hidden />
      </ToolButton>
      <ToolSeparator />
      <EditorButton variant="ghost" onClick={() => useCustomizeUi.getState().setPhase("arrangement", "editor")} disabled={!k["nav.preview"].enabled}>
        <LayoutGrid size={14} aria-hidden />
        Arrangement
      </EditorButton>

      <span className="ml-auto" />
      <Menus commands={k} />
      {/* the same button as Sync's "Continue to Customize" */}
      <Button
        size="sm"
        className="ml-1.5 shrink-0"
        onClick={k["nav.preview"].run}
        disabled={!k["nav.preview"].enabled}
        trailing={<ArrowRight size={14} />}
        aria-label="Continue to Preview"
      >
        <span className="max-sm:hidden">Continue to Preview</span>
        <span className="sm:hidden">Preview</span>
      </Button>
    </div>
  );
}
