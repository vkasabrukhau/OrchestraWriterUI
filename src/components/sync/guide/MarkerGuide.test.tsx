import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncState } from "@/shared/sync";

const { api } = vi.hoisted(() => ({ api: { updateProfile: vi.fn(async () => ({})) } }));
vi.mock("@/lib/api", () => ({ api, API_MOCK: false, onAuthRequired: () => () => {}, errorMessage: (_e: unknown, f: string) => f }));

import { useProject } from "@/lib/store/project";
import { usePlayback } from "@/lib/store/playback";
import { usePreferences } from "@/lib/store/preferences";
import { useSyncUi } from "@/lib/store/sync-ui";
import { GUIDE_STEPS, type GuideSnapshot } from "./content";
import { GuideCoach, MarkerGuideButton, MarkerGuideDialogs } from "./MarkerGuide";
import { useMarkerGuide } from "./useMarkerGuide";

const empty: GuideSnapshot = { selected: null, playing: false, markers: [], pending: 0, applied: 0 };
const step = (id: string) => GUIDE_STEPS.find((s) => s.id === id)!;

function sync(manual: Array<{ id: string; startSec: number }>, applied = manual): SyncState {
  const mk = (m: { id: string; startSec: number }) => ({ id: m.id, measure: 2, startSec: m.startSec, createdAt: "2026-12-01T00:00:00Z" });
  return {
    method: "test",
    auto: [
      { n: 1, startSec: 0, confidence: 95 },
      { n: 2, startSec: 2, confidence: 40 },
    ],
    manual: manual.map(mk),
    applied: applied.map(mk),
    averageConfidence: 67,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useMarkerGuide.setState({ phase: "idle", step: 0, start: null, entry: null, completed: [], dismissed: false });
  usePreferences.getState().reset();
  useSyncUi.setState({ selected: null });
  usePlayback.setState({ playing: false });
  useProject.setState({ sync: sync([]) });
});

describe("marker guide steps", () => {
  it("has a title, an action, text and tips for every step, with unique ids", () => {
    expect(new Set(GUIDE_STEPS.map((s) => s.id)).size).toBe(GUIDE_STEPS.length);
    for (const s of GUIDE_STEPS) {
      expect(s.title && s.action && s.doneText).toBeTruthy();
      expect(s.body.length).toBeGreaterThan(0);
      expect(s.tips.length).toBeGreaterThan(0);
    }
  });

  it("find: done when a different note is selected", () => {
    const entry = { ...empty, selected: { measure: 1, position: 0 } };
    expect(step("find").done!(entry, entry, empty)).toBe(false);
    expect(step("find").done!({ ...entry, selected: { measure: 2, position: 0 } }, entry, empty)).toBe(true);
  });

  it("listen: done when playback starts", () => {
    expect(step("listen").done!(empty, empty, empty)).toBe(false);
    expect(step("listen").done!({ ...empty, playing: true }, empty, empty)).toBe(true);
  });

  it("add: done when a marker exists that was not there when the walkthrough began", () => {
    const start = { ...empty, markers: [{ id: "old", startSec: 1 }] };
    expect(step("add").done!(start, start, start)).toBe(false);
    expect(step("add").done!({ ...start, markers: [...start.markers, { id: "new", startSec: 2 }] }, start, start)).toBe(true);
  });

  it("place: done when a marker's time changed since the step opened", () => {
    const entry = { ...empty, markers: [{ id: "a", startSec: 2 }] };
    expect(step("place").done!(entry, entry, empty)).toBe(false);
    expect(step("place").done!({ ...entry, markers: [{ id: "a", startSec: 2.3 }] }, entry, empty)).toBe(true);
  });

  it("recompute: done when nothing is pending and a marker is applied", () => {
    expect(step("recompute").done!({ ...empty, pending: 1, applied: 0 }, empty, empty)).toBe(false);
    expect(step("recompute").done!({ ...empty, pending: 0, applied: 0 }, empty, empty)).toBe(false);
    expect(step("recompute").done!({ ...empty, pending: 0, applied: 1 }, empty, empty)).toBe(true);
  });
});

describe("marker guide state", () => {
  it("offers the intro only once the profile is loaded and the guide is not done", () => {
    useMarkerGuide.getState().offer();
    expect(useMarkerGuide.getState().phase).toBe("idle");

    usePreferences.getState().hydrateFrom({ markerGuideDone: true });
    useMarkerGuide.getState().offer();
    expect(useMarkerGuide.getState().phase).toBe("idle");

    usePreferences.getState().hydrateFrom({ markerGuideDone: false });
    useMarkerGuide.getState().offer();
    expect(useMarkerGuide.getState().phase).toBe("intro");
  });

  it("'Not now' closes it for this page session without marking it done", () => {
    usePreferences.getState().hydrateFrom({});
    useMarkerGuide.getState().offer();
    useMarkerGuide.getState().later();
    useMarkerGuide.getState().offer();
    expect(useMarkerGuide.getState().phase).toBe("idle");
    expect(usePreferences.getState().markerGuideDone).toBe(false);
  });

  it("finishing is remembered on the profile", () => {
    usePreferences.getState().hydrateFrom({});
    useMarkerGuide.getState().finish();
    expect(usePreferences.getState().markerGuideDone).toBe(true);
  });
});

describe("marker guide on the Sync page", () => {
  const ui = () =>
    render(
      <>
        <MarkerGuideButton />
        <GuideCoach />
        <MarkerGuideDialogs />
      </>,
    );

  it("opens for a new user and walks through every step as the user does it", async () => {
    const user = userEvent.setup();
    usePreferences.getState().hydrateFrom({});
    ui();

    expect(await screen.findByRole("dialog", { name: "Learn to place markers" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start the walkthrough" }));
    const coach = screen.getByRole("region", { name: "Marker guide walkthrough" });
    expect(coach).toHaveTextContent("step 1 of 7");
    expect(coach).toHaveTextContent("Find a bar to check");
    expect(screen.getByRole("button", { name: "Skip this step" })).toBeInTheDocument();

    // 1 find
    act(() => useSyncUi.getState().select({ measure: 2, position: 0 }));
    expect(coach).toHaveTextContent("Done. A bar is selected.");
    await user.click(screen.getByRole("button", { name: "Next" }));
    // 2 listen
    expect(coach).toHaveTextContent("Listen before you mark");
    act(() => usePlayback.setState({ playing: true }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    act(() => usePlayback.setState({ playing: false }));
    // 3 choose (a note is already selected)
    expect(coach).toHaveTextContent("Choose the right note");
    await user.click(screen.getByRole("button", { name: "Next" }));
    // 4 add
    expect(coach).toHaveTextContent("Add the marker");
    expect(screen.getByRole("button", { name: "Skip this step" })).toBeInTheDocument();
    act(() => useProject.setState({ sync: sync([{ id: "m1", startSec: 2 }], []) }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    // 5 place
    expect(coach).toHaveTextContent("Move it to where you hear the note");
    act(() => useProject.setState({ sync: sync([{ id: "m1", startSec: 2.4 }], []) }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    // 6 recompute
    expect(coach).toHaveTextContent("Recompute to apply it");
    expect(screen.getByRole("button", { name: "Skip this step" })).toBeInTheDocument();
    act(() => useProject.setState({ sync: sync([{ id: "m1", startSec: 2.4 }]) }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    // 7 check
    expect(coach).toHaveTextContent("step 7 of 7");
    await user.click(screen.getByRole("button", { name: "Finish" }));

    expect(screen.queryByRole("region", { name: "Marker guide walkthrough" })).not.toBeInTheDocument();
    expect(usePreferences.getState().markerGuideDone).toBe(true);
  });

  it("stays closed for a user who has done it; the help button opens the whole guide", async () => {
    const user = userEvent.setup();
    usePreferences.getState().hydrateFrom({ markerGuideDone: true });
    ui();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Marker guide" }));
    const dialog = screen.getByRole("dialog", { name: "Marker guide" });
    for (const s of GUIDE_STEPS) expect(dialog).toHaveTextContent(s.title);
    expect(dialog).toHaveTextContent("Keys");
  });

  it("'Don't show again' marks it done without the walkthrough", async () => {
    const user = userEvent.setup();
    usePreferences.getState().hydrateFrom({});
    ui();
    await user.click(await screen.findByRole("button", { name: "Don't show again" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(usePreferences.getState().markerGuideDone).toBe(true);
  });
});
