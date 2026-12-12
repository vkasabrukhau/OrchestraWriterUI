import type { Instrument } from "@/shared/info-map";
import type { PartPosition } from "@/shared/project-file";
import type { ArrangementPresetId } from "@/shared/arrangement";
import { SECTION_ORDER, type Section } from "@/shared/sections";
import { defaultPositions, fitToStage, polarToStage } from "./seating";

/**
 * Seating templates for Customize's Arrangement step (ADR 0027). Each one
 * places the score's real parts; nothing is invented or dropped. Positions
 * are on the 0–1 stage with the conductor at bottom center, like
 * `defaultPositions` (which is the "symphony" template), and always end up
 * inside STAGE_SAFE.
 */

type Sections = Record<string, Section> | undefined;
type Seats = Record<string, PartPosition>;

const sectionOf = (inst: Instrument, sections: Sections): Section => sections?.[inst.id] ?? inst.section;

/** Parts in seating order: by section, then score order. */
function bySection(instruments: Instrument[], sections: Sections): Instrument[] {
  return SECTION_ORDER.flatMap((s) => instruments.filter((i) => sectionOf(i, sections) === s));
}

/** Rows of parts on concentric arcs around the conductor, front row first. */
function arcRows(rows: Instrument[][], { r0, step, span }: { r0: number; step: number; span: number }): Seats {
  const out: Seats = {};
  rows
    .filter((row) => row.length > 0)
    .forEach((row, k) => {
      const r = r0 + k * step;
      // fewer parts → a narrower arc, so a small row doesn't spread edge to edge
      const half = Math.min(span, 0.22 + row.length * 0.12);
      row.forEach((inst, i) => {
        const t = row.length === 1 ? 0.5 : i / (row.length - 1);
        out[inst.id] = polarToStage(r, -half + 2 * half * t);
      });
    });
  return out;
}

/** Split a list into rows of at most `n`. */
function chunk<T>(list: T[], n: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < list.length; i += n) rows.push(list.slice(i, i + n));
  return rows;
}

const WIND_ROWS: RegExp[] = [
  /flute|piccolo|oboe|english horn|cor anglais/i,
  /clarinet|bassoon|sax/i,
  /horn|trumpet|cornet|flugel/i,
  /trombone|euphonium|baritone|tuba/i,
];

/** Concert-band seating: flutes and oboes in front, clarinets, then brass, percussion at the back. */
function windSymphony(instruments: Instrument[], sections: Sections): Seats {
  const rows: Instrument[][] = WIND_ROWS.map(() => []);
  const back: Instrument[] = [];
  for (const inst of bySection(instruments, sections)) {
    const k = WIND_ROWS.findIndex((re) => re.test(inst.name));
    // horns come up as "horn" but English horn is matched by row 0 first
    if (k >= 0 && sectionOf(inst, sections) !== "Percussion") rows[k].push(inst);
    else back.push(inst);
  }
  return arcRows([...rows, back], { r0: 0.24, step: 0.12, span: 1.25 });
}

const TEMPLATES: Record<Exclude<ArrangementPresetId, "original">, (instruments: Instrument[], sections: Sections) => Seats> = {
  symphony: (inst, sec) => defaultPositions(inst, sec),
  // the symphony plan drawn in closer to the conductor
  "chamber-orchestra": (inst, sec) => {
    const seats = defaultPositions(inst, sec);
    const out: Seats = {};
    for (const [id, p] of Object.entries(seats)) out[id] = { x: 0.5 + (p.x - 0.5) * 0.82, y: 0.93 - (0.93 - p.y) * 0.85 };
    return out;
  },
  // strings on two arcs in front, anything else in a row behind them
  "string-orchestra": (inst, sec) => {
    const ordered = bySection(inst, sec);
    const strings = ordered.filter((i) => sectionOf(i, sec) === "Strings");
    const rest = ordered.filter((i) => sectionOf(i, sec) !== "Strings");
    const half = Math.ceil(strings.length / 2);
    return arcRows([strings.slice(0, half), strings.slice(half), rest], { r0: 0.3, step: 0.14, span: 1.25 });
  },
  // one semicircle facing the audience
  "chamber-group": (inst, sec) => arcRows([bySection(inst, sec)], { r0: 0.34, step: 0, span: 1.1 }),
  // a front row, then a second when there are many
  "small-ensemble": (inst, sec) => arcRows(chunk(bySection(inst, sec), 6), { r0: 0.3, step: 0.16, span: 1.2 }),
  "wind-symphony": windSymphony,
  "brass-ensemble": (inst, sec) => arcRows(chunk(bySection(inst, sec), 7), { r0: 0.32, step: 0.16, span: 1.15 }),
  // a grid of stations across the stage
  "percussion-ensemble": (inst, sec) => {
    const ordered = bySection(inst, sec);
    const cols = Math.min(5, Math.max(1, ordered.length));
    const rows = Math.ceil(ordered.length / cols);
    const out: Seats = {};
    ordered.forEach((p, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      out[p.id] = { x: (c + 1) / (cols + 1), y: 0.75 - (rows === 1 ? 0.2 : (r / (rows - 1)) * 0.45) };
    });
    return out;
  },
};

/**
 * Positions for a preset. "original" returns `original` (the positions
 * Arrangement opened with); parts a template leaves out keep their current
 * seat.
 */
export function arrangementPositions(
  preset: ArrangementPresetId,
  instruments: Instrument[],
  sections: Sections,
  original: Seats,
): Seats {
  if (preset === "original") return { ...original };
  // each template is drawn on the conductor's arcs, then fitted into STAGE_SAFE as a whole
  return { ...original, ...fitToStage(TEMPLATES[preset](instruments, sections)) };
}

/** A suggested preset from the sections present and the number of parts. */
export function detectArrangement(instruments: Instrument[], sections?: Sections): Exclude<ArrangementPresetId, "original"> {
  const n = instruments.length;
  const count: Record<Section, number> = { Strings: 0, Woodwinds: 0, Brass: 0, Percussion: 0, Other: 0 };
  for (const inst of instruments) count[sectionOf(inst, sections)]++;
  if (n === 0) return "symphony";
  if (count.Percussion === n) return "percussion-ensemble";
  if (count.Brass > 0 && count.Brass + count.Percussion === n && count.Percussion <= 1) return "brass-ensemble";
  if (count.Strings === n) return n <= 5 ? "chamber-group" : "string-orchestra";
  if (count.Strings === 0) return n >= 8 && count.Woodwinds > 0 && count.Brass > 0 ? "wind-symphony" : "small-ensemble";
  if (n <= 5) return "chamber-group";
  if (n <= 9) return "small-ensemble";
  if (count.Brass <= 3 && n <= 20) return "chamber-orchestra";
  return "symphony";
}
