import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { headObject } from "@/server/storage/keys";
import { MAX_UPLOAD_BYTES } from "@/server/storage/limits";
import type { ExportDto, ProjectDto, ProjectUrls, RegisterScoreResponse, UploadTarget } from "@/shared/api";
import type { ActivityItem, ProjectSummary } from "@/shared/domain";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { DEFAULT_SECTION_COLORS } from "@/shared/sections";
import type { SyncState } from "@/shared/sync";
import type { MotifMap } from "@/shared/motifs";
import { Client, putToS3, setupDatabase, signUp, teardown, TINY_MUSICXML, upload, waitForJob } from "./helpers";
import { newClip, newEffectClip } from "@/shared/effect-clips";

beforeAll(setupDatabase);
afterAll(teardown);

async function newProject(client: Client, title?: string): Promise<ProjectDto> {
  const res = await client.post<{ project: ProjectDto }>("/api/projects", title === undefined ? {} : { title });
  expect(res.status).toBe(201);
  return res.body.project;
}

const DISPLAY: DisplaySettings = {
  visibleParts: ["P1"],
  positions: { P1: { x: 0.3, y: 0.6 } },
  colors: { P1: "#ffcc00" },
  sectionColors: { ...DEFAULT_SECTION_COLORS },
  sections: { P1: "Strings" },
  showLabels: true,
  labelMode: "parts",
  reducedMotion: false,
  glowScale: 1.1,
};

const SYNC: SyncState = {
  method: "chroma-dtw",
  auto: [
    { n: 1, startSec: 0, confidence: 95 },
    { n: 2, startSec: 2.1, confidence: 71 },
  ],
  manual: [{ id: "m1", measure: 2, startSec: 2.0, createdAt: new Date().toISOString() }],
  averageConfidence: 83,
};

const MOTIFS: MotifMap = {
  version: 1,
  params: { threshold: 0.8, minNotes: 5, maxNotes: 17, minStatements: 3, maxSuggestions: 8 },
  motifs: [
    {
      id: "user-1",
      name: "Opening",
      source: "user",
      signature: "2,2|0",
      tokens: [
        { interval: 2, rhythm: 0 },
        { interval: 2, rhythm: 0 },
      ],
      referencePitch: 60,
      status: "accepted",
      occurrences: [
        {
          id: "P1.1:0",
          partId: "P1",
          staff: 1,
          noteIndices: [0, 1, 2],
          startTime: 0,
          endTime: 1.5,
          startMeasure: 1,
          endMeasure: 1,
          transposition: 0,
          similarity: 1,
          statementId: "s1",
          status: "accepted",
        },
      ],
    },
  ],
};

describe("projects CRUD", () => {
  it("creates, lists, reads, patches and deletes", async () => {
    const { client } = await signUp();
    const empty = await client.get<{ projects: ProjectSummary[] }>("/api/projects");
    expect(empty.body.projects).toEqual([]);

    const untitled = await newProject(client);
    expect(untitled).toMatchObject({
      title: "Untitled project",
      stage: "import",
      status: "importing",
      hasRecording: false,
      parts: 0,
      exports: 0,
      programIds: [],
      thumbnail: [],
      scoreKey: null,
      sync: null,
      display: null,
      motifs: null,
    });
    expect(untitled.id).toMatch(/^\d+$/);

    const named = await newProject(client, "Symphony No. 5");
    const list = await client.get<{ projects: ProjectSummary[] }>("/api/projects");
    expect(list.body.projects.map((p) => p.id)).toEqual([named.id, untitled.id]);
    // Summaries do not carry the heavy fields.
    expect(list.body.projects[0]).not.toHaveProperty("sync");

    const patched = await client.patch<{ project: ProjectDto }>(`/api/projects/${untitled.id}`, {
      title: "Jupiter",
      subtitle: "from The Planets",
      composer: "Gustav Holst",
      movement: "IV",
      stage: "customize",
    });
    expect(patched.status).toBe(200);
    expect(patched.body.project).toMatchObject({
      title: "Jupiter",
      subtitle: "from The Planets",
      composer: "Gustav Holst",
      movement: "IV",
      stage: "customize",
    });
    // Patched project moves to the top.
    const reordered = await client.get<{ projects: ProjectSummary[] }>("/api/projects");
    expect(reordered.body.projects[0]!.id).toBe(untitled.id);

    const cleared = await client.patch<{ project: ProjectDto }>(`/api/projects/${untitled.id}`, { subtitle: null });
    expect(cleared.body.project.subtitle).toBeUndefined();

    for (const body of [{ title: "" }, { stage: "mixing" }, { programIds: "1" }, { programIds: ["abc"] }]) {
      expect((await client.patch(`/api/projects/${untitled.id}`, body)).status, JSON.stringify(body)).toBe(400);
    }

    expect((await client.delete(`/api/projects/${untitled.id}`)).status).toBe(204);
    expect((await client.get(`/api/projects/${untitled.id}`)).status).toBe(404);
    expect((await client.delete(`/api/projects/${untitled.id}`)).status).toBe(404);
    expect((await client.get("/api/projects/not-a-number")).status).toBe(404);
  });
});

describe("uploads", () => {
  it("presigns per kind with a content-type allowlist and the project prefix", async () => {
    const { client, userId } = await signUp();
    const project = await newProject(client);

    const ok: Array<[string, string]> = [
      ["score", "application/vnd.recordare.musicxml+xml"],
      ["score", "application/vnd.recordare.musicxml"],
      ["score", "application/xml"],
      ["score", "text/xml"],
      ["score", "application/octet-stream"],
      ["audio", "audio/mpeg"],
      ["audio", "audio/wav"],
      ["export", "video/mp4"],
      ["export", "application/zip"],
    ];
    for (const [kind, contentType] of ok) {
      const res = await client.post<UploadTarget>("/api/uploads", { kind, filename: "My File.bin", contentType, projectId: project.id, bytes: 1234 });
      expect(res.status, `${kind} ${contentType}`).toBe(200);
      const folder = kind === "export" ? "exports" : kind;
      expect(res.body.key).toMatch(new RegExp(`^users/${userId}/projects/${project.id}/${folder}/[0-9a-f-]{36}-my-file\\.bin$`));
      expect(res.body.uploadUrl).toContain(encodeURIComponent(res.body.key).replace(/%2F/g, "/"));
      expect(res.body.expiresInSeconds).toBe(900);
      // the size is part of the signature, so S3 refuses a body of any other length
      expect(new URL(res.body.uploadUrl).searchParams.get("X-Amz-SignedHeaders")).toContain("content-length");
    }

    const rejected: Array<Record<string, unknown>> = [
      { kind: "score", filename: "x.mp3", contentType: "audio/mpeg", projectId: project.id, bytes: 10 },
      { kind: "audio", filename: "x.xml", contentType: "text/xml", projectId: project.id, bytes: 10 },
      { kind: "audio", filename: "x.html", contentType: "text/html", projectId: project.id, bytes: 10 },
      { kind: "export", filename: "x.mov", contentType: "video/quicktime", projectId: project.id, bytes: 10 },
      { kind: "project", filename: "x.ovproj", contentType: "application/zip", projectId: project.id, bytes: 10 },
      { kind: "avatar", filename: "x.png", contentType: "image/png", projectId: project.id, bytes: 10 },
      { kind: "score", filename: "x.xml", contentType: "text/xml", bytes: 10 },
      { kind: "score", filename: "", contentType: "text/xml", projectId: project.id, bytes: 10 },
      // the size is required, positive and whole
      { kind: "score", filename: "x.xml", contentType: "text/xml", projectId: project.id },
      { kind: "score", filename: "x.xml", contentType: "text/xml", projectId: project.id, bytes: 0 },
      { kind: "score", filename: "x.xml", contentType: "text/xml", projectId: project.id, bytes: 10.5 },
      { kind: "score", filename: "x.xml", contentType: "text/xml", projectId: project.id, bytes: "10" },
    ];
    for (const body of rejected) {
      expect((await client.post("/api/uploads", body)).status, JSON.stringify(body)).toBe(400);
    }

    // Someone else's project: 404, never a URL.
    const other = await signUp();
    const res = await other.client.post("/api/uploads", { kind: "score", filename: "x.xml", contentType: "text/xml", projectId: project.id, bytes: 10 });
    expect(res.status).toBe(404);
  });

  it("refuses a file over the limit for its kind, before signing and again at registration", async () => {
    const { client } = await signUp();
    const project = await newProject(client);
    const MB = 1024 * 1024;
    const over: Array<[string, string, number]> = [
      ["score", "text/xml", 50 * MB + 1],
      ["audio", "audio/mpeg", 500 * MB + 1],
      ["export", "video/mp4", 2048 * MB + 1],
    ];
    for (const [kind, contentType, bytes] of over) {
      const res = await client.post<{ code: string }>("/api/uploads", { kind, filename: "big.bin", contentType, projectId: project.id, bytes });
      expect(res.status, kind).toBe(413);
      expect(res.body.code).toBe("too_large");
      expect((await client.post("/api/uploads", { kind, filename: "big.bin", contentType, projectId: project.id, bytes: bytes - 1 })).status, kind).toBe(200);
    }

    // An export that is over the limit once it sits in storage is deleted, not recorded.
    // (The limit is lowered for this check: nobody uploads 2 GB in a test.)
    const limits = MAX_UPLOAD_BYTES as { export: number };
    const real = limits.export;
    const key = await upload(client, { kind: "export", filename: "big.mp4", contentType: "video/mp4", projectId: project.id }, new Uint8Array(64));
    limits.export = 32;
    try {
      const res = await client.post<{ code: string }>(`/api/projects/${project.id}/exports`, { kind: "mp4", filename: "big.mp4", key });
      expect(res.status).toBe(413);
      expect(res.body.code).toBe("too_large");
    } finally {
      limits.export = real;
    }
    expect(await headObject(key)).toBeNull();
    expect((await client.get<{ exports: ExportDto[] }>(`/api/projects/${project.id}/exports`)).body.exports).toEqual([]);
  });

  it("mints a key that registers for a filename with repeated dots", async () => {
    const { client } = await signUp();
    const project = await newProject(client);
    const key = await upload(client, { kind: "score", filename: "My..Score...v2.musicxml", contentType: "text/xml", projectId: project.id }, TINY_MUSICXML);
    expect(key).toMatch(/-my\.score\.v2\.musicxml$/);
    const reg = await client.post<RegisterScoreResponse>(`/api/projects/${project.id}/score`, { key, filename: "My..Score...v2.musicxml" });
    expect(reg.status).toBe(202);
    await waitForJob(client, reg.body.job.id);
  });
});

describe("score registration and the parse-score job", () => {
  it("registers an uploaded score, runs the job to a terminal state, and keeps the project consistent", async () => {
    const { client, userId } = await signUp();
    const project = await newProject(client);
    const key = await upload(
      client,
      { kind: "score", filename: "test-piece.musicxml", contentType: "application/vnd.recordare.musicxml+xml", projectId: project.id },
      TINY_MUSICXML,
    );

    const reg = await client.post<RegisterScoreResponse>(`/api/projects/${project.id}/score`, { key, filename: "test-piece.musicxml" });
    expect(reg.status).toBe(202);
    expect(reg.body.job).toMatchObject({ kind: "parse-score", status: "running" });
    expect(reg.body.job.id).toMatch(/^\d+$/);
    expect(reg.body.project).toMatchObject({ scoreKey: key, scoreName: "test-piece.musicxml", parseJobId: reg.body.job.id });

    const job = await waitForJob(client, reg.body.job.id);
    const after = (await client.get<{ project: ProjectDto }>(`/api/projects/${project.id}`)).body.project;

    expect(job.status, job.error).toBe("succeeded");
    {
      expect(job.progress).toBe(1);
      expect(job.result).toMatchObject({ parts: after.parts, measures: after.measures });
      expect(after.status).toBe("ready");
      expect(after.parts).toBeGreaterThan(0);
      expect(after.infoMapKey).toBe(`users/${userId}/projects/${project.id}/info-map-${job.id}.json`);
      expect(after.display?.visibleParts.length).toBe(after.parts);
      const urls = (await client.get<ProjectUrls>(`/api/projects/${project.id}/urls`)).body;
      const infoMap = (await (await fetch(urls.infoMap!)).json()) as InfoMap;
      expect(infoMap.instruments.length).toBe(after.parts);
    }

    // The score itself can be downloaded back, byte for byte.
    const urls = (await client.get<ProjectUrls>(`/api/projects/${project.id}/urls`)).body;
    expect(await (await fetch(urls.score!)).text()).toBe(TINY_MUSICXML);
    expect(urls.audio).toBeNull();

    const activity = (await client.get<{ activity: ActivityItem[] }>("/api/activity")).body.activity;
    expect(activity[0]).toMatchObject({ kind: "import", projectId: project.id });
  });

  it("rejects keys outside the project's score folder and unknown uploads", async () => {
    const a = await signUp();
    const b = await signUp();
    const projectA = await newProject(a.client);
    const projectB = await newProject(b.client);
    const keyB = await upload(
      b.client,
      { kind: "score", filename: "b.xml", contentType: "text/xml", projectId: projectB.id },
      TINY_MUSICXML,
    );
    const audioKeyA = await upload(
      a.client,
      { kind: "audio", filename: "a.mp3", contentType: "audio/mpeg", projectId: projectA.id },
      new Uint8Array(10),
    );

    // B's key on A's project: 403 (the prefix check).
    expect((await a.client.post(`/api/projects/${projectA.id}/score`, { key: keyB, filename: "b.xml" })).status).toBe(403);
    // A's own audio key used as a score: 403.
    expect((await a.client.post(`/api/projects/${projectA.id}/score`, { key: audioKeyA, filename: "a.xml" })).status).toBe(403);
    // Path tricks: 403.
    const tricky = `users/${a.userId}/projects/${projectA.id}/score/../../../../users/${b.userId}/x`;
    expect((await a.client.post(`/api/projects/${projectA.id}/score`, { key: tricky, filename: "x.xml" })).status).toBe(403);
    // Well-formed key that was never uploaded: 400.
    const ghost = `users/${a.userId}/projects/${projectA.id}/score/00000000-0000-0000-0000-000000000000-ghost.xml`;
    expect((await a.client.post(`/api/projects/${projectA.id}/score`, { key: ghost, filename: "ghost.xml" })).status).toBe(400);
    // Missing fields: 400.
    expect((await a.client.post(`/api/projects/${projectA.id}/score`, { filename: "x.xml" })).status).toBe(400);
  });
});

describe("audio, sync and display", () => {
  it("registers a recording, round-trips sync and display, and removes the recording", async () => {
    const { client } = await signUp();
    const project = await newProject(client, "With audio");
    const bytes = new Uint8Array(4096).map((_, i) => i % 251);
    const key = await upload(client, { kind: "audio", filename: "Take 1.mp3", contentType: "audio/mpeg", projectId: project.id }, bytes);
    const peaks = Array.from({ length: 420 }, (_, i) => (i % 10) / 10);

    const reg = await client.post<{ project: ProjectDto }>(`/api/projects/${project.id}/audio`, {
      key,
      filename: "Take 1.mp3",
      durationSec: 12.4,
      peaks,
    });
    expect(reg.status).toBe(200);
    expect(reg.body.project).toMatchObject({
      hasRecording: true,
      recordingName: "Take 1.mp3",
      audioKey: key,
      stage: "sync",
      sync: null,
    });
    expect(reg.body.project.audioFileId).toMatch(/^\d+$/);
    expect(reg.body.project.audioPeaks).toHaveLength(420);

    // The recording streams back from S3 unchanged.
    const urls = (await client.get<ProjectUrls>(`/api/projects/${project.id}/urls`)).body;
    expect(new Uint8Array(await (await fetch(urls.audio!)).arrayBuffer())).toEqual(bytes);

    // Sync round trip.
    const sync = await client.put<{ project: ProjectDto }>(`/api/projects/${project.id}/sync`, SYNC);
    expect(sync.status).toBe(200);
    expect(sync.body.project.sync).toEqual(SYNC);
    expect(sync.body.project.averageConfidence).toBe(83);
    expect((await client.get<{ project: ProjectDto }>(`/api/projects/${project.id}`)).body.project.sync).toEqual(SYNC);
    for (const bad of [{ ...SYNC, auto: "x" }, { ...SYNC, averageConfidence: 140 }, { ...SYNC, auto: [{ n: 1 }] }, [SYNC]]) {
      expect((await client.put(`/api/projects/${project.id}/sync`, bad)).status).toBe(400);
    }

    // Display round trip.
    const display = await client.put<{ project: ProjectDto }>(`/api/projects/${project.id}/display`, DISPLAY);
    expect(display.status).toBe(200);
    expect(display.body.project.display).toEqual(DISPLAY);
    // showMotifs is optional (absent = on) and must be a boolean when present.
    const withMotifs = await client.put<{ project: ProjectDto }>(`/api/projects/${project.id}/display`, { ...DISPLAY, showMotifs: false });
    expect(withMotifs.status).toBe(200);
    expect(withMotifs.body.project.display?.showMotifs).toBe(false);
    // motifEffects is optional and checked; unknown keys are dropped
    const effects = { reach: "medium", fadeOverGlows: false, meetOnDoublings: true, styles: { m1: { preset: "shards", color: "rose", junk: 1 } } };
    const withEffects = await client.put<{ project: ProjectDto }>(`/api/projects/${project.id}/display`, { ...DISPLAY, motifEffects: effects });
    expect(withEffects.status).toBe(200);
    expect(withEffects.body.project.display?.motifEffects).toEqual({ ...effects, styles: { m1: { preset: "shards", color: "rose" } } });
    await client.put(`/api/projects/${project.id}/display`, DISPLAY);
    for (const bad of [{ ...DISPLAY, motifEffects: { ...effects, reach: "far" } }, { ...DISPLAY, motifEffects: { ...effects, styles: { m1: { color: "#ff0000" } } } }]) {
      expect((await client.put(`/api/projects/${project.id}/display`, bad)).status).toBe(400);
    }
    // effect clips (ADR 0036) are optional and checked; unknown keys are dropped
    const clip = newClip({ id: "c1", name: "Effect 1", start: { bar: 1, beat: 1 }, end: { bar: 3, beat: 1 }, parts: ["P1"] });
    const withClips = await client.put<{ project: ProjectDto }>(`/api/projects/${project.id}/display`, { ...DISPLAY, motifMode: "clips", effectClips: [{ ...clip, junk: 1 }] });
    expect(withClips.status).toBe(200);
    expect(withClips.body.project.display).toMatchObject({ motifMode: "clips", effectClips: [clip] });
    await client.put(`/api/projects/${project.id}/display`, DISPLAY);
    for (const bad of [{ ...DISPLAY, motifMode: "sometimes" }, { ...DISPLAY, effectClips: [{ ...clip, look: { color: "#ff0000" } }] }, { ...DISPLAY, effectClips: {} }]) {
      expect((await client.put(`/api/projects/${project.id}/display`, bad)).status).toBe(400);
    }
    // spotlight, rhythm line and pitch trail clips (ADR 0038)
    const span = { start: { bar: 1, beat: 1 }, end: { bar: 3, beat: 1 } };
    const newTypes = [
      newEffectClip("spotlight", { id: "s1", name: "Spot", ...span, parts: ["P1"] }),
      newEffectClip("rhythm-line", { id: "r1", name: "Line", ...span, parts: [] }),
      { ...newEffectClip("pitch-trail", { id: "t1", name: "Trail", ...span, parts: ["P1"] }), heads: { P1: { dx: 0.1, dy: -0.05 } } },
    ];
    const withNewTypes = await client.put<{ project: ProjectDto }>(`/api/projects/${project.id}/display`, { ...DISPLAY, motifMode: "clips", effectClips: newTypes });
    expect(withNewTypes.status).toBe(200);
    expect(withNewTypes.body.project.display?.effectClips).toEqual(newTypes);
    expect((await client.put(`/api/projects/${project.id}/display`, { ...DISPLAY, effectClips: [{ ...newTypes[1], accent: "loud" }] })).status).toBe(400);
    await client.put(`/api/projects/${project.id}/display`, DISPLAY);
    for (const bad of [{ ...DISPLAY, glowScale: 3 }, { ...DISPLAY, positions: [] }, { ...DISPLAY, sections: { P1: "Choir" } }, { ...DISPLAY, showMotifs: "yes" }]) {
      expect((await client.put(`/api/projects/${project.id}/display`, bad)).status).toBe(400);
    }
    // Customize setup state (ADR 0027): optional, checked when present.
    const withLayout: DisplaySettings = { ...DISPLAY, layout: { style: "standard", preset: "chamber-group", confirmed: true } };
    const laid = await client.put<{ project: ProjectDto }>(`/api/projects/${project.id}/display`, withLayout);
    expect(laid.status).toBe(200);
    expect(laid.body.project.display?.layout).toEqual(withLayout.layout);
    for (const layout of [[], { style: "fancy", preset: "symphony", confirmed: true }, { style: "standard", preset: "marching-band", confirmed: true }, { style: "standard", preset: "symphony", confirmed: "yes" }]) {
      expect((await client.put(`/api/projects/${project.id}/display`, { ...DISPLAY, layout })).status).toBe(400);
    }
    // Display edits log at most one "edit" line per 10 minutes.
    await client.put(`/api/projects/${project.id}/display`, { ...DISPLAY, glowScale: 1.2 });
    const activity = (await client.get<{ activity: ActivityItem[] }>("/api/activity")).body.activity;
    expect(activity.filter((a) => a.kind === "edit")).toHaveLength(1);
    expect(activity.some((a) => a.kind === "sync")).toBe(true);

    // A new recording clears sync.
    const key2 = await upload(client, { kind: "audio", filename: "Take 2.mp3", contentType: "audio/mpeg", projectId: project.id }, bytes);
    const reg2 = await client.post<{ project: ProjectDto }>(`/api/projects/${project.id}/audio`, { key: key2, filename: "Take 2.mp3", durationSec: 12 });
    expect(reg2.body.project).toMatchObject({ recordingName: "Take 2.mp3", sync: null, audioPeaks: null });
    const oldGone = await fetch(urls.audio!);
    await oldGone.arrayBuffer();
    expect(oldGone.status).toBe(404);

    // Remove the recording.
    const removed = await client.delete<{ project: ProjectDto }>(`/api/projects/${project.id}/audio`);
    expect(removed.status).toBe(200);
    expect(removed.body.project).toMatchObject({ hasRecording: false, audioKey: null, audioFileId: null, sync: null, stage: "customize" });
    expect(removed.body.project.recordingName).toBeUndefined();

    // Bad audio bodies.
    expect((await client.post(`/api/projects/${project.id}/audio`, { key: key2, filename: "x.mp3", durationSec: -1 })).status).toBe(400);
    expect((await client.post(`/api/projects/${project.id}/audio`, { key: key2, filename: "x.mp3", durationSec: 3, peaks: [2] })).status).toBe(400);
  });
});

describe("motifs", () => {
  it("round-trips the motif map, rejects bad shapes, and clears it when the score is replaced", async () => {
    const { client } = await signUp();
    const project = await newProject(client, "Motifs");

    const saved = await client.put<{ project: ProjectDto }>(`/api/projects/${project.id}/motifs`, { ...MOTIFS, extra: "dropped" });
    expect(saved.status).toBe(200);
    expect(saved.body.project.motifs).toEqual(MOTIFS);
    expect((await client.get<{ project: ProjectDto }>(`/api/projects/${project.id}`)).body.project.motifs).toEqual(MOTIFS);

    const motif = MOTIFS.motifs[0];
    for (const bad of [
      { ...MOTIFS, version: 2 },
      { ...MOTIFS, motifs: "x" },
      { ...MOTIFS, params: { ...MOTIFS.params, threshold: 3 } },
      { ...MOTIFS, motifs: [{ ...motif, status: "maybe" }] },
      { ...MOTIFS, motifs: [{ ...motif, occurrences: [{ ...motif.occurrences[0], similarity: 2 }] }] },
      [MOTIFS],
    ]) {
      expect((await client.put(`/api/projects/${project.id}/motifs`, bad)).status, JSON.stringify(bad).slice(0, 80)).toBe(400);
    }

    // The first score keeps the motifs (nothing to replace) ...
    const first = await upload(client, { kind: "score", filename: "a.musicxml", contentType: "text/xml", projectId: project.id }, TINY_MUSICXML);
    const reg1 = await client.post<RegisterScoreResponse>(`/api/projects/${project.id}/score`, { key: first, filename: "a.musicxml" });
    await waitForJob(client, reg1.body.job.id);
    expect((await client.get<{ project: ProjectDto }>(`/api/projects/${project.id}`)).body.project.motifs).toEqual(MOTIFS);

    // ... a replacement score clears them: occurrences point at the old notes.
    const second = await upload(client, { kind: "score", filename: "b.musicxml", contentType: "text/xml", projectId: project.id }, TINY_MUSICXML);
    const reg2 = await client.post<RegisterScoreResponse>(`/api/projects/${project.id}/score`, { key: second, filename: "b.musicxml" });
    expect(reg2.body.project.motifs).toBeNull();
    await waitForJob(client, reg2.body.job.id);
  });
});

describe("exports", () => {
  it("registers exports, lists them newest first, and signs downloads", async () => {
    const { client } = await signUp();
    const project = await newProject(client, "Exported");
    const mp4 = new Uint8Array(2048).fill(9);
    const mp4Key = await upload(client, { kind: "export", filename: "Exported 1080p.mp4", contentType: "video/mp4", projectId: project.id }, mp4);
    const reg = await client.post<{ export: ExportDto }>(`/api/projects/${project.id}/exports`, {
      kind: "mp4",
      filename: "Exported 1080p.mp4",
      key: mp4Key,
      bytes: 0,
      resolution: "1080p",
      frameRate: 60,
    });
    expect(reg.status).toBe(201);
    expect(reg.body.export).toMatchObject({
      projectId: project.id,
      kind: "mp4",
      filename: "Exported 1080p.mp4",
      key: mp4Key,
      bytes: 2048,
      resolution: "1080p",
      frameRate: 60,
    });

    const zipKey = await upload(client, { kind: "export", filename: "Exported.ovproj", contentType: "application/zip", projectId: project.id }, "PK");
    const reg2 = await client.post<{ export: ExportDto }>(`/api/projects/${project.id}/exports`, {
      kind: "project",
      filename: "Exported.ovproj",
      key: zipKey,
      bytes: 999,
    });
    expect(reg2.body.export).toMatchObject({ kind: "project", bytes: 2, resolution: null, frameRate: null });

    const list = (await client.get<{ exports: ExportDto[] }>(`/api/projects/${project.id}/exports`)).body.exports;
    expect(list.map((e) => e.id)).toEqual([reg2.body.export.id, reg.body.export.id]);

    const summary = (await client.get<{ project: ProjectDto }>(`/api/projects/${project.id}`)).body.project;
    expect(summary.exports).toBe(2);

    const url = (await client.get<{ url: string }>(`/api/exports/${reg.body.export.id}/download-url`)).body.url;
    const dl = await fetch(url);
    expect(new Uint8Array(await dl.arrayBuffer())).toEqual(mp4);
    expect(dl.headers.get("content-disposition")).toContain('attachment; filename="Exported 1080p.mp4"');

    // Duplicate key: 409. Foreign-folder key: 403. Bad kind: 400.
    expect((await client.post(`/api/projects/${project.id}/exports`, { kind: "mp4", filename: "a.mp4", key: mp4Key })).status).toBe(409);
    const scoreKey = await upload(client, { kind: "score", filename: "s.xml", contentType: "text/xml", projectId: project.id }, "<x/>");
    expect((await client.post(`/api/projects/${project.id}/exports`, { kind: "mp4", filename: "s.mp4", key: scoreKey })).status).toBe(403);
    expect((await client.post(`/api/projects/${project.id}/exports`, { kind: "gif", filename: "a.gif", key: mp4Key })).status).toBe(400);

    const activity = (await client.get<{ activity: ActivityItem[] }>("/api/activity")).body.activity;
    expect(activity.filter((a) => a.kind === "export").map((a) => a.text)).toEqual(["Saved a project file", "Exported MP4 (1080p, 60 fps)"]);
  });
});

describe("isolation between users", () => {
  it("never shows or changes another user's project, recording, export or job", async () => {
    const a = await signUp("Owner");
    const b = await signUp("Intruder");
    const project = await newProject(a.client, "Private");
    const audioKey = await upload(a.client, { kind: "audio", filename: "a.mp3", contentType: "audio/mpeg", projectId: project.id }, new Uint8Array(64));
    await a.client.post(`/api/projects/${project.id}/audio`, { key: audioKey, filename: "a.mp3", durationSec: 1 });
    const scoreKey = await upload(a.client, { kind: "score", filename: "a.xml", contentType: "text/xml", projectId: project.id }, TINY_MUSICXML);
    const reg = await a.client.post<RegisterScoreResponse>(`/api/projects/${project.id}/score`, { key: scoreKey, filename: "a.xml" });
    const exportKey = await upload(a.client, { kind: "export", filename: "a.mp4", contentType: "video/mp4", projectId: project.id }, new Uint8Array(8));
    const exp = await a.client.post<{ export: ExportDto }>(`/api/projects/${project.id}/exports`, { kind: "mp4", filename: "a.mp4", key: exportKey });
    await waitForJob(a.client, reg.body.job.id);
    const before = (await a.client.get<{ project: ProjectDto }>(`/api/projects/${project.id}`)).body.project;

    const id = project.id;
    const attempts: Array<[string, string, unknown?]> = [
      ["GET", `/api/projects/${id}`],
      ["PATCH", `/api/projects/${id}`, { title: "Mine now" }],
      ["DELETE", `/api/projects/${id}`],
      ["GET", `/api/projects/${id}/urls`],
      ["PUT", `/api/projects/${id}/sync`, SYNC],
      ["PUT", `/api/projects/${id}/display`, DISPLAY],
      ["PUT", `/api/projects/${id}/motifs`, MOTIFS],
      ["DELETE", `/api/projects/${id}/audio`],
      ["POST", `/api/projects/${id}/score`, { key: scoreKey, filename: "a.xml" }],
      ["POST", `/api/projects/${id}/audio`, { key: audioKey, filename: "a.mp3", durationSec: 1 }],
      ["GET", `/api/projects/${id}/exports`],
      ["POST", `/api/projects/${id}/exports`, { kind: "mp4", filename: "a.mp4", key: exportKey }],
      ["GET", `/api/exports/${exp.body.export.id}/download-url`],
      ["GET", `/api/jobs/${reg.body.job.id}`],
    ];
    for (const [method, path, body] of attempts) {
      const res = await b.client.request(method, path, body);
      expect(res.status, `${method} ${path}`).toBe(404);
    }
    expect((await b.client.get<{ projects: ProjectSummary[] }>("/api/projects")).body.projects).toEqual([]);
    expect((await b.client.get<{ activity: ActivityItem[] }>("/api/activity")).body.activity).toEqual([]);

    // B cannot pull A's project into a program either.
    const prog = await b.client.post<{ program: { id: string } }>("/api/programs", { name: "Heist" });
    expect((await b.client.patch(`/api/programs/${prog.body.program.id}`, { projectIds: [id] })).status).toBe(404);

    // Nothing changed for A.
    const mine = (await a.client.get<{ project: ProjectDto }>(`/api/projects/${id}`)).body.project;
    expect(mine).toEqual(before);
    expect(mine).toMatchObject({ hasRecording: true, sync: null, exports: 1 });
    expect((await a.client.get(`/api/exports/${exp.body.export.id}/download-url`)).status).toBe(200);
  });
});

describe("project deletion", () => {
  it("removes the rows and every object under the project prefix", async () => {
    const { client } = await signUp();
    const project = await newProject(client);
    const audioKey = await upload(client, { kind: "audio", filename: "d.mp3", contentType: "audio/mpeg", projectId: project.id }, new Uint8Array(32));
    await client.post(`/api/projects/${project.id}/audio`, { key: audioKey, filename: "d.mp3", durationSec: 1 });
    const exportKey = await upload(client, { kind: "export", filename: "d.mp4", contentType: "video/mp4", projectId: project.id }, new Uint8Array(32));
    await client.post(`/api/projects/${project.id}/exports`, { kind: "mp4", filename: "d.mp4", key: exportKey });
    // An upload that was never registered still lives under the prefix.
    const target = await client.post<UploadTarget>("/api/uploads", { kind: "score", filename: "orphan.xml", contentType: "text/xml", projectId: project.id, bytes: 4 });
    expect(await putToS3(target.body.uploadUrl, "<x/>", "text/xml")).toBe(200);
    const urls = (await client.get<ProjectUrls>(`/api/projects/${project.id}/urls`)).body;

    expect((await client.delete(`/api/projects/${project.id}`)).status).toBe(204);
    const audio = await fetch(urls.audio!);
    await audio.arrayBuffer();
    expect(audio.status).toBe(404);
    expect((await client.get<{ projects: ProjectSummary[] }>("/api/projects")).body.projects).toEqual([]);
    // Recording row went with it.
    const usage = (await client.get<{ recordings: { count: number }; exports: { count: number } }>("/api/me/usage")).body;
    expect(usage.recordings.count).toBe(0);
    expect(usage.exports.count).toBe(0);
  });
});
