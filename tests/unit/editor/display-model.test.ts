import { describe, expect, it } from "vitest";
import { DisplayShapeError, flatRule, parseDisplay, resolveGroups, sanitizeDisplayExtras, sectionGroupId, stageTextOn, type Transform } from "@/shared/display";
import type { DisplaySettings } from "@/shared/project-file";
import { DEFAULT_SECTION_COLORS } from "@/shared/sections";

const parts = [
  { id: "P1", section: "Strings" as const },
  { id: "P2", section: "Strings" as const },
  { id: "P3", section: "Brass" as const },
];

const base = (): DisplaySettings => ({
  visibleParts: ["P1", "P2", "P3"],
  positions: { P1: { x: 0.2, y: 0.6 } },
  colors: {},
  sectionColors: { ...DEFAULT_SECTION_COLORS },
  sections: {},
  showLabels: true,
  labelMode: "sections",
  reducedMotion: false,
  glowScale: 1,
});

const clip = (over: Partial<Transform> = {}): Transform => ({
  id: "t1",
  name: "Transform 1",
  start: 10,
  end: 20,
  fadeIn: 0,
  fadeOut: 1,
  combine: "replace",
  targets: { kind: "groups", ids: ["g1"] },
  ...over,
});

describe("resolveGroups", () => {
  it("without saved groups: one group per section that has parts, in the section's color, flat", () => {
    const { groups, groupOf } = resolveGroups(parts, base());
    expect(groups.map((g) => g.name)).toEqual(["Strings", "Brass"]);
    expect(groups[0].rule).toEqual(flatRule(DEFAULT_SECTION_COLORS.Strings));
    expect(groupOf).toEqual({ P1: sectionGroupId("Strings"), P2: sectionGroupId("Strings"), P3: sectionGroupId("Brass") });
  });

  it("follows a part moved to another section", () => {
    const { groupOf } = resolveGroups(parts, { ...base(), sections: { P2: "Brass" } });
    expect(groupOf.P2).toBe(sectionGroupId("Brass"));
  });

  it("with saved groups: a part whose group is gone falls back to a recreated section group", () => {
    const d = { ...base(), groups: [{ id: "g1", name: "Melody", rule: flatRule("#336699") }], groupOf: { P1: "g1", P2: "gone" } };
    const { groups, groupOf } = resolveGroups(parts, d);
    expect(groupOf.P1).toBe("g1");
    expect(groupOf.P2).toBe(sectionGroupId("Strings"));
    expect(groups.map((g) => g.name)).toEqual(["Melody", "Strings", "Brass"]);
  });

  it("finds a renamed section group by its section", () => {
    const d = { ...base(), groups: [{ id: "sec-strings", name: "Bowed", section: "Strings" as const, rule: flatRule("#336699") }], groupOf: {} };
    expect(resolveGroups(parts, d).groupOf.P1).toBe("sec-strings");
  });
});

describe("parseDisplay", () => {
  it("reads an old display unchanged and drops unknown keys", () => {
    const d = { ...base(), junk: 1 };
    const out = parseDisplay(d);
    expect(out).toEqual(base());
    expect("junk" in out).toBe(false);
  });

  it("reads groups, movement and transforms", () => {
    const d = {
      ...base(),
      groups: [{ id: "g1", name: "Melody", rule: flatRule("#336699") }],
      groupOf: { P1: "g1" },
      movement: { shake: 1.2, together: 0.5, pull: { x: 0.5, y: 0.5, strength: 0.4 } },
      transforms: [clip({ shift: { hue: 30, saturation: 0, brightness: -0.2 }, combine: "add", movement: { pull: { x: 0.5, y: 0.4, strength: 1 } }, size: 1.3 })],
    };
    const out = parseDisplay(d);
    expect(out.groups?.[0].name).toBe("Melody");
    expect(out.movement?.pull?.strength).toBe(0.4);
    expect(out.transforms?.[0].shift?.hue).toBe(30);
    expect(out.transforms?.[0].size).toBe(1.3);
  });

  it("rejects bad values with a message", () => {
    expect(() => parseDisplay({ ...base(), glowScale: 9 })).toThrow(DisplayShapeError);
    expect(() => parseDisplay({ ...base(), transforms: [clip({ end: 5 })] })).toThrow(/end must be after start/);
    const dimmerFff = { ...flatRule("#336699"), brightness: { by: "pitch", from: 0.9, to: 0.2 } };
    expect(() => parseDisplay({ ...base(), groups: [{ id: "g", name: "x", rule: dimmerFff }] })).toThrow(/from must not be above to/);
    expect(() => parseDisplay({ ...base(), groups: [{ id: "g", name: "x", rule: { ...flatRule("red"), hue: { base: "red", by: "none", spread: 0 } } }] })).toThrow(/hex/);
    expect(() => parseDisplay({ ...base(), transforms: Array.from({ length: 65 }, (_, i) => clip({ id: `t${i}` })) })).toThrow(/at most 64/);
  });

  it("an imported file keeps the extras that read and drops the ones that don't", () => {
    const good = { id: "a", name: "A", start: 0, end: 1, fadeIn: 0, fadeOut: 0, combine: "add", targets: { kind: "all" }, invert: true, layer: "l1" };
    const d = sanitizeDisplayExtras({ ...base(), movement: { shake: 1, together: 1, pull: null }, transforms: [{ nonsense: true }, good, { ...good, name: "dup" }] } as unknown as Record<string, unknown>);
    expect(d.movement).toEqual({ shake: 1, together: 1, pull: null });
    // a bad transform is dropped on its own, and so is a repeated id; the good one keeps its fields
    expect(d.transforms).toEqual([good]);
  });

  it("a transforms value that isn't a list is dropped, not passed on", () => {
    for (const bad of [{}, "x", 3]) {
      const d = sanitizeDisplayExtras({ ...base(), transforms: bad } as unknown as Record<string, unknown>);
      expect("transforms" in d).toBe(false);
    }
  });

  it("layers (ADR 0033): defaults are left out, bad values and repeated ids are refused", () => {
    const l = { id: "l1", name: "Layer 1" };
    const read = (x: object) => parseDisplay({ ...base(), layers: [x] }).layers![0];
    expect(read({ ...l, enabled: true, opacity: 1 })).toEqual(l);
    expect(read({ ...l, enabled: false, opacity: 0.25 })).toEqual({ ...l, enabled: false, opacity: 0.25 });
    expect(() => read({ ...l, opacity: 2 })).toThrow();
    expect(() => read({ ...l, enabled: "no" })).toThrow();
    expect(() => parseDisplay({ ...base(), layers: [l, l] })).toThrow(/repeated/);
    expect(() => parseDisplay({ ...base(), layers: Array.from({ length: 17 }, (_, i) => ({ id: `l${i}`, name: "L" })) })).toThrow();
  });

  it("transforms: invert and layer are kept; a draft's per-transform on/off and opacity are dropped", () => {
    const t = { id: "a", name: "A", start: 0, end: 1, fadeIn: 0, fadeOut: 0, combine: "replace", targets: { kind: "all" } };
    const read = (x: object) => parseDisplay({ ...base(), transforms: [x] }).transforms![0];
    expect(read({ ...t, invert: false })).toEqual(t);
    expect(read({ ...t, invert: true, layer: "l1", enabled: false, opacity: 0.3 })).toEqual({ ...t, invert: true, layer: "l1" });
    expect(() => parseDisplay({ ...base(), transforms: [t, t] })).toThrow(/repeated/);
  });

  it("layerStack: layers bottom to top, transforms in time order, strays on the bottom layer", async () => {
    const { layerStack } = await import("@/shared/display");
    const t = (id: string, start: number, layer?: string) => ({ id, name: id, start, end: start + 1, fadeIn: 0, fadeOut: 0, combine: "replace" as const, targets: { kind: "all" as const }, layer });
    const stack = layerStack({ layers: [{ id: "a", name: "A" }, { id: "b", name: "B" }], transforms: [t("x", 5, "b"), t("y", 1, "b"), t("z", 0, "gone"), t("w", 2)] });
    expect(stack.map((x) => [x.layer.id, x.transforms.map((y) => y.id)])).toEqual([
      ["a", ["z", "w"]],
      ["b", ["y", "x"]],
    ]);
    // no layers saved yet: one implicit layer holds them all
    expect(layerStack({ transforms: [t("x", 0)] }).map((x) => x.layer.name)).toEqual(["Layer 1"]);
    expect(layerStack({})).toEqual([]);
  });
});

describe("base colors", () => {
  it("an untouched project keeps its section colors, overrides and re-assigned sections", async () => {
    const { partColor, sectionColor } = await import("@/lib/visualizer/scene");
    const infoMap = { instruments: parts.map((p) => ({ ...p, name: p.id })) } as unknown as import("@/shared/info-map").InfoMap;
    const d = { ...base(), sectionColors: { ...DEFAULT_SECTION_COLORS, Brass: "#112233" }, colors: { P1: "#abcdef" }, sections: { P2: "Brass" as const } };
    expect(partColor(infoMap, d, "P1")).toBe("#abcdef");
    expect(partColor(infoMap, d, "P2")).toBe("#112233");
    expect(partColor(infoMap, d, "P3")).toBe("#112233");
    expect(sectionColor(d, "Strings")).toBe(DEFAULT_SECTION_COLORS.Strings);
  });

  it("with groups, a part takes its group's base and a section its own group's", async () => {
    const { partColor, sectionColor } = await import("@/lib/visualizer/scene");
    const infoMap = { instruments: parts.map((p) => ({ ...p, name: p.id })) } as unknown as import("@/shared/info-map").InfoMap;
    const d = { ...base(), groups: [{ id: "g1", name: "Melody", rule: flatRule("#336699") }, { id: "sec-brass", name: "Brass", section: "Brass" as const, rule: flatRule("#aa0000") }], groupOf: { P1: "g1" } };
    expect(partColor(infoMap, d, "P1")).toBe("#336699");
    expect(partColor(infoMap, d, "P3")).toBe("#aa0000");
    expect(sectionColor(d, "Brass")).toBe("#aa0000");
  });
});

describe("stageText (ADR 0045)", () => {
  it("round-trips switches and wording, and drops unknown keys", () => {
    const stageText = { colorKey: false, notes: false, effectsKey: true, effectsKeyTitle: "", caption: true, captionTitle: "Live", barNumber: false };
    const out = parseDisplay({ ...base(), stageText: { ...stageText, junk: 1 } });
    expect(out.stageText).toEqual(stageText);
  });

  it("refuses a wrong type, and a project file drops a bad one instead of failing", () => {
    expect(() => parseDisplay({ ...base(), stageText: { caption: "yes" } })).toThrow(/stageText.caption/);
    expect(() => parseDisplay({ ...base(), stageText: { captionTitle: "x".repeat(500) } })).toThrow(DisplayShapeError);
    expect("stageText" in sanitizeDisplayExtras({ ...base(), stageText: { caption: "yes" } })).toBe(false);
  });

  it("absent means shown", () => {
    expect(stageTextOn(base(), "caption")).toBe(true);
    expect(stageTextOn({ ...base(), stageText: { caption: false } }, "caption")).toBe(false);
  });
});
