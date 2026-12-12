/**
 * Later-phase controls (ADR 0001) that ADR 0027 laid out disabled: hue,
 * brightness and saturation mappings, movement, and the Timeline's transform
 * clips. Effects left this list when they moved into scope (ADR 0039). ADR 0029 hides them so the editor shows only
 * what can be changed; their code stays. Turning one on needs its own ADR and
 * a STATE.md change on `main`.
 */
export const SHOW_LATER_PHASE = false;
