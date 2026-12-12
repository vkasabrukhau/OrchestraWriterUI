/** Escape a string for use inside a RegExp. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * "`prefix` N" with the lowest N (from 1) that no existing name uses. Names
 * match case-insensitively and ignore surrounding spaces, so after "Group 2"
 * is deleted the next new group is "Group 2" again, and a new one never
 * repeats a name that is still there.
 */
export function nextFreeName(prefix: string, existingNames: Iterable<string>): string {
  const re = new RegExp(`^${escapeRegExp(prefix.trim())} (\\d+)$`, "i");
  const used = new Set<number>();
  for (const name of existingNames) {
    const m = re.exec(name.trim());
    if (m) used.add(Number(m[1]));
  }
  let n = 1;
  while (used.has(n)) n++;
  return `${prefix.trim()} ${n}`;
}

/** Same name for people: trimmed, case-insensitive. */
export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
