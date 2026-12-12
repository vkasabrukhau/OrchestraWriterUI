/**
 * Evaluation on a real orchestral score: the themes listed in
 * fixtures/motifs/tchaikovsky-6-mvt1.json must be found where the score's form
 * puts them. Skipped when the temporary sample score has been removed
 * (fixtures/sample/README.md).
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { InfoMap } from "@/shared/info-map";
import { buildSegments, discoverMotifs, findSimilar, type Motif, type MotifSelection } from "@/shared/motifs";
import { parseMusicXml } from "@/shared/score";

const root = fileURLToPath(new URL("../../../", import.meta.url));

interface Statement {
  part?: string;
  bar: number;
}
interface Expected {
  score: string;
  themes: Array<{ name: string; statements: Statement[] }>;
  query: { selection: MotifSelection; threshold: number; statements: Statement[] };
}

const expected = JSON.parse(readFileSync(root + "fixtures/motifs/tchaikovsky-6-mvt1.json", "utf8")) as Expected;
const scorePath = root + expected.score;

function load(): InfoMap {
  const out = parseMusicXml({ bytes: new Uint8Array(readFileSync(scorePath)), filename: "tchaikovsky-6-mvt1.mxl" });
  if (!out.ok) throw new Error(out.error);
  return out.infoMap;
}

const covers = (m: Motif, s: Statement) =>
  m.occurrences.some((o) => o.startMeasure === s.bar && (s.part === undefined || o.partId === s.part));

describe.skipIf(!existsSync(scorePath))("motifs on Tchaikovsky 6, first movement", () => {
  const infoMap = load();
  const segments = buildSegments(infoMap);

  it("discovers each listed theme with every listed statement", () => {
    const t0 = performance.now();
    const motifs = discoverMotifs(infoMap, {}, { segments });
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(2000);
    for (const theme of expected.themes) {
      const hit = motifs.find((m) => covers(m, theme.statements[0]));
      expect(hit, `${theme.name} not suggested`).toBeDefined();
      const missing = theme.statements.filter((s) => !covers(hit!, s));
      expect(missing, `${theme.name}: missing statements`).toEqual([]);
    }
  });

  it("keeps suggestions few and specific", () => {
    const motifs = discoverMotifs(infoMap, {}, { segments });
    expect(motifs.length).toBeLessThanOrEqual(8);
    // a theme that matched everywhere would be useless on the stage
    for (const theme of expected.themes) {
      const hit = motifs.find((m) => covers(m, theme.statements[0]))!;
      expect(new Set(hit.occurrences.map((o) => o.statementId)).size).toBeLessThan(40);
    }
  });

  it("finds the opening cell where the Allegro theme grows out of it", () => {
    const { selection, threshold, statements } = expected.query;
    const motif = findSimilar(infoMap, selection, threshold, segments)!;
    expect(motif.tokens.map((t) => t.interval)).toEqual([2, 1, -1]);
    expect(statements.filter((s) => !covers(motif, s))).toEqual([]);
  });
});
