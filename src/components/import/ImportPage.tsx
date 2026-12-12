"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, AudioLines, Check, FolderOpen, Music2, RefreshCw, Sparkles } from "lucide-react";
import type { AudioUploadResult, Job, OpenProjectResult, ParseScoreResult } from "@/shared/jobs";
import { api } from "@/lib/api";
import { useSession } from "@/lib/auth/session";
import { useProject } from "@/lib/store/project";
import { usePlayback } from "@/lib/store/playback";
import { cx, formatBytes, formatTime } from "@/lib/utils/format";
import { Aurora } from "@/components/brand/Aurora";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Tooltip } from "@/components/ui/Tooltip";
import { Waveform } from "@/components/music/Waveform";
import { InfoTip, JobLine, ProgressLine } from "@/components/export/shared";
import { Dropzone, hasExtension } from "./Dropzone";
import { forgetJob, isRunning, useProjectJob } from "./projectJobs";

export const SCORE_EXT = [".musicxml", ".xml", ".mxl"];
export const AUDIO_EXT = [".mp3"];
export const PROJECT_EXT = [".ovproj"];

export const SCORE_TYPE_ERROR = "That isn't a MusicXML file. Choose a .musicxml, .xml or .mxl export from your notation software.";
export const AUDIO_TYPE_ERROR = "That isn't an MP3. Other audio formats come in a later phase.";
export const PROJECT_TYPE_ERROR = "That isn't a project file. Choose a .ovproj file saved from Export.";

type Phase = "empty" | "processing" | "done" | "failed";

interface ScoreFacts {
  title: string;
  composer: string;
  movement: string;
  parts: number;
  measures: number;
  durationSec: number;
  warnings: string[];
}

/* ------------------------------------------------------------------ */
/* One upload slot: a picked file, a remembered job, a type error      */
/* ------------------------------------------------------------------ */

function useUpload<T>({
  jobKey,
  start,
  allowed,
  typeMessage,
  onSucceeded,
}: {
  jobKey: string;
  start: (file: File) => Promise<Job<T>>;
  allowed: string[];
  typeMessage: string;
  onSucceeded: (job: Job<T>) => void | Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  /** name shown when the slot was filled by an action instead of a local file (the sample files) */
  const [label, setLabel] = useState<string | null>(null);
  const [typeError, setTypeError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const { job, start: startJob, clear } = useProjectJob<T>(jobKey, { onSucceeded });

  /** Fill the slot from an API action rather than a picked file. */
  const submitWith = async (name: string, run: () => Promise<Job<T>>) => {
    setFile(null);
    setLabel(name);
    setTypeError(null);
    setStartError(null);
    try {
      await startJob(run);
    } catch (err) {
      setStartError(err instanceof Error ? err.message : "That could not start.");
    }
  };

  const submit = async (f: File) => {
    setFile(f);
    setLabel(null);
    setStartError(null);
    if (!hasExtension(f.name, allowed)) {
      clear();
      setTypeError(typeMessage);
      return;
    }
    setTypeError(null);
    try {
      await startJob(() => start(f));
    } catch (err) {
      setStartError(err instanceof Error ? err.message : "The upload could not start.");
    }
  };
  const retry = file && !typeError ? () => void submit(file) : undefined;

  return { file, label, job, typeError, startError, submit, submitWith, retry };
}

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */

export function ImportPage({ projectId }: { projectId: string }) {
  const router = useRouter();
  const summary = useProject((s) => s.summary);
  const infoMap = useProject((s) => s.infoMap);
  const refresh = useProject((s) => s.refresh);
  const setStage = useProject((s) => s.setStage);

  const onScoreDone = useCallback(() => refresh(), [refresh]);
  const onAudioDone = useCallback(() => {
    // a new recording invalidates the old alignment; Sync starts a fresh one
    forgetJob(`${projectId}:align`);
    return refresh();
  }, [projectId, refresh]);

  const score = useUpload<ParseScoreResult>({
    jobKey: `${projectId}:score`,
    start: (f) => api.uploadScore(projectId, f),
    allowed: SCORE_EXT,
    typeMessage: SCORE_TYPE_ERROR,
    onSucceeded: onScoreDone,
  });
  const audio = useUpload<AudioUploadResult>({
    jobKey: `${projectId}:audio`,
    start: (f) => api.uploadAudio(projectId, f),
    allowed: AUDIO_EXT,
    typeMessage: AUDIO_TYPE_ERROR,
    onSucceeded: onAudioDone,
  });

  // off when the server runs with SAMPLE_PROJECT=off (the route is a 404 then)
  const sampleEnabled = useSession((s) => s.sampleEnabled);
  const fillWithSample = () => {
    // a new recording invalidates the old alignment; Sync starts a fresh one
    forgetJob(`${projectId}:align`);
    void score.submitWith(SAMPLE_SCORE_NAME, () => api.addSampleFiles(projectId));
  };

  const hasScore = Boolean(summary?.scoreName);
  // A parse that started on an earlier visit (no local job): the server reports it.
  const serverParsing = !score.job && hasScore && summary?.status === "importing";
  const serverFailed = !score.job && hasScore && summary?.status === "failed";

  useEffect(() => {
    if (!serverParsing) return;
    const t = setInterval(() => void refresh(), 2000);
    return () => clearInterval(t);
  }, [serverParsing, refresh]);

  const scorePhase: Phase = score.typeError || score.startError
    ? "failed"
    : score.job
      ? score.job.status === "succeeded"
        ? "done"
        : score.job.status === "failed"
          ? "failed"
          : "processing"
      : serverParsing
        ? "processing"
        : serverFailed
          ? "failed"
          : hasScore && infoMap
            ? "done"
            : "empty";

  const audioPhase: Phase = audio.typeError || audio.startError
    ? "failed"
    : audio.job
      ? audio.job.status === "succeeded"
        ? "done"
        : audio.job.status === "failed"
          ? "failed"
          : "processing"
      : summary?.hasRecording
        ? "done"
        : "empty";

  const facts: ScoreFacts | null =
    score.job?.status === "succeeded" && score.job.result
      ? score.job.result
      : summary && scorePhase === "done"
        ? {
            title: summary.title,
            composer: summary.composer,
            movement: summary.movement,
            parts: summary.parts,
            measures: summary.measures,
            durationSec: summary.durationSec,
            warnings: infoMap?.warnings ?? [],
          }
        : null;

  const hasRecording = audioPhase === "done" && Boolean(summary?.hasRecording || audio.job?.status === "succeeded");
  const canContinue = scorePhase === "done" && audioPhase !== "processing" && Boolean(infoMap);
  const next = hasRecording ? "sync" : "customize";

  const goNext = () => {
    if (!canContinue) return;
    setStage(next);
    router.push(`/projects/${projectId}/${next}`);
  };

  return (
    <div className="fade-up mx-auto max-w-[960px]">
      {/* the step rail names the page, and the score tile carries the piece's name */}
      <PageHeader title="Add the score and recording" quiet />

      <div className="grid gap-5 md:grid-cols-2">
        <ScoreCard
          upload={score}
          phase={scorePhase}
          name={score.file?.name ?? score.label ?? summary?.scoreName ?? ""}
          facts={facts}
          serverMessage={serverParsing ? (summary?.statusDetail ?? "Parsing score") : null}
          serverError={serverFailed ? (summary?.statusDetail ?? "The score could not be read.") : null}
        />
        <RecordingCard upload={audio} phase={audioPhase} name={audio.file?.name ?? summary?.recordingName ?? ""} />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-x-1 gap-y-3">
        <OpenProject projectId={projectId} placeholderIsEmpty={!hasScore && !summary?.hasRecording} />
        {sampleEnabled && (
          <SampleFiles
            onUse={fillWithSample}
            busy={scorePhase === "processing" || audioPhase === "processing"}
            replaces={hasScore || Boolean(summary?.hasRecording)}
          />
        )}
        <Button variant="primary" className="ml-auto" onClick={goNext} disabled={!canContinue} trailing={<ArrowRight size={14} />}>
          Continue to {hasRecording ? "Sync" : "Customize"}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Score                                                                */
/* ------------------------------------------------------------------ */

const SCORE_INFO =
  "Required: a MusicXML file (.musicxml, .xml or .mxl). Up to 64 parts. Repeats are expanded; D.C. and D.S. jumps are reported, not followed.";

function ScoreCard({
  upload,
  phase,
  name,
  facts,
  serverMessage,
  serverError,
}: {
  upload: ReturnType<typeof useUpload<ParseScoreResult>>;
  phase: Phase;
  name: string;
  facts: ScoreFacts | null;
  serverMessage: string | null;
  serverError: string | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pick = () => inputRef.current?.click();
  const job = upload.job;
  const busy = phase === "processing";
  const icon = <Music2 size={14} />;

  return (
    <Slot label="Score" about="About the score" info={SCORE_INFO}>
      {phase === "empty" && (
        <Dropzone label="Drop a MusicXML score or browse" onFile={(f) => void upload.submit(f)} onOpen={pick} className="flex-1">
          <Aurora subtle />
          <EmptyHero icon={<Music2 size={18} />} title="Score" hint="Drop a MusicXML file or" />
        </Dropzone>
      )}

      {busy && (
        <Sheet live>
          <FileRow icon={icon} name={name} detail={upload.file ? formatBytes(upload.file.size) : undefined} />
          <div className="flex flex-1 flex-col justify-center py-6">
            {job ? <JobLine job={job} /> : <ProgressLine message={serverMessage ?? "Parsing score"} indeterminate />}
          </div>
        </Sheet>
      )}

      {phase === "failed" && (
        <Failure
          name={name}
          error={upload.typeError ?? upload.startError ?? job?.error ?? serverError ?? "The score could not be read."}
          onChoose={pick}
          onRetry={job?.status === "failed" ? upload.retry : undefined}
        />
      )}

      {phase === "done" && facts && (
        <Sheet className="fade-up">
          <FileRow icon={icon} name={name} status="Parsed" replaceHint="Replace the score" onReplace={pick} />
          <ScoreFactsView facts={facts} />
        </Sheet>
      )}

      <input
        ref={inputRef}
        type="file"
        accept=".musicxml,.xml,.mxl"
        className="hidden"
        data-testid="score-input"
        disabled={busy}
        onChange={(e) => pickFrom(e.target, upload.submit)}
      />
    </Slot>
  );
}

/**
 * What the parser read, set like a program entry: the piece in the serif, then
 * the composer, the movement and the counts. The terms are there for assistive
 * tech; on screen the values speak for themselves.
 */
function ScoreFactsView({ facts }: { facts: ScoreFacts }) {
  return (
    <>
      <dl className="flex flex-1 flex-wrap content-center items-baseline gap-x-5 py-6">
        <div className="w-full">
          <dt className="sr-only">Title</dt>
          <dd className="display text-[1.75rem] text-balance text-ink">{facts.title || "Untitled"}</dd>
        </div>
        <div className={facts.composer ? "mt-2.5 w-full text-[15px] text-ink-2" : "sr-only"}>
          <dt className="sr-only">Composer</dt>
          <dd>{facts.composer || "—"}</dd>
        </div>
        <div className={facts.movement ? "mt-0.5 w-full text-[13px] text-ink-3" : "sr-only"}>
          <dt className="sr-only">Movement</dt>
          <dd>{facts.movement || "—"}</dd>
        </div>
        <Count term="parts" value={facts.parts} />
        <Count term="measures" value={facts.measures} />
        <div className="mt-5 text-[13px] text-ink">
          <dt className="sr-only">Duration</dt>
          <dd className="tnum">{formatTime(facts.durationSec)}</dd>
        </div>
      </dl>
      {facts.warnings.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Import warnings">
          {facts.warnings.map((w) => (
            <li key={w}>
              <Chip tone="warn" className="h-auto! min-h-6 py-1 text-left leading-snug">
                <AlertTriangle size={12} className="shrink-0" aria-hidden />
                {w}
              </Chip>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** "17 parts": the term follows its number on screen and precedes it in the markup, as a `dl` needs. */
function Count({ term, value }: { term: string; value: number }) {
  return (
    <div className="mt-5 flex flex-row-reverse items-baseline gap-1 text-[13px]">
      <dt className="text-ink-3">{term}</dt>
      <dd className="tnum text-ink">{value}</dd>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Recording                                                            */
/* ------------------------------------------------------------------ */

const RECORDING_INFO = "Optional: an MP3. No recording? Playback is generated from the score and the Sync step is skipped.";
const RECORDING_DONE_INFO = "Optional: an MP3. Next, Sync lines the recording up with the score, bar by bar.";

function RecordingCard({ upload, phase, name }: { upload: ReturnType<typeof useUpload<AudioUploadResult>>; phase: Phase; name: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pick = () => inputRef.current?.click();
  const job = upload.job;
  const busy = phase === "processing";
  const peaks = useProject((s) => (s.summary?.hasRecording ? s.peaks : null));
  const engineDuration = usePlayback((s) => (s.engine && s.ready ? s.duration : null));
  const durationSec = job?.status === "succeeded" && job.result ? job.result.durationSec : engineDuration;
  const shownPeaks = job?.status === "succeeded" && job.result ? job.result.peaks : peaks;
  const icon = <AudioLines size={14} />;

  return (
    <Slot label="Recording" about="About the recording" info={phase === "done" ? RECORDING_DONE_INFO : RECORDING_INFO}>
      {phase === "empty" && (
        <Dropzone label="Drop an MP3 recording or browse" onFile={(f) => void upload.submit(f)} onOpen={pick} className="flex-1">
          <Aurora subtle />
          <EmptyHero icon={<AudioLines size={18} />} title="Recording" hint="Optional. Drop an MP3 or" />
        </Dropzone>
      )}

      {busy && job && (
        <Sheet live>
          <FileRow icon={icon} name={name} detail={upload.file ? formatBytes(upload.file.size) : undefined} />
          <div className="flex flex-1 flex-col justify-center py-6">
            <JobLine job={job} />
          </div>
        </Sheet>
      )}

      {phase === "failed" && (
        <Failure
          name={name}
          error={upload.typeError ?? upload.startError ?? job?.error ?? "The recording could not be decoded."}
          onChoose={pick}
          onRetry={job?.status === "failed" ? upload.retry : undefined}
        />
      )}

      {phase === "done" && (
        <Sheet className="fade-up">
          <FileRow
            icon={icon}
            name={name || "Recording"}
            detail={durationSec !== null && durationSec > 0 ? formatTime(durationSec) : undefined}
            status="Uploaded"
            replaceHint="Replace the recording"
            onReplace={pick}
          />
          {/* a picture of the recording, in full ink; there is no transport here, so Waveform's playhead (its one inner div) is hidden */}
          <div className="flex flex-1 flex-col justify-center py-6 [&>div>div]:hidden" aria-hidden>
            {shownPeaks && shownPeaks.length > 0 && <Waveform peaks={shownPeaks} progress={1} interactive={false} height={96} />}
          </div>
        </Sheet>
      )}

      <input
        ref={inputRef}
        type="file"
        accept=".mp3,audio/mpeg"
        className="hidden"
        data-testid="audio-input"
        disabled={busy}
        onChange={(e) => pickFrom(e.target, upload.submit)}
      />
    </Slot>
  );
}

/* ------------------------------------------------------------------ */
/* Sample files                                                         */
/* ------------------------------------------------------------------ */

/** The sample score's file name, shown while it is copied and parsed. */
export const SAMPLE_SCORE_NAME = "symphony-no-6-opus-74-1st-movement-tchaikovsky.mxl";

/**
 * One click to fill both slots with the team's testing baseline (Tchaikovsky 6 · Hallé).
 * TEMPORARY, REMOVE BEFORE AN OFFICIAL LAUNCH (see README.md).
 *
 * What it is sits in the tooltip. That it overwrites is said on the page
 * whenever there is something to overwrite.
 */
function SampleFiles({ onUse, busy, replaces }: { onUse: () => void; busy: boolean; replaces: boolean }) {
  return (
    <>
      <Tooltip label="Tchaikovsky, Symphony No. 6, first movement, with the Hallé recording: the team's baseline for testing. Replaces any score and recording here.">
        <Button variant="ghost" size="sm" leading={<Sparkles size={13} aria-hidden />} onClick={onUse} disabled={busy}>
          Use sample files
        </Button>
      </Tooltip>
      {replaces && <span className="text-[12px] text-ink-3">Replaces the score and recording here</span>}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Open a saved project                                                 */
/* ------------------------------------------------------------------ */

/** A quiet action in the page's last row; what happens to the chosen file shows in a sheet under that row. */
function OpenProject({ projectId, placeholderIsEmpty }: { projectId: string; placeholderIsEmpty: boolean }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [typeError, setTypeError] = useState<string | null>(null);
  const onOpened = useCallback(
    (job: Job<OpenProjectResult>) => {
      const result = job.result;
      if (!result) return;
      // The project this page was created for is still empty: drop it so the library has no blank entry.
      if (placeholderIsEmpty && result.projectId !== projectId) void api.deleteProject(projectId).catch(() => {});
      router.push(`/projects/${result.projectId}/${result.hasRecording ? "sync" : "customize"}`);
    },
    [placeholderIsEmpty, projectId, router],
  );
  const { job, start, clear } = useProjectJob<OpenProjectResult>(`${projectId}:open`, { onSucceeded: onOpened, forgetOnSuccess: true });
  const busy = isRunning(job);

  const open = async (f: File) => {
    setFile(f);
    if (!hasExtension(f.name, PROJECT_EXT)) {
      clear();
      setTypeError(PROJECT_TYPE_ERROR);
      return;
    }
    setTypeError(null);
    await start(() => api.openProjectFile(f));
  };

  return (
    <>
      <Tooltip label="A .ovproj file saved from Export. Brings back the score, recording, markers and display settings as a new project.">
        <Button variant="ghost" size="sm" leading={<FolderOpen size={14} aria-hidden />} onClick={() => inputRef.current?.click()} disabled={busy}>
          Open a saved project
        </Button>
      </Tooltip>
      <input ref={inputRef} type="file" accept=".ovproj" className="hidden" data-testid="project-input" onChange={(e) => pickFrom(e.target, open)} />
      {file && (typeError || job) && (
        <div className="card fade-up order-last w-full max-w-xl p-4 text-[13px]">
          <div className="mb-2 flex items-center gap-2">
            <FolderOpen size={14} className="shrink-0 text-ink-3" aria-hidden />
            <span className="truncate font-medium text-ink">{file.name}</span>
            <span className="tnum shrink-0 text-ink-3">{formatBytes(file.size)}</span>
          </div>
          {typeError && <p className="text-danger">{typeError}</p>}
          {job && busy && <JobLine job={job} />}
          {job?.status === "succeeded" && <p className="text-ink-3">Opening the project…</p>}
          {job?.status === "failed" && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="flex-1 text-danger">{job.error ?? "The project file could not be opened."}</p>
              <Button variant="outline" size="sm" leading={<RefreshCw size={13} aria-hidden />} onClick={() => void open(file)}>
                Retry
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                         */
/* ------------------------------------------------------------------ */

/**
 * One of the page's two tiles. The region carries the name; on screen the
 * tile's own content says what it is (the drop target's label, then the file).
 * The note that used to sit under each card is behind the "i" in the corner.
 */
function Slot({ label, about, info, children }: { label: string; about: string; info: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="relative flex min-h-[300px] min-w-0 flex-col md:min-h-[clamp(320px,50vh,440px)]">
      {children}
      <InfoTip about={about} text={info} side="bottom" className="absolute right-4 top-5 z-20" />
    </section>
  );
}

/** The tile once it holds a file: a raised sheet. */
function Sheet({ live, className, children }: { live?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={cx("card flex min-w-0 flex-1 flex-col p-5", className)} aria-live={live ? "polite" : undefined}>
      {children}
    </div>
  );
}

/** The sheet's first line: the file, a detail (size or length), its status and Replace. Leaves room for the corner "i". */
function FileRow({
  icon,
  name,
  detail,
  status,
  replaceHint,
  onReplace,
}: {
  icon: ReactNode;
  name: string;
  detail?: string;
  status?: string;
  replaceHint?: string;
  onReplace?: () => void;
}) {
  return (
    <div className="flex min-h-8 items-center gap-2 pr-9 text-[13px]">
      <span className="shrink-0 text-ink-3" aria-hidden>
        {icon}
      </span>
      <span className="truncate font-medium text-ink">{name}</span>
      {detail && <span className="tnum shrink-0 text-ink-3">{detail}</span>}
      {status && (
        <span className="ml-auto inline-flex shrink-0 items-center gap-1 pl-2 text-[12px] text-ink-3">
          <Check size={13} className="text-ink" aria-hidden />
          {status}
        </span>
      )}
      {onReplace && (
        <Tooltip label={replaceHint ?? "Replace"}>
          <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Replace" onClick={onReplace}>
            <RefreshCw size={14} aria-hidden />
          </Button>
        </Tooltip>
      )}
    </div>
  );
}

/** The empty tile's face: what goes here, and how. `hint` ends where "browse" begins. */
function EmptyHero({ icon, title, hint }: { icon: ReactNode; title: string; hint: string }) {
  return (
    <div className="relative z-10 flex h-full min-h-[300px] flex-col items-center justify-center px-6 py-10 text-center">
      <span
        className="mb-4 grid h-12 w-12 place-items-center rounded-full bg-paper-3 text-ink transition-colors duration-150 group-data-[over]:bg-ink group-data-[over]:text-paper"
        aria-hidden
      >
        {icon}
      </span>
      <p className="text-[15px] font-medium text-ink">{title}</p>
      <p className="mt-1 text-[13px] text-ink-3">
        {hint} <span className="text-ink underline decoration-line-strong underline-offset-4">browse</span>
      </p>
    </div>
  );
}

function Failure({ name, error, onChoose, onRetry }: { name: string; error: string; onChoose: () => void; onRetry?: () => void }) {
  return (
    <div className="card flex min-w-0 flex-1 flex-col items-center justify-center px-6 py-10 text-center" role="alert">
      <span className="mb-4 grid h-12 w-12 place-items-center rounded-full bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] text-danger" aria-hidden>
        <AlertTriangle size={18} />
      </span>
      {name && <p className="max-w-full truncate text-[13px] font-medium text-ink">{name}</p>}
      <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-ink-2">{error}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" onClick={onChoose}>
          Choose another file
        </Button>
        {onRetry && (
          <Button variant="outline" size="sm" leading={<RefreshCw size={13} aria-hidden />} onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}

function pickFrom(input: HTMLInputElement, cb: (file: File) => unknown) {
  const file = input.files?.[0];
  if (file) cb(file);
  input.value = "";
}
