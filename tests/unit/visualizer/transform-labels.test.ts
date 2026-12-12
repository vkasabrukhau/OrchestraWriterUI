import { describe, expect, it } from "vitest";
import { DEFAULT_TRANSFORM_LABEL, DisplayShapeError, parseDisplay, type Transform, type TransformLabel } from "@/shared/display";
import type { DisplaySettings } from "@/shared/project-file";
import { DEFAULT_SECTION_COLORS } from "@/shared/sections";
import { LABEL_BASE_WIDTH, drawTransformLabels, labelBox, labelFont, transformLabelsAt } from "@/lib/visualizer/transform-labels";

const label = (over: Partial<TransformLabel> = {}): TransformLabel => ({ ...DEFAULT_TRANSFORM_LABEL, text: "Theme returns", ...over });
const clip = (over: Partial<Transform> = {}): Transform => ({ id: "t1", name: "Transform 1", start: 10, end: 20, fadeIn: 2, fadeOut: 0, combine: "replace", targets: { kind: "all" }, label: label(), ...over });

function fakeCtx() {
  const calls: Array<{ op: string; args: unknown[]; alpha: number; font: string; fill: unknown; align: string }> = [];
  const ctx = {
    font: "",
    fillStyle: "" as unknown,
    globalAlpha: 1,
    textAlign: "left",
    textBaseline: "alphabetic",
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    moveTo: () => {},
    arcTo: () => {},
    closePath: () => {},
    measureText: (t: string) => ({ width: t.length * 10 }),
    fill() {
      calls.push({ op: "fill", args: [], alpha: this.globalAlpha, font: this.font, fill: this.fillStyle, align: this.textAlign });
    },
    fillText(...a: unknown[]) {
      calls.push({ op: "fillText", args: a, alpha: this.globalAlpha, font: this.font, fill: this.fillStyle, align: this.textAlign });
    },
  };
  return { ctx, calls };
}

describe("transformLabelsAt", () => {
  it("shows a label only while its transform is, fading in with it", () => {
    const d = { transforms: [clip()] };
    expect(transformLabelsAt(d, 9.9, false)).toEqual([]);
    expect(transformLabelsAt(d, 11, false)[0].alpha).toBeCloseTo(0.5);
    expect(transformLabelsAt(d, 15, false)[0]).toMatchObject({ transformId: "t1", alpha: 1 });
    expect(transformLabelsAt(d, 20, false)).toEqual([]);
    // reduced motion: no fade
    expect(transformLabelsAt(d, 10.1, true)[0].alpha).toBe(1);
  });

  it("skips transforms without a label, and labels on a layer that is off", () => {
    expect(transformLabelsAt({ transforms: [clip({ label: undefined })] }, 15, false)).toEqual([]);
    const off = { layers: [{ id: "L", name: "L", enabled: false }], transforms: [clip({ layer: "L" })] };
    expect(transformLabelsAt(off, 15, false)).toEqual([]);
  });
});

describe("drawTransformLabels", () => {
  it("draws each line in the label's color and font, scaled to the stage width", () => {
    const { ctx, calls } = fakeCtx();
    const l = label({ text: "Horns\nenter", size: 32, bold: true, italic: true, font: "sans", color: "#ff8800" });
    drawTransformLabels(ctx as never, [{ transformId: "t1", label: l, alpha: 0.5 }], { width: LABEL_BASE_WIDTH * 2, height: 1440 });
    const texts = calls.filter((c) => c.op === "fillText");
    expect(texts.map((c) => c.args[0])).toEqual(["Horns", "enter"]);
    expect(texts[0].fill).toBe("#ff8800");
    expect(texts[0].alpha).toBe(0.5);
    expect(texts[0].font).toMatch(/^italic 700 64\.00px /);
    // no box unless asked
    expect(calls.some((c) => c.op === "fill")).toBe(false);
  });

  it("puts a dark box behind the text when asked, and places by alignment", () => {
    const { ctx, calls } = fakeCtx();
    drawTransformLabels(ctx as never, [{ transformId: "t1", label: label({ box: true, align: "left", x: 0.1 }), alpha: 1 }], { width: 1280, height: 720 });
    expect(calls[0].op).toBe("fill");
    const box = labelBox(ctx as never, label({ box: true, align: "left", x: 0.1 }), 1280, 720);
    expect(box.x).toBeCloseTo(128);
    const right = labelBox(ctx as never, label({ align: "right", x: 0.9 }), 1280, 720);
    expect(right.x + right.w).toBeCloseTo(1152);
    const center = labelBox(ctx as never, label({ y: 0.5 }), 1280, 720);
    expect(center.y + center.h / 2).toBeCloseTo(360);
  });

  it("uses the serif family for serif labels", () => {
    expect(labelFont(label({ font: "serif" }), 1280)).toContain("Lora");
  });
});

describe("a saved label", () => {
  const base = (): DisplaySettings => ({
    visibleParts: ["P1"],
    positions: {},
    colors: {},
    sectionColors: { ...DEFAULT_SECTION_COLORS },
    sections: {},
    showLabels: true,
    labelMode: "sections",
    reducedMotion: false,
    glowScale: 1,
  });

  it("round-trips through the display reader", () => {
    const l = label({ text: "Coda", x: 0.2, y: 0.8, size: 40, bold: true, box: true, align: "left", color: "#123456" });
    const out = parseDisplay({ ...base(), transforms: [clip({ label: l })] });
    expect(out.transforms?.[0].label).toEqual(l);
  });

  it("refuses a label with no text or out-of-range values", () => {
    expect(() => parseDisplay({ ...base(), transforms: [clip({ label: label({ text: "" }) })] })).toThrow(DisplayShapeError);
    expect(() => parseDisplay({ ...base(), transforms: [clip({ label: label({ size: 500 }) })] })).toThrow(/size/);
    expect(() => parseDisplay({ ...base(), transforms: [clip({ label: { ...label(), align: "justify" as never } })] })).toThrow(/align/);
  });
});
