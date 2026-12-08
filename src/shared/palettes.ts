/**
 * Color palettes (ADR 0034): a name and 2–12 colors, offered as quick picks
 * beside every color picker in Customize and applied to the color groups in
 * one step. The built-in ones are here; a user's own live in their account
 * preferences (`Preferences.palettes`). Each is tuned to stay distinct on
 * the dark stage.
 */
export interface Palette {
  id: string;
  name: string;
  colors: string[];
}

export const MAX_PALETTES = 24;
export const MAX_PALETTE_COLORS = 12;
export const MIN_PALETTE_COLORS = 1;

export const PRESET_PALETTES: readonly Palette[] = [
  { id: "preset-concert", name: "Concert", colors: ["#e2b04c", "#5cba9a", "#e8705e", "#9298e0", "#c98bc9", "#6fb3d9", "#d9d26f", "#e89a5e"] },
  { id: "preset-warm", name: "Warm", colors: ["#f2c14e", "#f08a4b", "#e5604a", "#d94f70", "#c44b8f", "#f6d68a", "#e8a87c", "#b5525c"] },
  { id: "preset-cool", name: "Cool", colors: ["#5cc8d6", "#4fa3e0", "#6b7fe3", "#8f6fe0", "#5fd0a8", "#9bd3f0", "#7a9cc6", "#b39ddb"] },
  { id: "preset-pastel", name: "Pastel", colors: ["#f4d6a0", "#b8e0c8", "#f5b5a8", "#c3c7f2", "#e8c3e8", "#a8d8ea", "#f2e6a7", "#d7c4a8"] },
  { id: "preset-vivid", name: "Vivid", colors: ["#ffcc33", "#33d9a6", "#ff5c5c", "#7a7cff", "#ff66cc", "#33bbff", "#b3e64d", "#ff9933"] },
];

export const DEFAULT_PALETTE_ID = PRESET_PALETTES[0].id;

const HEX = /^#[0-9a-f]{6}$/;

/** A user's palettes from storage or a request: bad ones are dropped, not fatal (strict = throw instead). */
export function readPalettes(v: unknown, strict = false): Palette[] {
  const bad = (msg: string): null => {
    if (strict) throw new Error(msg);
    return null;
  };
  if (!Array.isArray(v)) return bad("palettes must be a list") ?? [];
  if (v.length > MAX_PALETTES) bad(`palettes: at most ${MAX_PALETTES}`);
  const ids = new Set<string>();
  const out: Palette[] = [];
  for (const [i, p] of v.slice(0, MAX_PALETTES).entries()) {
    if (!p || typeof p !== "object") {
      bad(`palettes[${i}] must be an object`);
      continue;
    }
    const { id, name, colors } = p as Record<string, unknown>;
    if (typeof id !== "string" || !id || id.length > 120 || id.startsWith("preset-") || ids.has(id)) {
      bad(`palettes[${i}].id must be a new id`);
      continue;
    }
    if (typeof name !== "string" || !name.trim() || Array.from(name).length > 60) {
      bad(`palettes[${i}].name must be 1–60 characters`);
      continue;
    }
    if (!Array.isArray(colors) || colors.length < MIN_PALETTE_COLORS || colors.length > MAX_PALETTE_COLORS || !colors.every((c) => typeof c === "string" && HEX.test(c.toLowerCase()))) {
      bad(`palettes[${i}].colors must be ${MIN_PALETTE_COLORS}–${MAX_PALETTE_COLORS} colors like #a1b2c3`);
      continue;
    }
    ids.add(id);
    out.push({ id, name: name.trim(), colors: colors.map((c: string) => c.toLowerCase()) });
  }
  return out;
}

/** Every palette a user can pick: the built-in ones, then their own. */
export function allPalettes(mine: readonly Palette[]): Palette[] {
  return [...PRESET_PALETTES, ...mine];
}
