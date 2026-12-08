import { describe, expect, it } from "vitest";
import type { InfoMap, Instrument, Note } from "@/shared/info-map";
import { flatRule, parseDisplay, resolveGroups, type ColorRule, type Transform, type TransformLayer } from "@/shared/display";
import { defaultDisplay } from "@/lib/store/display-defaults";
import { composeFrame, displayLayer, envelope, F, FIELDS, GlowTrack, hexToLch, lchToRgb, NEUTRAL_DRIVE, prepareEvents, ruleStrip, seatFor } from "@/lib/visualizer/glow";
import { hexToRgb01, rgbToLch } from "@/lib/visualizer/glow/color-rule";
import type { DisplaySettings } from "@/shared/project-file";

function note(time: number, duration: number, pitch: number, extra: Partial<Note> = {}): Note {
  return { time, duration, pitch, dynamics: "mf", styleMarking: null, measure: 1, ...extra };
}
const inst = (id: string, section: Instrument["section"], notes: Note[]): Instrument => ({ id, name: id, shortName: id, section, notes });
const map = (instruments: Instrument[]): InfoMap => ({ instruments, measures: [{ number: 1, startTime: 0, duration: 20 }], duration: 20, tempo: 120, timeSignature: "4/4", warnings: [] });

const infoMap = map([
  inst("low", "Strings", [note(0, 10, 40, { dynamics: "pp" })]),
  inst("high", "Strings", [note(0, 10, 84, { dynamics: "ff" })]),
  inst("tpt", "Brass", [note(0, 10, 67)]),
]);
const events = prepareEvents(infoMap, null);
const track = new GlowTrack(events, NEUTRAL_DRIVE);

const frame = (display: DisplaySettings, time = 5, extra: Partial<Parameters<typeof composeFrame>[4]> = {}) =>
  composeFrame(events, NEUTRAL_DRIVE, track, displayLayer(infoMap, display), { time, reducedMotion: false, ...extra });
const orb = (c: ReturnType<typeof frame>, id: string) => c.frame.orbs.find((o) => o.id === id)!;

const withGroups = (d: DisplaySettings, rule: (base: string) => ColorRule): DisplaySettings => {
  const { groups, groupOf } = resolveGroups(infoMap.instruments, d);
  return { ...d, groups: groups.map((g) => ({ ...g, rule: rule(g.rule.hue.base) })), groupOf };
};

describe("color rules in the renderer", () => {
  it("saved default groups draw exactly what no groups draw (the untouched path)", () => {
    const d = defaultDisplay(infoMap);
    const plain = frame(d);
    const saved = frame(withGroups(d, (b) => flatRule(b)));
    expect(saved.frame).toEqual(plain.frame);
    expect(plain.remapped.size).toBe(0);
  });

  it("hue by pitch spreads a group from low to high across the group's range", () => {
    const d = withGroups(defaultDisplay(infoMap), (b) => ({ ...flatRule(b), hue: { base: b, by: "pitch", spread: 40 } }));
    const c = frame(d);
    const base = hexToLch(d.groups![0].rule.hue.base)[2];
    const hue = (id: string) => rgbToLch(orb(c, id).color)[2];
    const diff = (a: number, b: number) => ((a - b + 540) % 360) - 180;
    expect(diff(hue("low"), base)).toBeLessThan(-30);
    expect(diff(hue("high"), base)).toBeGreaterThan(30);
    expect(c.colors.get("low")).toEqual(orb(c, "low").color);
  });

  it("fixed brightness evens out pp and ff, but a part that isn't playing stays at rest", () => {
    const d = withGroups(defaultDisplay(infoMap), (b) => ({ ...flatRule(b), brightness: { by: "none", from: 0.7, to: 0.7 } }));
    const playing = frame(d, 5);
    expect(orb(playing, "low").opacity).toBeCloseTo(orb(playing, "high").opacity, 2);
    expect(playing.remapped.has("low")).toBe(true);
    const plain = frame(defaultDisplay(infoMap), 5);
    expect(orb(plain, "low").opacity).toBeLessThan(orb(plain, "high").opacity - 0.2);
    const silent = frame(d, 15);
    expect(orb(silent, "low").opacity).toBeCloseTo(0.1, 2);
  });

  it("the preview strip runs from one end of the spread to the other", () => {
    const strip = ruleStrip({ ...flatRule("#e2b04c"), hue: { base: "#e2b04c", by: "pitch", spread: 30 } }, "#e2b04c", 3);
    expect(strip[1]).toBe("#e2b04c");
    expect(strip[0]).not.toBe(strip[2]);
  });

  it("OKLCH round-trips a hex color", () => {
    const rgb = hexToRgb01("#5cba9a");
    const back = lchToRgb(rgbToLch(rgb));
    back.forEach((v, i) => expect(v).toBeCloseTo(rgb[i], 6));
  });
});

const clip = (over: Partial<Transform>): Transform => ({ id: "t", name: "T", start: 2, end: 8, fadeIn: 1, fadeOut: 1, combine: "replace", targets: { kind: "all" }, ...over });

describe("transforms", () => {
  it("envelope: 0 outside, ramps over the fades, a step under reduced motion", () => {
    const t = clip({});
    expect(envelope(t, 1.9, false)).toBe(0);
    expect(envelope(t, 2.5, false)).toBeCloseTo(0.5);
    expect(envelope(t, 5, false)).toBe(1);
    expect(envelope(t, 7.5, false)).toBeCloseTo(0.5);
    expect(envelope(t, 8, false)).toBe(0);
    expect(envelope(t, 2.1, true)).toBe(1);
  });

  it("replace sets a color for its targets during the clip, by score time", () => {
    const d = { ...defaultDisplay(infoMap), transforms: [clip({ targets: { kind: "parts", ids: ["tpt"] }, rule: { hue: { base: "#2040ff", by: "none", spread: 0 } } })] };
    const inside = frame(d, 5);
    expect(rgbToLch(orb(inside, "tpt").color)[2]).toBeCloseTo(hexToLch("#2040ff")[2], 0);
    expect(orb(inside, "low").color).toEqual(orb(frame(defaultDisplay(infoMap), 5), "low").color);
    // the same transport time, a score time outside the clip: no change
    const outside = frame(d, 5, { scoreTime: 12 });
    expect(orb(outside, "tpt").color).toEqual(orb(frame(defaultDisplay(infoMap), 5), "tpt").color);
  });

  it("add shifts the hue on top of what's below", () => {
    const d = { ...defaultDisplay(infoMap), transforms: [clip({ combine: "add", shift: { hue: 60, saturation: 0, brightness: 0 } })] };
    const c = frame(d, 5);
    const before = rgbToLch(orb(frame(defaultDisplay(infoMap), 5), "tpt").color)[2];
    const diff = ((rgbToLch(orb(c, "tpt").color)[2] - before + 540) % 360) - 180;
    // sRGB clipping can bend a strong shift by a few degrees
    expect(Math.abs(diff - 60)).toBeLessThan(4);
  });

  it("size multiplies the glow while the clip is on", () => {
    const d = { ...defaultDisplay(infoMap), transforms: [clip({ combine: "add", size: 2 })] };
    expect(orb(frame(d, 5), "tpt").radius).toBeCloseTo(orb(frame(defaultDisplay(infoMap), 5), "tpt").radius * 2, 6);
  });
});

describe("transforms as layers (ADR 0032)", () => {
  const red = { hue: { base: "#ff0000", by: "none" as const, spread: 0 } };
  const blue = { hue: { base: "#0000ff", by: "none" as const, spread: 0 } };
  const hueOf = (c: ReturnType<typeof frame>, id: string) => rgbToLch(orb(c, id).color)[2];
  const near = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180) < 6;
  const red0 = rgbToLch(hexToRgb01("#ff0000"))[2];
  const blue0 = rgbToLch(hexToRgb01("#0000ff"))[2];
  const steady = { fadeIn: 0, fadeOut: 0 };

  const L = (id: string, extra: Partial<TransformLayer> = {}): TransformLayer => ({ id, name: id, ...extra });

  it("the higher layer wins, whatever its start time (ADR 0033)", () => {
    const d = defaultDisplay(infoMap);
    // the top transform starts first: by start time it would be under; on the higher layer it's on top
    const top = clip({ id: "top", start: 1, end: 9, rule: blue, ...steady, layer: "b" });
    const bottom = clip({ id: "bottom", start: 2, end: 8, rule: red, ...steady, layer: "a" });
    expect(near(hueOf(frame({ ...d, layers: [L("a"), L("b")], transforms: [top, bottom] }), "tpt"), blue0)).toBe(true);
    expect(near(hueOf(frame({ ...d, layers: [L("b"), L("a")], transforms: [top, bottom] }), "tpt"), red0)).toBe(true);
  });

  it("a draft from before layers: its transforms sit on one layer, in time order", () => {
    const d = defaultDisplay(infoMap);
    const early = clip({ id: "early", start: 1, end: 9, rule: blue, ...steady });
    const late = clip({ id: "late", start: 2, end: 8, rule: red, ...steady });
    expect(near(hueOf(frame({ ...d, transforms: [late, early] }), "tpt"), red0)).toBe(true);
  });

  it("one layer holds several transforms, each over its own bars", () => {
    const d = { ...defaultDisplay(infoMap), layers: [L("a")] };
    const ts = [clip({ id: "x", start: 0, end: 4, rule: blue, ...steady, layer: "a" }), clip({ id: "y", start: 4, end: 9, rule: red, ...steady, layer: "a" })];
    expect(near(hueOf(frame({ ...d, transforms: ts }, 2), "tpt"), blue0)).toBe(true);
    expect(near(hueOf(frame({ ...d, transforms: ts }, 6), "tpt"), red0)).toBe(true);
  });

  it("a layer that is off, or at 0 %, draws exactly what no layer draws", () => {
    const d = defaultDisplay(infoMap);
    const none = frame(d);
    const t = clip({ rule: red, layer: "a" });
    expect(frame({ ...d, layers: [L("a", { enabled: false })], transforms: [t] }).frame).toEqual(none.frame);
    expect(frame({ ...d, layers: [L("a", { opacity: 0 })], transforms: [t] }).frame).toEqual(none.frame);
    // and the renderer's untouched path comes back
    expect(displayLayer(infoMap, { ...d, layers: [L("a", { enabled: false })], transforms: [t] }).rules?.plain ?? true).toBe(true);
  });

  it("a layer's opacity mixes in part of its transforms' change", () => {
    const d = defaultDisplay(infoMap);
    const t = clip({ size: 2, ...steady, layer: "a" });
    const full = frame({ ...d, layers: [L("a")], transforms: [t] });
    const half = frame({ ...d, layers: [L("a", { opacity: 0.5 })], transforms: [t] });
    const none = frame(d);
    const r = (c: ReturnType<typeof frame>) => orb(c, "tpt").radius;
    expect(r(half)).toBeGreaterThan(r(none));
    expect(r(half)).toBeLessThan(r(full));
  });

  it("invert touches everyone except the targets; Add on a higher layer stacks on the one below", () => {
    const d = defaultDisplay(infoMap);
    // (blue: the brass default is itself near red)
    const inv = frame({ ...d, transforms: [clip({ rule: blue, targets: { kind: "parts", ids: ["tpt"] }, invert: true, ...steady })] });
    expect(near(hueOf(inv, "low"), blue0)).toBe(true);
    expect(near(hueOf(inv, "tpt"), blue0)).toBe(false);
    const stacked = frame({
      ...d,
      layers: [L("a"), L("b")],
      transforms: [clip({ rule: red, ...steady, layer: "a" }), clip({ id: "t2", combine: "add", shift: { hue: 40, saturation: 0, brightness: 0 }, ...steady, layer: "b" })],
    });
    expect(near(hueOf(stacked, "tpt"), red0)).toBe(false);
  });

  it("16 layers of 4 transforms on 64 parts compose a frame quickly", () => {
    const many = map(Array.from({ length: 64 }, (_, i) => inst(`p${i}`, "Strings", [note(0, 10, 40 + (i % 40))])));
    const ev = prepareEvents(many, null);
    const tr = new GlowTrack(ev, NEUTRAL_DRIVE);
    const layers = Array.from({ length: 16 }, (_, i) => L(`l${i}`));
    const ts = Array.from({ length: 64 }, (_, i) => clip({ id: `t${i}`, start: (i % 4) * 5, end: (i % 4) * 5 + 5, layer: `l${i >> 2}`, combine: i % 2 ? "add" : "replace", shift: { hue: 5, saturation: 0, brightness: 0 }, rule: red }));
    const layer = displayLayer(many, { ...defaultDisplay(many), layers, transforms: ts });
    composeFrame(ev, NEUTRAL_DRIVE, tr, layer, { time: 5, reducedMotion: false });
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) composeFrame(ev, NEUTRAL_DRIVE, tr, layer, { time: 5 + i / 60, reducedMotion: false });
    // a 60 fps frame is 16.7 ms; composing must be a small part of it
    expect((performance.now() - t0) / 20).toBeLessThan(8);
  });
});

describe("labels follow the glow (ADR 0032)", () => {
  it("a part's label takes its glow's color this frame; a mixed label stays neutral", async () => {
    const { labelColor } = await import("@/lib/visualizer/labels");
    const { MIXED_COLOR } = await import("@/lib/visualizer/scene");
    const d = withGroups(defaultDisplay(infoMap), (b) => ({ ...flatRule(b), hue: { base: b, by: "pitch", spread: 40 } }));
    const c = frame(d);
    const low = labelColor(infoMap, d, ["low"], c.colors);
    const high = labelColor(infoMap, d, ["high"], c.colors);
    expect(low).not.toBe(high);
    const rgb = hexToRgb01(low);
    orb(c, "low").color.forEach((v, i) => expect(rgb[i]).toBeCloseTo(v, 1));
    // strings share a base: their label averages them; strings + brass don't: neutral
    expect(labelColor(infoMap, d, ["low", "high"], c.colors)).not.toBe(MIXED_COLOR);
    expect(labelColor(infoMap, d, ["low", "tpt"], c.colors)).toBe(MIXED_COLOR);
  });
});

describe("pull toward a point: a drift, like the library's harmony links (ADR 0033)", () => {
  const point = { x: 0.5, y: 0.3, strength: 1 };
  const ampAt = (t: number, id: string) => {
    const p = events.parts.findIndex((x) => x.id === id);
    return Math.min(1, Math.max(0, track.sample(t).parts[p * FIELDS + F.amp]));
  };

  it("drifts a part toward the point as strongly as it sounds, at most 60 %; a drag inverts it exactly", () => {
    const d0 = defaultDisplay(infoMap);
    const d = { ...d0, reducedMotion: true, movement: { shake: 1, together: 1, pull: point } };
    const c = frame(d, 5, { reducedMotion: true });
    const seat = d.positions.tpt;
    const pull = c.pulls.get("tpt")!;
    const k = 0.6 * ampAt(5, "tpt");
    expect(k).toBeGreaterThan(0.1);
    expect(pull.a).toBeCloseTo(1 - k, 5);
    const drawn = { x: pull.a * seat.x + pull.bx, y: pull.a * seat.y + pull.by };
    expect(drawn.x).toBeCloseTo(seat.x + k * (point.x - seat.x), 5);
    expect(drawn.y).toBeCloseTo(seat.y + k * (point.y - seat.y), 5);
    const back = seatFor(drawn, pull.a, pull.bx, pull.by);
    expect(back.x).toBeCloseTo(seat.x, 9);
    expect(back.y).toBeCloseTo(seat.y, 9);
    expect(c.rendered.find((x) => x.id === "tpt")!.x).toBeCloseTo(drawn.x, 5);
  });

  it("a louder part goes further; a silent one stays on its seat", () => {
    const d = { ...defaultDisplay(infoMap), reducedMotion: true, movement: { shake: 1, together: 1, pull: point } };
    const pp = frame(d, 5, { reducedMotion: true }).pulls.get("low")!;
    const ff = frame(d, 5, { reducedMotion: true }).pulls.get("high")!;
    expect(1 - ff.a).toBeGreaterThan(1 - pp.a);
    const later = frame(d, 19, { reducedMotion: true }).pulls.get("tpt");
    expect(later ? 1 - later.a : 0).toBeLessThan(0.01);
  });

  it("the halo trails the core as the drift starts", () => {
    const d = { ...defaultDisplay(infoMap), movement: { shake: 0, together: 1, pull: point } };
    const o = orb(frame(d, 0.4), "tpt");
    const seat = displayLayer(infoMap, d).base[events.parts.findIndex((x) => x.id === "tpt")];
    const dist = (a: readonly number[]) => Math.hypot(a[0] - seat[0], a[1] - seat[1]);
    expect(dist(o.center)).toBeGreaterThan(dist(o.halo) + 1);
  });

  it("only moves its targets, and a transform's pull fades with the clip", () => {
    const d = { ...defaultDisplay(infoMap), movement: { shake: 1, together: 1, pull: point, pullTargets: { kind: "sections" as const, ids: ["Brass" as const] } } };
    const c = frame(d, 5);
    expect(c.pulls.has("tpt")).toBe(true);
    expect(c.pulls.has("low")).toBe(false);
    const t = { ...defaultDisplay(infoMap), transforms: [clip({ combine: "add", movement: { pull: point } })] };
    expect(frame(t, 2.5).pulls.get("tpt")!.a).toBeCloseTo(1 - 0.6 * 0.5 * ampAt(2.5, "tpt"), 5);
    expect(frame(t, 9).pulls.has("tpt")).toBe(false);
  });
});


describe("hue range by its two ends (ADR 0034)", () => {
  it("the hue goes from the low end to the high end; lightness and chroma stay the part's (brightness = dynamic)", async () => {
    const { hueFromEnds, ruleLch, hexToLch, hueEnds, hueDistance } = await import("@/lib/visualizer/glow/color-rule");
    const hue = hueFromEnds({ base: "#c0a040", by: "pitch", spread: 0 }, "#1f3b8c", "#e8c547");
    const rule = { ...flatRule("#c0a040"), hue };
    const own = hexToLch(hue.base);
    const at = (t: number) => ruleLch(rule, own, { pitch: t, instrument: 0.5, dynamic: 0.5 });
    expect(Math.abs(hueDistance(at(0)[2], hexToLch("#1f3b8c")[2]))).toBeLessThan(0.01);
    expect(Math.abs(hueDistance(at(1)[2], hexToLch("#e8c547")[2]))).toBeLessThan(0.01);
    for (const t of [0, 0.5, 1]) {
      expect(at(t)[0]).toBeCloseTo(own[0], 6);
      expect(at(t)[1]).toBeCloseTo(own[1], 6);
    }
    // a darker tint in the same group stays darker
    const tint: [number, number, number] = [own[0] - 0.2, own[1], own[2]];
    expect(ruleLch(rule, tint, { pitch: 0.3, instrument: 0.5, dynamic: 0.5 })[0]).toBeCloseTo(own[0] - 0.2, 6);
    expect(hueEnds(hue)).toEqual(["#1f3b8c", "#e8c547"]);
    expect(hexToLch(hue.base)[0]).toBeCloseTo(hexToLch("#c0a040")[0], 2);
  });

  it("a gray, black or white end takes the other end's hue", async () => {
    const { hueFromEnds, ruleLch, hexToLch, hueDistance } = await import("@/lib/visualizer/glow/color-rule");
    const hue = hueFromEnds({ base: "#5cc8d6", by: "pitch", spread: 0 }, "#000000", "#5cc8d6");
    expect(hue.spread).toBeLessThan(1);
    const h = ruleLch({ ...flatRule("#5cc8d6"), hue }, hexToLch(hue.base), { pitch: 0.2, instrument: 0.5, dynamic: 0.5 })[2];
    expect(Math.abs(hueDistance(h, hexToLch("#5cc8d6")[2]))).toBeLessThan(1);
  });

  it("a range that changes color is in the legend", async () => {
    const { hueFromEnds } = await import("@/lib/visualizer/glow/color-rule");
    expect(hueFromEnds({ base: "#888888", by: "pitch", spread: 0 }, "#1f3b8c", "#7b3fb0").spread).toBeGreaterThan(10);
  });

  it("the long way round goes through the other hues", async () => {
    const { hueFromEnds, ruleLch, hexToLch, hueDistance } = await import("@/lib/visualizer/glow/color-rule");
    const short = hueFromEnds({ base: "#888888", by: "pitch", spread: 0 }, "#d04040", "#d0a040");
    const long = hueFromEnds(short, "#d04040", "#d0a040", true);
    const mid = (h: typeof short) => ruleLch({ ...flatRule("#888888"), hue: h }, hexToLch(h.base), { pitch: 0.5, instrument: 0.5, dynamic: 0.5 })[2];
    expect(Math.abs(hueDistance(mid(short), mid(long)))).toBeGreaterThan(150);
    expect(long.spread).toBeGreaterThan(short.spread);
  });

  it("a part's own color turns the whole range", async () => {
    const { hueFromEnds, ruleLch, hexToLch, hueDistance } = await import("@/lib/visualizer/glow/color-rule");
    const hue = hueFromEnds({ base: "#888888", by: "pitch", spread: 0 }, "#1f3b8c", "#7b3fb0");
    const rule = { ...flatRule("#888888"), hue };
    const own = hexToLch(hue.base);
    const turned: [number, number, number] = [own[0], own[1], (own[2] + 40) % 360];
    const d = { pitch: 0.2, instrument: 0.5, dynamic: 0.5 };
    expect(hueDistance(ruleLch(rule, own, d)[2], ruleLch(rule, turned, d)[2])).toBeCloseTo(40, 3);
  });

  it("the reader keeps ends only as a pair", () => {
    const g = (hue: object) => ({ visibleParts: [], positions: {}, colors: {}, sectionColors: {}, sections: {}, showLabels: true, labelMode: "sections", reducedMotion: false, glowScale: 1, groups: [{ id: "g", name: "G", rule: { ...flatRule("#aa3344"), hue } }] });
    expect(parseDisplay(g({ base: "#aa3344", by: "pitch", spread: 20, low: "#112233", high: "#445566", long: true })).groups![0].rule.hue).toMatchObject({ low: "#112233", high: "#445566", long: true });
    expect(() => parseDisplay(g({ base: "#aa3344", by: "pitch", spread: 20, low: "#112233" }))).toThrow();
  });
});
