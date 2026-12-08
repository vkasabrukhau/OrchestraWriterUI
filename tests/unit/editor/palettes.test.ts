import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ api: { updateProfile: vi.fn(() => Promise.resolve({})) } }));

import { PRESET_PALETTES, allPalettes, readPalettes } from "@/shared/palettes";
import { PREFERENCES_SAVE_DEBOUNCE_MS, usePreferences } from "@/lib/store/preferences";
import { api } from "@/lib/api";

describe("palettes (ADR 0034)", () => {
  it("presets are valid, distinct and named", () => {
    expect(PRESET_PALETTES.map((p) => p.name)).toEqual(["Concert", "Warm", "Cool", "Pastel", "Vivid"]);
    for (const p of PRESET_PALETTES) {
      expect(p.colors.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
      expect(new Set(p.colors).size).toBe(p.colors.length);
    }
  });

  it("reading drops bad palettes, or throws when strict", () => {
    const good = { id: "pal-1", name: " Mine ", colors: ["#AABBCC", "#112233"] };
    expect(readPalettes([good, { id: "preset-x", name: "x", colors: ["#000000"] }, { id: "pal-2", name: "", colors: [] }, "junk"])).toEqual([
      { id: "pal-1", name: "Mine", colors: ["#aabbcc", "#112233"] },
    ]);
    expect(readPalettes("nope")).toEqual([]);
    expect(() => readPalettes([{ id: "pal-1", name: "a", colors: ["red"] }], true)).toThrow(/colors/);
    expect(() => readPalettes([good, good], true)).toThrow(/id/);
    expect(allPalettes([good]).length).toBe(PRESET_PALETTES.length + 1);
  });
});

describe("preferences store: palettes", () => {
  beforeEach(() => usePreferences.getState().reset());

  it("adds (selected), edits and removes a palette; removal falls back to the default", () => {
    const s = usePreferences.getState;
    const id = s().addPalette("  Night  ", ["#FF0000", "#00ff00"])!;
    expect(s().activePalette).toBe(id);
    expect(s().palettes).toEqual([{ id, name: "Night", colors: ["#ff0000", "#00ff00"] }]);
    s().updatePalette(id, { name: "", colors: [] });
    expect(s().palettes[0]).toMatchObject({ name: "Night", colors: ["#ff0000", "#00ff00"] });
    s().updatePalette(id, { colors: ["#123456"] });
    expect(s().palettes[0].colors).toEqual(["#123456"]);
    s().removePalette(id);
    expect(s().palettes).toEqual([]);
    expect(s().activePalette).toBe("preset-concert");
  });

  it("saves only the keys this tab changed, so another tab's palettes survive", async () => {
    vi.useFakeTimers();
    try {
      usePreferences.getState().hydrateFrom({});
      vi.mocked(api.updateProfile).mockClear();
      usePreferences.getState().setReducedMotion(true);
      await vi.advanceTimersByTimeAsync(PREFERENCES_SAVE_DEBOUNCE_MS + 10);
      expect(api.updateProfile).toHaveBeenCalledWith({ preferences: { reducedMotion: true } });
      const id = usePreferences.getState().addPalette("A", ["#010203"])!;
      await vi.advanceTimersByTimeAsync(PREFERENCES_SAVE_DEBOUNCE_MS + 10);
      expect(api.updateProfile).toHaveBeenLastCalledWith({ preferences: { palettes: [{ id, name: "A", colors: ["#010203"] }], activePalette: id } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("names keep whole emoji at the 60-character limit", () => {
    const id = usePreferences.getState().addPalette("🎻".repeat(70), ["#010203"])!;
    const name = usePreferences.getState().palettes.find((p) => p.id === id)!.name;
    expect(Array.from(name)).toHaveLength(60);
    expect(readPalettes([{ id: "x", name, colors: ["#010203"] }], true)).toHaveLength(1);
  });

  it("hydrates palettes from the profile, dropping bad ones", () => {
    usePreferences.getState().hydrateFrom({ palettes: [{ id: "pal-9", name: "A", colors: ["#010203"] }, { bad: 1 }] as never, activePalette: "pal-9" });
    expect(usePreferences.getState().palettes).toEqual([{ id: "pal-9", name: "A", colors: ["#010203"] }]);
    expect(usePreferences.getState().activePalette).toBe("pal-9");
  });
});
