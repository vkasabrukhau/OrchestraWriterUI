"use client";

import { nextFreeName, sameName } from "@/lib/utils/names";
import { DEFAULT_MOVEMENT, FIRST_LAYER, MAX_GROUPS, MAX_LAYERS, MAX_TRANSFORMS, flatRule, layerFree, layerOf, resolveGroups, type ColorRule, type Movement, type Target, type Transform, type TransformLayer } from "@/shared/display";
import { nextGroupColor } from "@/lib/editor/group-colors";
import { create } from "zustand";
import type { InfoMap } from "@/shared/info-map";
import { emptyMotifMap, type MotifMap } from "@/shared/motifs";
import { DEFAULT_MOTIF_EFFECTS, type MotifEffects } from "@/shared/motif-effects";
import { pruneClipParts, withEffectHidden, type EffectClip, type EffectType, type MotifMode } from "@/shared/effect-clips";
import type { DisplayLayout, DisplaySettings, PartPosition, StageText } from "@/shared/project-file";
import type { ArrangementPresetId } from "@/shared/arrangement";
import { DEFAULT_SECTION_COLORS, type Section } from "@/shared/sections";
import { appliedOf, markerBounds, markerPosition, normalizeMarkerLabel, sameMarkerSpot, type ManualMarker, type SyncState } from "@/shared/sync";
import { canonicalPosition, normalizeMarkers } from "@/lib/score/stamps";

function newMarker(measure: number, position: number, startSec: number): ManualMarker {
  const marker: ManualMarker = { id: `mk_${measure}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, measure, startSec, createdAt: new Date().toISOString(), basis: "time" };
  // downbeat markers keep the original shape (no position field)
  if (position > 0) marker.position = position;
  return marker;
}

export type MarkerEditResult = { ok: true; id: string } | { ok: false; reason: "not-found" | "occupied" | "out-of-order" | "no-sync"; message: string };

const fmtSec = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
};

const sortMarkers = (list: ManualMarker[]) => list.sort((a, b) => a.measure - b.measure || markerPosition(a) - markerPosition(b));
import type { ProjectStage, ProjectSummary } from "@/shared/domain";
import type { ProjectDto } from "@/shared/api";
import { api, errorMessage } from "@/lib/api";
import { peaksFromInfoMap } from "@/lib/audio";
import { defaultPositions } from "@/lib/visualizer/seating";
import { hueTurned } from "@/lib/visualizer/glow/color-rule";
import { arrangementPositions } from "@/lib/visualizer/arrangements";
import { jsonEqual } from "@/lib/utils/equal";
import { defaultDisplay } from "./display-defaults";

export { defaultDisplay };

export type ProjectLoadStatus = "idle" | "loading" | "ready" | "error" | "not-found";

/**
 * Options for display edits that arrive as a stream (a native color picker's
 * input events, a held arrow key, a slider). Consecutive edits with the same
 * `merge` key less than `MERGE_WINDOW_MS` apart become one undo step.
 */
export interface EditOptions {
  merge?: string;
  /**
   * the transform or layer this edit changes (ADR 0032, 0033): while its
   * session is open, the edit joins the step that created it
   */
  session?: string;
}

/** Debounces for autosave. Display edits are chatty (drags); sync edits are discrete. */
export const DISPLAY_SAVE_DEBOUNCE_MS = 800;
export const SYNC_SAVE_DEBOUNCE_MS = 400;
export const STAGE_SAVE_DEBOUNCE_MS = 300;
export const MOTIFS_SAVE_DEBOUNCE_MS = 500;

/**
 * The seats "Reset" goes back to: the arrangement preset confirmed in setup
 * (so a String orchestra layout resets to String orchestra), or the default
 * seating a display starts with when setup hasn't been confirmed.
 */
function resetSeats(infoMap: InfoMap, display: DisplaySettings): Record<string, PartPosition> {
  const base = defaultPositions(infoMap.instruments, display.sections);
  const layout = display.layout;
  return layout?.confirmed && layout.preset !== "original" ? arrangementPositions(layout.preset, infoMap.instruments, display.sections, base) : base;
}

const STAGE_ORDER: ProjectStage[] = ["import", "sync", "customize", "preview", "export"];

interface ProjectState {
  projectId: string | null;
  status: ProjectLoadStatus;
  /** true while `load` or `refresh` is fetching */
  loading: boolean;
  notFound: boolean;
  /** load failure (the page shows a retry) */
  error: string | null;
  /** last autosave failure, cleared on the next successful save */
  saveError: string | null;
  summary: ProjectSummary | null;
  infoMap: InfoMap | null;
  display: DisplaySettings | null;
  sync: SyncState | null;
  /** motif detection results and the user's decisions (ADR 0035); null until first run */
  motifs: MotifMap | null;
  /** 0–1 waveform bars: the recording's peaks, or a score-derived envelope */
  peaks: number[] | null;
  /** presigned GET URL of the recording (10 min cache), null when none */
  audioUrl: string | null;
  /** unsaved display, sync or motif edits exist */
  dirty: boolean;
  savedAt: string | null;
  load: (id: string) => Promise<void>;
  /** re-fetch summary/sync/display without dropping the info map */
  refresh: () => Promise<void>;
  /** advance the stored stage (PATCH, debounced; never moves backwards) */
  setStage: (stage: ProjectStage) => void;
  /** flush pending autosaves now */
  saveNow: () => Promise<void>;
  // display
  setVisible: (id: string, visible: boolean) => void;
  setSectionVisible: (section: Section, visible: boolean) => void;
  /** show or hide these parts, in one undo step (a color group's eye) */
  setPartsVisible: (partIds: string[], visible: boolean) => void;
  soloPart: (id: string) => void;
  setPartColor: (id: string, color: string | null, opts?: EditOptions) => void;
  setSectionColor: (section: Section, color: string, opts?: EditOptions) => void;
  setPartSection: (id: string, section: Section) => void;
  setPosition: (id: string, pos: PartPosition, opts?: EditOptions) => void;
  resetPositions: () => void;
  resetColors: () => void;
  /** color groups (ADR 0030): returns the new group's id */
  createGroup: (name: string, partIds: string[]) => string | null;
  /** False (and nothing changes) when the name is empty or another group already has it. */
  renameGroup: (id: string, name: string) => boolean;
  deleteGroup: (id: string) => void;
  setGroupRule: (id: string, rule: ColorRule, opts?: EditOptions) => void;
  /** a palette's colors onto the color groups in order (repeating), one undo step (ADR 0034) */
  applyPalette: (colors: string[]) => void;
  /** send parts back to their section's group, in one undo step */
  ungroupParts: (partIds: string[]) => void;
  /** move parts into a group (they leave their old one) */
  moveToGroup: (partIds: string[], groupId: string) => void;
  setMovement: (patch: Partial<Movement>, opts?: EditOptions) => void;
  /** transforms (ADR 0030), score seconds: returns the new clip's id */
  /**
   * A transform over [start, end) (ADR 0033): on `layer` when that's free
   * there, else on the top layer when free, else on a new layer on top.
   * Returns its id, or null when nothing fits (64 transforms, 16 layers).
   */
  addTransform: (start: number, end: number, layer?: string) => string | null;
  /** refused (nothing changes) when it would overlap another transform on its layer */
  updateTransform: (id: string, patch: Partial<Omit<Transform, "id">>, opts?: EditOptions) => void;
  removeTransform: (id: string) => void;
  /** a new empty layer on top (or right above `above`); returns its id */
  addLayer: (above?: string) => string | null;
  updateLayer: (id: string, patch: Partial<Omit<TransformLayer, "id">>, opts?: EditOptions) => void;
  /** the layer and its transforms */
  removeLayer: (id: string) => void;
  /** layer order: `to` is the new index in the stack, bottom = 0 */
  moveLayer: (id: string, to: number) => void;
  /** a copy right after it on its layer when there's room, else on the same bars one layer up; returns its id */
  duplicateTransform: (id: string, scoreEnd: number) => string | null;
  /** two transforms with the same settings on the same layer, cut at `at` (inside it); returns the second's id */
  splitTransform: (id: string, at: number) => string | null;
  /** a copy of `t` at `start` (placed like addTransform); targets that no longer exist fall back to all parts */
  pasteTransform: (t: Transform, start: number, layer?: string) => { id: string; fellBack: boolean } | null;
  /**
   * A new transform or layer and its first edits are one undo step until the
   * selection leaves it (ADR 0032): this closes that step.
   */
  endLayerSession: (keep?: string) => void;
  setShowLabels: (v: boolean) => void;
  setLabelMode: (m: DisplaySettings["labelMode"]) => void;
  setReducedMotion: (v: boolean) => void;
  /** which text the stage and video show and its wording (ADR 0051); a field set to undefined goes back to the default */
  setStageText: (patch: Partial<StageText>, opts?: EditOptions) => void;
  /** motif progress rings on the stage (ADR 0035) */
  setShowMotifs: (v: boolean) => void;
  /** hide or show one effect type on the stage (ADR 0040) */
  setEffectHidden: (type: EffectType, hidden: boolean) => void;
  /** change how motifs look on the stage (ring, beam, particles); one undo step, autosaved with display */
  setMotifEffects: (fn: (effects: MotifEffects) => MotifEffects) => void;
  /** kept motifs wherever they play, or only inside effect clips (ADR 0036) */
  setMotifMode: (mode: MotifMode) => void;
  /** edit the effect clips; undoable and autosaved with display (pass `merge` to group a drag into one step) */
  setEffectClips: (fn: (clips: EffectClip[]) => EffectClip[], opts?: EditOptions) => void;
  setGlowScale: (v: number, opts?: EditOptions) => void;
  /** put one part back on its default seat and drop its color override */
  resetPart: (id: string) => void;
  // display history (undo/redo of display edits only)
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  /** group the edits until `endGesture` into one undo step (a drag) */
  beginGesture: () => void;
  endGesture: () => void;
  // motifs (not part of display undo; deleted motifs stay in the map and can be restored)
  /** replace the motif map with `fn(current)` (an empty map when there is none yet) and autosave */
  updateMotifs: (fn: (map: MotifMap) => MotifMap) => void;
  /** drop the open gesture: its edits are undone and leave no undo step (Arrangement's Back) */
  cancelGesture: () => void;
  // Customize setup (ADR 0027)
  /** re-seat the parts with a preset; `original` is what "original" restores */
  applyArrangement: (preset: ArrangementPresetId, original: Record<string, PartPosition>) => void;
  /** Confirm: mark setup done. Outside the undo history, so undo never reopens setup. */
  finishSetup: (patch?: Partial<Omit<DisplayLayout, "confirmed">>) => void;
  // project metadata
  rename: (title: string) => Promise<void>;
  // sync (ADR 0018: edits change `manual` only; timing reads `applied` until a recompute)
  /** the recording's length, for marker bounds (seconds; Infinity when unknown) */
  recordingSec: number;
  setRecordingSec: (sec: number) => void;
  /** pin a note (measure + position in it, 0 = downbeat) to a recording time; on a marked note, moves that marker */
  addMarker: (measure: number, startSec: number, position?: number, label?: string) => MarkerEditResult;
  nudgeMarker: (measure: number, deltaSec: number, position?: number) => MarkerEditResult;
  removeMarker: (measure: number, position?: number) => ManualMarker | null;
  updateMarker: (id: string, patch: Partial<Pick<ManualMarker, "measure" | "position" | "startSec" | "label">>) => MarkerEditResult;
  removeMarkerById: (id: string) => ManualMarker | null;
  /** put a removed or changed marker back exactly (Undo) */
  restoreMarker: (m: ManualMarker) => MarkerEditResult;
  /** drop a pending change: the applied version comes back (or the marker leaves, when it was never applied) */
  revertMarker: (id: string) => void;
  /** the whole manual list back (Undo of any marker command) */
  restoreManual: (manual: ManualMarker[]) => void;
  /** a run's result from the server (auto, applied); local manual edits are kept */
  replaceAuto: (sync: SyncState) => void;
  // persistence
  /** alias of saveNow (the toolbar's Save button) */
  markSaved: () => void;
}

/* ------------------------------------------------------------------ */
/* Autosave plumbing (module scope: one project is open at a time)     */
/* ------------------------------------------------------------------ */

type SaveKind = "display" | "sync" | "stage" | "motifs";

const timers: Record<SaveKind, ReturnType<typeof setTimeout> | null> = { display: null, sync: null, stage: null, motifs: null };
const pendingKinds = new Set<SaveKind>();
const inflight = new Set<Promise<void>>();
/** kinds with a save request on the wire right now */
const inflightKinds = new Map<SaveKind, number>();
/** bumps on every local edit; a save only clears `dirty` if nothing changed since it started */
let editVersion = 0;
/** bumps on every load so stale responses are ignored */
let loadSeq = 0;
/** info_map_key of the info map in the store; a new key on refresh means the score was replaced */
let loadedInfoMapKey: string | null = null;

/** Display history. Snapshots are cheap: every edit replaces `display` with a new object. */
/** The display with its layers written out (the implicit first layer made real), so edits can name them. */
function withLayers(display: DisplaySettings, always = false): DisplaySettings {
  if (display.layers?.length) return display;
  if (!always && !display.transforms?.length) return display;
  return { ...display, layers: [FIRST_LAYER] };
}

function freshLayer(layers: TransformLayer[]): TransformLayer {
  const n = layers.reduce((m, l) => Math.max(m, Number(/^Layer (\d+)$/.exec(l.name)?.[1] ?? 0)), 0) + 1;
  return { id: `l-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name: `Layer ${n}` };
}

/**
 * The display with `t` added on a layer where [start, end) is free (ADR 0033):
 * `prefer` when given and free; else, with `above`, the first free layer above
 * it, or a new one right above it; else the top layer, or a new one on top.
 * Null when it can't fit (16 layers).
 */
function placeTransform(display: DisplaySettings, t: Transform, prefer?: string, above?: string): DisplaySettings | null {
  const d = withLayers(display, true);
  const layers = d.layers!;
  const free = (id: string) => layerFree(d, id, t.start, t.end);
  let target: string | undefined;
  let insertAt = layers.length;
  if (prefer && layers.some((l) => l.id === prefer) && free(prefer)) target = prefer;
  else if (above) {
    const i = layers.findIndex((l) => l.id === above);
    target = layers.slice(i + 1).find((l) => free(l.id))?.id;
    insertAt = i + 1;
  } else if (free(layers[layers.length - 1].id)) target = layers[layers.length - 1].id;
  let next = layers;
  if (!target) {
    if (layers.length >= MAX_LAYERS) return null;
    const fresh = freshLayer(layers);
    next = [...layers.slice(0, insertAt), fresh, ...layers.slice(insertAt)];
    target = fresh.id;
  }
  return { ...d, layers: next, transforms: [...(d.transforms ?? []), { ...t, layer: target }] };
}

export const HISTORY_LIMIT = 100;
let past: DisplaySettings[] = [];
let future: DisplaySettings[] = [];
/** inside a gesture, only the first edit records a snapshot; `base` is the display it started from */
let gesture: { recorded: boolean; base: DisplaySettings | null; future: DisplaySettings[]; projectId: string | null; dropped?: DisplaySettings } | null = null;
/** a layer just made (ADR 0032): edits to it join its creation step while `past` is still `mark` long */
let session: { id: string; mark: number } | null = null;
const newLayerId = () => `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
/** Edits with the same merge key closer together than this share one undo step. */
export const MERGE_WINDOW_MS = 1000;
/** the merge key and time of the last display edit */
let lastMerge: { key: string; at: number } | null = null;
/** the parts that were shown before a solo, so ending it brings back that set rather than every part */
let soloRestore: { projectId: string | null; id: string; parts: string[]; list: string[] } | null = null;

function clearHistory() {
  past = [];
  future = [];
  gesture = null;
  session = null;
  lastMerge = null;
}

/** Tests only: the undo history lives outside the store, so `setState` can't reset it between tests. */
export const resetHistoryForTests = clearHistory;

function clearTimers() {
  for (const kind of Object.keys(timers) as SaveKind[]) {
    if (timers[kind]) clearTimeout(timers[kind]!);
    timers[kind] = null;
  }
  pendingKinds.clear();
}

function summaryOf(project: ProjectDto): ProjectSummary {
  const { scoreKey, audioFileId, audioKey, infoMapKey, audioPeaks, parseJobId, sync, display, motifs, ...summary } = project;
  void motifs;
  void scoreKey;
  void audioFileId;
  void audioKey;
  void infoMapKey;
  void audioPeaks;
  void parseJobId;
  void sync;
  void display;
  return summary;
}

export const useProject = create<ProjectState>((set, get) => {
  /** Runs one save kind now (used by the debounce timer and by saveNow). */
  const flush = (kind: SaveKind): Promise<void> => {
    if (timers[kind]) {
      clearTimeout(timers[kind]!);
      timers[kind] = null;
    }
    if (!pendingKinds.has(kind)) return Promise.resolve();
    pendingKinds.delete(kind);
    const { projectId, display, sync, summary, motifs } = get();
    if (!projectId) return Promise.resolve();
    const version = editVersion;
    let p: Promise<ProjectDto | null>;
    if (kind === "display") {
      if (!display) return Promise.resolve();
      p = api.saveDisplay(projectId, display);
    } else if (kind === "motifs") {
      if (!motifs) return Promise.resolve();
      p = api.saveMotifs(projectId, motifs);
    } else if (kind === "sync") {
      if (!sync) return Promise.resolve();
      p = api.saveSync(projectId, sync);
    } else {
      if (!summary) return Promise.resolve();
      p = api.updateProject(projectId, { stage: summary.stage });
    }
    inflightKinds.set(kind, (inflightKinds.get(kind) ?? 0) + 1);
    const run = p
      .then((project) => {
        if (get().projectId !== projectId) return;
        const patch: Partial<ProjectState> = { saveError: null };
        if (project) {
          patch.savedAt = project.updatedAt;
          // keep the server's derived status/stage without touching local edits
          const current = get().summary;
          if (current) patch.summary = { ...current, status: project.status, statusDetail: project.statusDetail, updatedAt: project.updatedAt, averageConfidence: project.averageConfidence ?? current.averageConfidence, exports: project.exports };
        } else {
          patch.savedAt = new Date().toISOString();
        }
        if (kind !== "stage" && version === editVersion && pendingKinds.size === 0) patch.dirty = false;
        set(patch);
      })
      .catch((err: unknown) => {
        if (get().projectId !== projectId) return;
        set({ saveError: errorMessage(err, "Could not save") });
      })
      .finally(() => {
        inflight.delete(run);
        const n = (inflightKinds.get(kind) ?? 1) - 1;
        if (n <= 0) inflightKinds.delete(kind);
        else inflightKinds.set(kind, n);
      });
    inflight.add(run);
    return run;
  };

  const schedule = (kind: SaveKind, ms: number) => {
    pendingKinds.add(kind);
    if (timers[kind]) clearTimeout(timers[kind]!);
    timers[kind] = setTimeout(() => {
      timers[kind] = null;
      void flush(kind);
    }, ms);
  };

  const editDisplay = (fn: (s: ProjectState) => DisplaySettings | null, opts?: EditOptions) => {
    set((s) => {
      const display = fn(s);
      if (!display) return s;
      editVersion++;
      const now = Date.now();
      const merged = Boolean(opts?.merge && lastMerge && lastMerge.key === opts.merge && now - lastMerge.at < MERGE_WINDOW_MS);
      lastMerge = opts?.merge ? { key: opts.merge, at: now } : null;
      const inSession = Boolean(session && opts?.session === session.id && past.length === session.mark);
      if (!inSession) session = null;
      if (s.display && !merged && !inSession && (!gesture || !gesture.recorded)) {
        past.push(s.display);
        const dropped = past.length > HISTORY_LIMIT ? past.shift() : undefined;
        if (gesture && !gesture.recorded) {
          gesture.recorded = true;
          // kept so a cancelled drag gives the oldest step back
          gesture.dropped = dropped;
        }
      }
      future = [];
      return { display, dirty: true, canUndo: past.length > 0, canRedo: false };
    });
    if (pendingKinds.has("display") || get().dirty) schedule("display", DISPLAY_SAVE_DEBOUNCE_MS);
  };

  /** Swap `display` for a snapshot from history and autosave it like any edit. */
  const restoreDisplay = (from: DisplaySettings[], to: DisplaySettings[]) => {
    const current = get().display;
    const popped = from.pop();
    if (!current || !popped) return;
    // finishing setup is not an edit: an undo never sends the user back to it
    const next =
      popped.layout && current.layout && popped.layout.confirmed !== current.layout.confirmed
        ? { ...popped, layout: { ...popped.layout, confirmed: current.layout.confirmed } }
        : popped;
    to.push(current);
    gesture = null;
    session = null;
    lastMerge = null;
    editVersion++;
    set({ display: next, dirty: true, canUndo: past.length > 0, canRedo: future.length > 0 });
    schedule("display", DISPLAY_SAVE_DEBOUNCE_MS);
  };

  const editSync = (fn: (s: ProjectState) => SyncState | null) => {
    set((s) => {
      const sync = fn(s);
      if (!sync) return s;
      editVersion++;
      return { sync, dirty: true };
    });
    if (get().dirty) schedule("sync", SYNC_SAVE_DEBOUNCE_MS);
  };

  const noSync: MarkerEditResult = { ok: false, reason: "no-sync", message: "The alignment is not loaded yet." };
  const canon = (s: ProjectState, measure: number, position: number) => (position > 0 && s.infoMap ? canonicalPosition(s.infoMap, measure, position) : Math.max(0, position));
  /** a new manual list; `applied` keeps its reference (legacy states get it pinned first) */
  const withManual = (sync: SyncState, manual: ManualMarker[]): SyncState => ({ ...sync, applied: appliedOf(sync), manual });
  /** where a note lands now (audible timing), for a nudge that starts a marker */
  const landingOf = (sync: SyncState, measure: number, position: number): number => {
    const i = sync.auto.findIndex((a) => a.n === measure);
    const a = sync.auto[i];
    if (!a) return 0;
    const next = sync.auto[i + 1];
    return a.startSec + (next ? position * (next.startSec - a.startSec) : 0);
  };
  /**
   * Put `marker` into `sync.manual` (which the builder returns without it),
   * after checking it is free and in order (markerBounds against the edited set).
   */
  const commit = (
    build: (sync: SyncState) => { sync: SyncState; marker: ManualMarker } | { error: Extract<MarkerEditResult, { ok: false }> },
  ): MarkerEditResult => {
    const s = get();
    if (!s.sync) return noSync;
    const built = build(s.sync);
    if ("error" in built) return built.error;
    const { sync, marker } = built;
    const pos = markerPosition(marker);
    if (sync.manual.some((m) => sameMarkerSpot(m, marker.measure, pos))) {
      return { ok: false, reason: "occupied", message: "That note already has a marker." };
    }
    const { low, high } = markerBounds(sync.auto, sync.manual, { measure: marker.measure, position: pos }, { durationSec: s.recordingSec });
    if (marker.startSec < low - 1e-9 || marker.startSec > high + 1e-9) {
      const message = high < low ? "There is no room for a marker here between its neighbours." : `Must be between ${fmtSec(low)} and ${fmtSec(high)}.`;
      return { ok: false, reason: "out-of-order", message };
    }
    editSync((st) => (st.sync ? withManual(st.sync, sortMarkers([...sync.manual, marker])) : null));
    return { ok: true, id: marker.id };
  };

  const saveNow = async () => {
    await Promise.all([flush("display"), flush("sync"), flush("stage"), flush("motifs")]);
    await Promise.all([...inflight]);
  };

  return {
    projectId: null,
    status: "idle",
    loading: false,
    notFound: false,
    error: null,
    saveError: null,
    summary: null,
    infoMap: null,
    display: null,
    sync: null,
    motifs: null,
    peaks: null,
    audioUrl: null,
    dirty: false,
    savedAt: null,
    canUndo: false,
    canRedo: false,

    load: async (id) => {
      const s = get();
      if (s.projectId === id && (s.status === "ready" || s.status === "loading")) return;
      // Flush the previous project's edits before switching.
      if (s.projectId && s.projectId !== id && (pendingKinds.size > 0 || inflight.size > 0)) await saveNow();
      clearTimers();
      clearHistory();
      loadedInfoMapKey = null;
      const seq = ++loadSeq;
      const fresh = (): boolean => seq === loadSeq && get().projectId === id;
      set({
        projectId: id,
        status: "loading",
        loading: true,
        notFound: false,
        error: null,
        saveError: null,
        summary: null,
        infoMap: null,
        display: null,
        sync: null,
        motifs: null,
        peaks: null,
        audioUrl: null,
        dirty: false,
        savedAt: null,
        canUndo: false,
        canRedo: false,
      });
      try {
        const project = await api.getProject(id);
        if (!fresh()) return;
        if (!project) {
          set({ status: "not-found", loading: false, notFound: true });
          return;
        }
        let infoMap: InfoMap | null = null;
        if (project.infoMapKey) {
          infoMap = await api.fetchInfoMap(id);
          if (!fresh()) return;
          loadedInfoMapKey = project.infoMapKey;
        }
        let audioUrl: string | null = null;
        if (project.hasRecording) {
          audioUrl = (await api.getProjectUrls(id).catch(() => ({ audio: null }))).audio;
          if (!fresh()) return;
        }
        let display = project.display;
        let savedAt = project.updatedAt;
        if (!display && infoMap) {
          display = defaultDisplay(infoMap);
          const saved = await api.saveDisplay(id, display).catch(() => null);
          if (!fresh()) return;
          if (saved) savedAt = saved.updatedAt;
        }
        const sync = project.sync && infoMap ? normalizeMarkers(project.sync, infoMap) : project.sync;
        // effect clips keep only parts the score still has
        if (display?.effectClips && infoMap) display = { ...display, effectClips: pruneClipParts(display.effectClips, new Set(infoMap.instruments.map((i) => i.id))) };
        set({
          status: "ready",
          loading: false,
          summary: summaryOf(project),
          infoMap,
          display,
          sync,
          motifs: project.motifs ?? null,
          peaks: project.audioPeaks ?? (infoMap ? peaksFromInfoMap(infoMap) : null),
          audioUrl,
          dirty: false,
          savedAt,
        });
        // a legacy row was brought to the current marker form: store it
        if (sync && sync !== project.sync) {
          set({ dirty: true });
          schedule("sync", SYNC_SAVE_DEBOUNCE_MS);
        }
      } catch (err) {
        if (!fresh()) return;
        set({ status: "error", loading: false, error: errorMessage(err, "The project could not be loaded") });
      }
    },

    refresh: async () => {
      const id = get().projectId;
      if (!id) return;
      const seq = loadSeq;
      // Local edits made while this refresh is in flight must win over the
      // server copy, otherwise the next edit builds on stale state.
      const versionAtStart = editVersion;
      set({ loading: true });
      try {
        const project = await api.getProject(id);
        if (seq !== loadSeq || get().projectId !== id) return;
        if (!project) {
          set({ status: "not-found", loading: false, notFound: true });
          return;
        }
        const s = get();
        const patch: Partial<ProjectState> = { loading: false, summary: summaryOf(project), error: null };
        if (project.infoMapKey && (!s.infoMap || project.infoMapKey !== loadedInfoMapKey)) {
          patch.infoMap = await api.fetchInfoMap(id);
          if (seq !== loadSeq || get().projectId !== id) return;
          loadedInfoMapKey = project.infoMapKey;
        }
        const infoMap = patch.infoMap ?? s.infoMap;
        const editedMeanwhile = editVersion !== versionAtStart;
        const keepLocal = (kind: SaveKind) => editedMeanwhile || pendingKinds.has(kind) || inflightKinds.has(kind);
        if (!keepLocal("sync")) patch.sync = project.sync && infoMap ? normalizeMarkers(project.sync, infoMap) : project.sync;
        if (!keepLocal("motifs")) {
          const server = project.motifs ?? null;
          // keep the local object when nothing changed, so selectors don't re-render
          patch.motifs = server && s.motifs && jsonEqual(server, s.motifs) ? s.motifs : server;
        }
        if (!keepLocal("display")) {
          const server = project.display ?? s.display ?? (infoMap ? defaultDisplay(infoMap) : null);
          // keep the local object when nothing changed, so selectors don't re-render
          patch.display = server && s.display && jsonEqual(server, s.display) ? s.display : server;
          // the snapshots were taken against the local copy; keep them while the
          // server returns the same values (compared by value, not identity)
          if (!jsonEqual(patch.display, s.display)) {
            clearHistory();
            patch.canUndo = false;
            patch.canRedo = false;
          }
        }
        patch.peaks = project.audioPeaks ?? (infoMap ? peaksFromInfoMap(infoMap) : null);
        if (project.hasRecording) {
          patch.audioUrl = (await api.getProjectUrls(id).catch(() => ({ audio: null }))).audio;
          if (seq !== loadSeq || get().projectId !== id) return;
        } else {
          patch.audioUrl = null;
        }
        if (s.status !== "ready") patch.status = "ready";
        set(patch);
      } catch (err) {
        if (seq !== loadSeq || get().projectId !== id) return;
        set({ loading: false, error: errorMessage(err, "The project could not be refreshed") });
      }
    },

    setStage: (stage) => {
      const summary = get().summary;
      if (!summary) return;
      if (STAGE_ORDER.indexOf(stage) <= STAGE_ORDER.indexOf(summary.stage)) return;
      set({ summary: { ...summary, stage } });
      schedule("stage", STAGE_SAVE_DEBOUNCE_MS);
    },

    saveNow,
    markSaved: () => {
      void saveNow();
    },

    setVisible: (id, visible) =>
      editDisplay((s) => {
        if (!s.display) return null;
        const setV = new Set(s.display.visibleParts);
        if (visible) setV.add(id);
        else setV.delete(id);
        return { ...s.display, visibleParts: [...setV] };
      }),

    setSectionVisible: (section, visible) =>
      editDisplay((s) => {
        if (!s.display || !s.infoMap) return null;
        const setV = new Set(s.display.visibleParts);
        for (const inst of s.infoMap.instruments) {
          const sec = s.display.sections[inst.id] ?? inst.section;
          if (sec !== section) continue;
          if (visible) setV.add(inst.id);
          else setV.delete(inst.id);
        }
        return { ...s.display, visibleParts: [...setV] };
      }),

    setPartsVisible: (partIds, visible) =>
      editDisplay((s) => {
        if (!s.display || partIds.length === 0) return null;
        const setV = new Set(s.display.visibleParts);
        for (const id of partIds) {
          if (visible) setV.add(id);
          else setV.delete(id);
        }
        return { ...s.display, visibleParts: [...setV] };
      }),

    soloPart: (id) =>
      editDisplay((s) => {
        if (!s.display || !s.infoMap) return null;
        const only = s.display.visibleParts.length === 1 && s.display.visibleParts[0] === id;
        // valid only while the shown set is the very list a solo made (undo brings that list back;
        // hiding parts by hand makes a new one), so a stale set is never restored
        const mine = soloRestore && soloRestore.projectId === s.projectId && soloRestore.list === s.display.visibleParts ? soloRestore : null;
        if (!only) {
          const list = [id];
          // soloing B straight from a solo of A keeps the set from before A
          soloRestore = { projectId: s.projectId, id, parts: mine ? mine.parts : s.display.visibleParts, list };
          return { ...s.display, visibleParts: list };
        }
        const saved = mine && mine.id === id ? mine.parts : null;
        const ids = new Set(s.infoMap.instruments.map((i) => i.id));
        const back = saved?.filter((p) => ids.has(p));
        return { ...s.display, visibleParts: back && back.length > 1 ? back : [...ids] };
      }),

    setPartColor: (id, color, opts) =>
      editDisplay((s) => {
        if (!s.display) return null;
        const colors = { ...s.display.colors };
        if (color) colors[id] = color;
        else delete colors[id];
        return { ...s.display, colors };
      }, opts),

    setSectionColor: (section, color, opts) =>
      editDisplay((s) => {
        if (!s.display) return null;
        const sectionColors = { ...s.display.sectionColors, [section]: color };
        // once groups are saved they carry the color: the section's own group follows
        const groups = s.display.groups?.map((g) => (g.section === section ? { ...g, rule: { ...g.rule, hue: { ...g.rule.hue, base: color } } } : g));
        return { ...s.display, sectionColors, ...(groups ? { groups } : {}) };
      }, opts),

    setPartSection: (id, section) => editDisplay((s) => (s.display ? { ...s.display, sections: { ...s.display.sections, [id]: section } } : null)),

    setPosition: (id, pos, opts) => editDisplay((s) => (s.display ? { ...s.display, positions: { ...s.display.positions, [id]: pos } } : null), opts),

    resetPositions: () =>
      editDisplay((s) => (s.display && s.infoMap ? { ...s.display, positions: resetSeats(s.infoMap, s.display) } : null)),

    resetColors: () =>
      editDisplay((s) => {
        if (!s.display) return null;
        // back to one group per section, in the default colors
        const { groups: _g, groupOf: _o, ...rest } = s.display;
        void _g;
        void _o;
        const live = new Set(resolveGroups(s.infoMap?.instruments ?? [], { ...rest, sectionColors: DEFAULT_SECTION_COLORS }).groups.map((g) => g.id));
        return dropDeadGroupTargets({ ...rest, colors: {}, sectionColors: { ...DEFAULT_SECTION_COLORS } }, live);
      }),

    createGroup: (name, partIds) => {
      const { display, infoMap } = get();
      if (!display || !infoMap) return null;
      const { groups, groupOf } = resolveGroups(infoMap.instruments, display);
      if (groups.length >= MAX_GROUPS) return null;
      const id = `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const color = nextGroupColor(groups.map((g) => g.rule.hue.base));
      const rule: ColorRule = { ...flatRule(color), hue: { base: color, by: partIds.length > 1 ? "instrument" : "none", spread: partIds.length > 1 ? 30 : 0 } };
      const nextOf = { ...groupOf };
      for (const p of partIds) nextOf[p] = id;
      editDisplay((s) => (s.display ? { ...s.display, groups: [...groups, { id, name: name.trim() || nextFreeName("Group", groups.map((g) => g.name)), rule }], groupOf: nextOf } : null));
      return id;
    },

    renameGroup: (id, name) => {
      const { display, infoMap } = get();
      const next = name.trim().slice(0, 80);
      if (!display || !infoMap || !next) return false;
      const { groups, groupOf } = resolveGroups(infoMap.instruments, display);
      // two groups with one name can't be told apart in the legend
      if (groups.some((g) => g.id !== id && sameName(g.name, next))) return false;
      editDisplay((s) => (s.display ? { ...s.display, groups: groups.map((g) => (g.id === id ? { ...g, name: next } : g)), groupOf } : null));
      return true;
    },

    deleteGroup: (id) =>
      editDisplay((s) => {
        if (!s.display || !s.infoMap) return null;
        const { groups, groupOf } = resolveGroups(s.infoMap.instruments, s.display);
        const nextOf = { ...groupOf };
        // its parts go back to their section's group (resolveGroups recreates one if needed)
        for (const [p, g] of Object.entries(nextOf)) if (g === id) delete nextOf[p];
        const kept = groups.filter((g) => g.id !== id);
        const again = resolveGroups(s.infoMap.instruments, { ...s.display, groups: kept, groupOf: nextOf });
        return dropDeadGroupTargets({ ...s.display, groups: again.groups, groupOf: again.groupOf }, new Set(again.groups.map((g) => g.id)));
      }),

    ungroupParts: (partIds) =>
      editDisplay((s) => {
        if (!s.display || !s.infoMap || partIds.length === 0) return null;
        const { groups, groupOf } = resolveGroups(s.infoMap.instruments, s.display);
        const nextOf = { ...groupOf };
        for (const p of partIds) delete nextOf[p];
        // resolveGroups puts them in their section's group, recreating it if it was deleted
        const again = resolveGroups(s.infoMap.instruments, { ...s.display, groups, groupOf: nextOf });
        return { ...s.display, groups: again.groups, groupOf: again.groupOf };
      }),

    setGroupRule: (id, rule, opts) =>
      editDisplay((s) => {
        if (!s.display || !s.infoMap) return null;
        const { groups, groupOf } = resolveGroups(s.infoMap.instruments, s.display);
        const g = groups.find((x) => x.id === id);
        // a section's group keeps the section color in step (legend key, older readers)
        const sectionColors = g?.section ? { ...s.display.sectionColors, [g.section]: rule.hue.base } : s.display.sectionColors;
        return { ...s.display, sectionColors, groups: groups.map((x) => (x.id === id ? { ...x, rule } : x)), groupOf };
      }, opts),

    applyPalette: (colors) =>
      editDisplay((s) => {
        if (!s.display || !s.infoMap || colors.length === 0) return null;
        const { groups, groupOf } = resolveGroups(s.infoMap.instruments, s.display);
        const sectionColors = { ...s.display.sectionColors };
        const next = groups.map((g, i) => {
          const base = colors[i % colors.length].toLowerCase();
          if (g.section) sectionColors[g.section] = base;
          return { ...g, rule: { ...g.rule, hue: hueTurned(g.rule.hue, base) } };
        });
        return { ...s.display, sectionColors, groups: next, groupOf };
      }),

    moveToGroup: (partIds, groupId) =>
      editDisplay((s) => {
        if (!s.display || !s.infoMap) return null;
        const { groups, groupOf } = resolveGroups(s.infoMap.instruments, s.display);
        if (!groups.some((g) => g.id === groupId)) return null;
        const nextOf = { ...groupOf };
        for (const p of partIds) nextOf[p] = groupId;
        return { ...s.display, groups, groupOf: nextOf };
      }),

    setMovement: (patch, opts) =>
      editDisplay((s) => (s.display ? { ...s.display, movement: { ...DEFAULT_MOVEMENT, ...(s.display.movement ?? {}), ...patch } } : null), opts),

    addTransform: (start, end, layer) => {
      const display = get().display;
      if (!display || (display.transforms?.length ?? 0) >= MAX_TRANSFORMS || !(end > start)) return null;
      const n = (display.transforms ?? []).reduce((m, t) => Math.max(m, Number(/^Transform (\d+)$/.exec(t.name)?.[1] ?? 0)), 0) + 1;
      const clip: Transform = { id: newLayerId(), name: `Transform ${n}`, start: Math.max(0, start), end, fadeIn: 0, fadeOut: 0, combine: "replace", targets: { kind: "all" } };
      const next = placeTransform(display, clip, layer);
      if (!next) return null;
      editDisplay(() => next);
      session = { id: clip.id, mark: past.length };
      return clip.id;
    },

    updateTransform: (id, patch, opts) =>
      editDisplay(
        (s) => {
          if (!s.display?.transforms) return null;
          // keep within what the server's reader accepts, so one field can't fail every save
          const fit = (v: number) => Math.min(600, Math.max(0, v));
          const safe = { ...patch };
          if (safe.fadeIn !== undefined) safe.fadeIn = fit(safe.fadeIn);
          if (safe.fadeOut !== undefined) safe.fadeOut = fit(safe.fadeOut);
          if (safe.start !== undefined) safe.start = Math.max(0, safe.start);
          if (safe.name !== undefined) safe.name = safe.name.slice(0, 80);
          const cur = s.display.transforms.find((t) => t.id === id);
          if (!cur) return null;
          const t = { ...cur, ...safe, id };
          // transforms on one layer never overlap
          if (!(t.end > t.start) || !layerFree(s.display, layerOf(s.display, t), t.start, t.end, id)) return null;
          return { ...withLayers(s.display), transforms: s.display.transforms.map((x) => (x.id === id ? t : x)) };
        },
        { ...opts, session: id },
      ),

    removeTransform: (id) =>
      editDisplay((s) => (s.display?.transforms ? { ...s.display, transforms: s.display.transforms.filter((t) => t.id !== id) } : null)),

    addLayer: (above) => {
      const display = get().display;
      if (!display) return null;
      const d = withLayers(display, true);
      if (d.layers!.length >= MAX_LAYERS) return null;
      const layer = freshLayer(d.layers!);
      const at = above ? d.layers!.findIndex((l) => l.id === above) + 1 : d.layers!.length;
      editDisplay(() => ({ ...d, layers: [...d.layers!.slice(0, at || d.layers!.length), layer, ...d.layers!.slice(at || d.layers!.length)] }));
      session = { id: layer.id, mark: past.length };
      return layer.id;
    },

    updateLayer: (id, patch, opts) =>
      editDisplay(
        (s) => {
          if (!s.display) return null;
          const d = withLayers(s.display);
          if (!d.layers?.some((l) => l.id === id)) return null;
          const safe = { ...patch };
          if (safe.name !== undefined) safe.name = safe.name.slice(0, 80) || "Layer";
          if (safe.opacity !== undefined) safe.opacity = Math.min(1, Math.max(0, safe.opacity));
          return { ...d, layers: d.layers.map((l) => (l.id === id ? { ...l, ...safe, id } : l)) };
        },
        { ...opts, session: id },
      ),

    removeLayer: (id) =>
      editDisplay((s) => {
        if (!s.display) return null;
        const d = withLayers(s.display);
        if (!d.layers?.some((l) => l.id === id)) return null;
        const layers = d.layers.filter((l) => l.id !== id);
        const transforms = (d.transforms ?? []).filter((t) => layerOf(d, t) !== id);
        return { ...d, layers, transforms };
      }),

    moveLayer: (id, to) =>
      editDisplay(
        (s) => {
          if (!s.display) return null;
          const d = withLayers(s.display);
          const list = d.layers ?? [];
          const from = list.findIndex((l) => l.id === id);
          if (from < 0) return null;
          const at = Math.max(0, Math.min(list.length - 1, to));
          if (at === from) return null;
          const next = list.filter((l) => l.id !== id);
          next.splice(at, 0, list[from]);
          return { ...d, layers: next };
        },
        { session: id },
      ),

    duplicateTransform: (id, scoreEnd) => {
      const display = get().display;
      const src = display?.transforms?.find((t) => t.id === id);
      if (!display || !src || (display.transforms?.length ?? 0) >= MAX_TRANSFORMS) return null;
      const len = src.end - src.start;
      const layer = layerOf(display, src);
      const copy: Transform = { ...src, id: newLayerId(), name: `${src.name} copy`.slice(0, 80), layer };
      // right after it on its own layer when there's room…
      const after = { ...copy, start: src.end, end: src.end + len };
      let next = after.end <= scoreEnd + 1e-6 && layerFree(display, layer, after.start, after.end) ? placeTransform(display, after, layer) : null;
      // …else on the same bars, one layer up (a new one if that's taken)
      next ??= placeTransform(display, copy, undefined, layer);
      if (!next) return null;
      editDisplay(() => next);
      session = { id: copy.id, mark: past.length };
      return copy.id;
    },

    splitTransform: (id, at) => {
      const display = get().display;
      const src = display?.transforms?.find((t) => t.id === id);
      if (!display || !src || (display.transforms?.length ?? 0) >= MAX_TRANSFORMS || !(at > src.start + 1e-6 && at < src.end - 1e-6)) return null;
      const second: Transform = { ...src, id: newLayerId(), name: `${src.name} (2)`.slice(0, 80), start: at, fadeIn: 0, fadeOut: Math.min(src.fadeOut, src.end - at), layer: layerOf(display, src) };
      editDisplay((s) => {
        const d = s.display && withLayers(s.display);
        const l = d?.transforms;
        if (!d || !l) return null;
        const i = l.findIndex((t) => t.id === id);
        const first: Transform = { ...l[i], end: at, fadeOut: 0, fadeIn: Math.min(l[i].fadeIn, at - l[i].start) };
        return { ...d, transforms: [...l.slice(0, i), first, second, ...l.slice(i + 1)] };
      });
      return second.id;
    },

    pasteTransform: (t, start, layer) => {
      const { display, infoMap } = get();
      if (!display || !infoMap || (display.transforms?.length ?? 0) >= MAX_TRANSFORMS) return null;
      const len = t.end - t.start;
      // targets from another project, or deleted since the copy, fall back to all parts
      const { groups } = resolveGroups(infoMap.instruments, display);
      const live = t.targets.kind === "groups" ? new Set(groups.map((g) => g.id)) : t.targets.kind === "parts" ? new Set(infoMap.instruments.map((i) => i.id)) : null;
      let targets = t.targets;
      let fellBack = false;
      if (live && (t.targets.kind === "groups" || t.targets.kind === "parts")) {
        const ids = t.targets.ids.filter((x) => live.has(x));
        if (ids.length < t.targets.ids.length) fellBack = true;
        targets = ids.length ? ({ kind: t.targets.kind, ids } as Target) : { kind: "all" };
      }
      const s0 = Math.max(0, Math.min(start, infoMap.duration - Math.min(len, infoMap.duration)));
      const copy: Transform = { ...t, id: newLayerId(), start: s0, end: Math.min(infoMap.duration, s0 + len), targets, layer: undefined };
      const next = placeTransform(display, copy, layer);
      if (!next) return null;
      editDisplay(() => next);
      session = { id: copy.id, mark: past.length };
      return { id: copy.id, fellBack };
    },

    endLayerSession: (keep) => {
      if (session && session.id !== keep) session = null;
    },

    setShowLabels: (showLabels) => editDisplay((s) => (s.display ? { ...s.display, showLabels } : null)),
    setLabelMode: (labelMode) => editDisplay((s) => (s.display ? { ...s.display, labelMode } : null)),
    setReducedMotion: (reducedMotion) => editDisplay((s) => (s.display ? { ...s.display, reducedMotion } : null)),
    setStageText: (patch, opts) =>
      editDisplay((s) => {
        if (!s.display) return null;
        const next: StageText = { ...s.display.stageText, ...patch };
        for (const k of Object.keys(next) as (keyof StageText)[]) if (next[k] === undefined) delete next[k];
        const rest: DisplaySettings = { ...s.display };
        delete rest.stageText;
        return Object.keys(next).length > 0 ? { ...rest, stageText: next } : rest;
      }, opts),
    setShowMotifs: (showMotifs) => editDisplay((s) => (s.display ? { ...s.display, showMotifs } : null)),
    setEffectHidden: (type, hidden) =>
      editDisplay((s) => {
        if (!s.display) return null;
        const { hiddenEffects: _old, ...rest } = s.display;
        const hiddenEffects = withEffectHidden(_old, type, hidden);
        return hiddenEffects ? { ...rest, hiddenEffects } : rest;
      }),
    setMotifEffects: (fn) => editDisplay((s) => (s.display ? { ...s.display, motifEffects: fn(s.display.motifEffects ?? DEFAULT_MOTIF_EFFECTS) } : null)),
    setMotifMode: (motifMode) => editDisplay((s) => (s.display ? { ...s.display, motifMode } : null)),
    setEffectClips: (fn, opts) => editDisplay((s) => (s.display ? { ...s.display, effectClips: fn(s.display.effectClips ?? []) } : null), opts),
    setGlowScale: (glowScale, opts) => editDisplay((s) => (s.display ? { ...s.display, glowScale } : null), opts),

    resetPart: (id) =>
      editDisplay((s) => {
        if (!s.display || !s.infoMap) return null;
        const seat = resetSeats(s.infoMap, s.display)[id];
        const colors = { ...s.display.colors };
        delete colors[id];
        return { ...s.display, colors, positions: seat ? { ...s.display.positions, [id]: seat } : s.display.positions };
      }),

    undo: () => restoreDisplay(past, future),
    redo: () => restoreDisplay(future, past),
    beginGesture: () => {
      gesture = { recorded: false, base: get().display, future: [...future], projectId: get().projectId };
      lastMerge = null;
    },
    endGesture: () => {
      gesture = null;
    },
    cancelGesture: () => {
      const g = gesture;
      gesture = null;
      lastMerge = null;
      if (!g || g.projectId !== get().projectId || !g.base) return;
      if (g.recorded) {
        past.pop();
        if (g.dropped) past.unshift(g.dropped);
      }
      future = g.future;
      if (get().display === g.base) {
        set({ canUndo: past.length > 0, canRedo: future.length > 0 });
        return;
      }
      editVersion++;
      set({ display: g.base, dirty: true, canUndo: past.length > 0, canRedo: future.length > 0 });
      schedule("display", DISPLAY_SAVE_DEBOUNCE_MS);
    },

    applyArrangement: (preset, original) =>
      editDisplay((s) => {
        if (!s.display || !s.infoMap) return null;
        const layout: DisplayLayout = { style: "standard", confirmed: false, ...s.display.layout, preset };
        return { ...s.display, positions: arrangementPositions(preset, s.infoMap.instruments, s.display.sections, original), layout };
      }),

    finishSetup: (patch) => {
      const display = get().display;
      if (!display) return;
      const layout: DisplayLayout = { style: "standard", preset: "symphony", ...display.layout, ...patch, confirmed: true };
      editVersion++;
      set({ display: { ...display, layout }, dirty: true });
      schedule("display", DISPLAY_SAVE_DEBOUNCE_MS);
    },

    updateMotifs: (fn) => {
      const { projectId, infoMap } = get();
      if (!projectId || !infoMap) return;
      set((s) => {
        const next = fn(s.motifs ?? emptyMotifMap());
        if (next === s.motifs) return s;
        editVersion++;
        return { motifs: next, dirty: true };
      });
      if (get().dirty) schedule("motifs", MOTIFS_SAVE_DEBOUNCE_MS);
    },

    rename: async (title) => {
      const { projectId, summary } = get();
      const next = title.trim();
      if (!projectId || !summary || !next || next === summary.title) return;
      set({ summary: { ...summary, title: next } });
      try {
        const project = await api.updateProject(projectId, { title: next });
        if (get().projectId !== projectId) return;
        if (project) set({ savedAt: project.updatedAt });
      } catch (err) {
        if (get().projectId !== projectId) return;
        const current = get().summary;
        if (current) set({ summary: { ...current, title: summary.title } });
        throw new Error(errorMessage(err, "Could not rename the project"));
      }
    },

    recordingSec: Infinity,
    setRecordingSec: (recordingSec) => set({ recordingSec: Number.isFinite(recordingSec) && recordingSec > 0 ? recordingSec : Infinity }),

    addMarker: (measure, startSec, position = 0, label) => {
      const s = get();
      const existing = s.sync?.manual.find((m) => sameMarkerSpot(m, measure, canon(s, measure, position)));
      if (existing) return get().updateMarker(existing.id, label === undefined ? { startSec } : { startSec, label });
      return commit((sync) => {
        const pos = canon(get(), measure, position);
        const marker = newMarker(measure, pos, Math.max(0, startSec));
        const l = normalizeMarkerLabel(label);
        if (l) marker.label = l;
        return { sync, marker };
      });
    },

    nudgeMarker: (measure, deltaSec, position = 0) => {
      const s = get();
      if (!s.sync) return noSync;
      const pos = canon(s, measure, position);
      const existing = s.sync.manual.find((m) => sameMarkerSpot(m, measure, pos));
      if (existing) return get().updateMarker(existing.id, { startSec: Math.max(0, existing.startSec + deltaSec) });
      return get().addMarker(measure, Math.max(0, landingOf(s.sync, measure, pos) + deltaSec), pos);
    },

    removeMarker: (measure, position = 0) => {
      const s = get();
      const m = s.sync?.manual.find((x) => sameMarkerSpot(x, measure, canon(s, measure, position)));
      return m ? get().removeMarkerById(m.id) : null;
    },

    updateMarker: (id, patch) =>
      commit((sync) => {
        const cur = sync.manual.find((m) => m.id === id);
        if (!cur) return { error: { ok: false, reason: "not-found", message: "That marker no longer exists." } as const };
        const next: ManualMarker = { ...cur, basis: "time" };
        if (patch.measure !== undefined) next.measure = patch.measure;
        if (patch.position !== undefined || patch.measure !== undefined) {
          const pos = canon(get(), next.measure, patch.position ?? markerPosition(cur));
          if (pos > 0) next.position = pos;
          else delete next.position;
        }
        if (patch.startSec !== undefined) next.startSec = Math.max(0, patch.startSec);
        if ("label" in patch) {
          const l = normalizeMarkerLabel(patch.label);
          if (l) next.label = l;
          else delete next.label;
        }
        return { sync: { ...sync, manual: sync.manual.filter((m) => m.id !== id) }, marker: next };
      }),

    removeMarkerById: (id) => {
      const sync = get().sync;
      const m = sync?.manual.find((x) => x.id === id) ?? null;
      if (!m) return null;
      editSync((s) => (s.sync ? withManual(s.sync, s.sync.manual.filter((x) => x.id !== id)) : null));
      return m;
    },

    restoreMarker: (m) => commit((sync) => ({ sync: { ...sync, manual: sync.manual.filter((x) => x.id !== m.id) }, marker: { ...m } })),

    revertMarker: (id) =>
      editSync((s) => {
        if (!s.sync) return null;
        const applied = appliedOf(s.sync).find((m) => m.id === id);
        const rest = s.sync.manual.filter((m) => m.id !== id);
        return withManual(s.sync, applied ? sortMarkers([...rest, { ...applied }]) : rest);
      }),

    restoreManual: (manual) => editSync((s) => (s.sync ? withManual(s.sync, sortMarkers(manual.map((m) => ({ ...m })))) : null)),

    replaceAuto: (sync) =>
      editSync((s) => {
        const infoMap = s.infoMap;
        const next = infoMap ? normalizeMarkers(sync, infoMap) : sync;
        return { ...next, manual: s.sync?.manual ?? next.manual };
      }),
  };
});

/**
 * Edits waiting on the autosave delay would be lost on tab close or reload.
 * On pagehide, send them with keepalive so the request outlives the page.
 */
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    const { projectId, display, sync, motifs } = useProject.getState();
    if (!projectId) return;
    if (pendingKinds.has("display") && display) void api.saveDisplay(projectId, display, { keepalive: true }).catch(() => {});
    if (pendingKinds.has("sync") && sync) void api.saveSync(projectId, sync, { keepalive: true }).catch(() => {});
    // browsers cap keepalive bodies at about 64 KB; a bigger map is sent without it (best effort)
    if (pendingKinds.has("motifs") && motifs) void api.saveMotifs(projectId, motifs, { keepalive: JSON.stringify(motifs).length < 60_000 }).catch(() => {});
    pendingKinds.delete("display");
    pendingKinds.delete("sync");
    pendingKinds.delete("motifs");
  });
}

/** Group targets that name a deleted group would apply to nothing, with no way to see or remove them. */
function dropDeadGroupTargets(display: DisplaySettings, live: Set<string>): DisplaySettings {
  const fix = (t: Target | undefined): Target | undefined => (t?.kind === "groups" ? { kind: "groups", ids: t.ids.filter((id) => live.has(id)) } : t);
  const transforms = display.transforms?.map((t) => ({ ...t, targets: fix(t.targets)! }));
  const movement = display.movement?.pullTargets ? { ...display.movement, pullTargets: fix(display.movement.pullTargets) } : display.movement;
  return { ...display, ...(transforms ? { transforms } : {}), ...(movement ? { movement } : {}) };
}
