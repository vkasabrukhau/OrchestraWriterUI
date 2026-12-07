import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/lib/api", () => ({
  api: { saveDisplay: vi.fn(() => Promise.resolve()), updateProfile: vi.fn(() => Promise.resolve()) },
  API_MOCK: false,
  onAuthRequired: () => () => {},
  errorMessage: (e: unknown, f: string) => (e instanceof Error ? e.message : f),
}));
vi.mock("@/lib/audio", () => ({ peaksFromInfoMap: () => [0.3] }));

import type { DisplaySettings } from "@/shared/project-file";
import { useProject } from "@/lib/store/project";
import { useEditor } from "@/lib/store/editor";
import { usePreferences } from "@/lib/store/preferences";
import { useClipUi } from "@/lib/store/effect-clips";
import { makeInfoMap } from "../../../tests/unit/motifs/helpers";
import { QuickInsertEffect } from "./QuickInsertEffect";

const infoMap = makeInfoMap([{ id: "Vn", notes: [[60, 0, 24]] }]);

beforeEach(() => {
  usePreferences.getState().reset();
  useClipUi.getState().reset();
  useEditor.setState({ selectedId: null, effectPicker: false });
  useProject.setState({ infoMap, display: { motifMode: "auto", effectClips: [] } as unknown as DisplaySettings, sync: null });
});

describe("QuickInsertEffect", () => {
  it("opens from the + button, filters as you type, and Enter adds the effect", async () => {
    const user = userEvent.setup();
    render(<QuickInsertEffect infoMap={infoMap} />);
    await user.click(screen.getByRole("button", { name: "Insert effect" }));
    const box = screen.getByRole("combobox", { name: "Search effects" });
    expect(box).toHaveFocus();
    await user.type(box, "ring");
    expect(screen.getByRole("option", { name: /Note rings/ })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Enter}");
    expect(useProject.getState().display!.effectClips).toHaveLength(1);
    expect(useEditor.getState().effectPicker).toBe(false);
  });

  it("opens from the editor store (the E shortcut) and shows no match for unknown text", async () => {
    const user = userEvent.setup();
    render(<QuickInsertEffect infoMap={infoMap} />);
    useEditor.getState().requestInsertEffect();
    const box = await screen.findByRole("combobox", { name: "Search effects" });
    await user.type(box, "zzz");
    expect(screen.getByText(/No effect matches/)).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(useProject.getState().display!.effectClips).toHaveLength(0);
    await user.keyboard("{Escape}");
    expect(useEditor.getState().effectPicker).toBe(false);
  });
});
