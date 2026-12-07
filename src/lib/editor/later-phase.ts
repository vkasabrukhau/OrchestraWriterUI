/**
 * Later-phase controls (ADR 0001) that ADR 0027 laid out disabled: hue,
 * brightness and saturation mappings, movement, effects, and the Timeline's
 * transform and effect clips. ADR 0029 hides them so the editor shows only
 * what can be changed; their code stays. Turning one on needs its own ADR and
 * a STATE.md change on `main`.
 */
export const SHOW_LATER_PHASE = false;
