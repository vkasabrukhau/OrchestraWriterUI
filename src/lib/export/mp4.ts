import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { colorKey, sectionColorsOf } from "@/lib/visualizer/scene";
import type { InfoMap } from "@/shared/info-map";
import type { MotifMap } from "@/shared/motifs";
import type { DisplaySettings } from "@/shared/project-file";
import type { MeasureAlignment } from "@/shared/sync";
import { recordingToScoreTime, scoreToRecordingTime } from "@/shared/sync";
import {
  BRAVURA_SAMPLE,
  EMPTY_EFFECT_LAYERS,
  buildEffectFx,
  buildEffectLayers,
  drawEffects,
  effectSprites,
  hasEffects,
  shadeOf,
  computeLabels,
  partColor,
  trailKeyItems,
  bandKeyItems,
  motifKeyAt,
  drawMotifKey,
  motifKeyBounds,
  drawCaption,
  drawLabels,
  drawLegend,
  drawLegendNotes,
  legendBounds,
  measureAtScoreTime,
  placeLabels,
  resolveLabelStyle,
  hexToUnitRgb,
  resolveStagePalette,
  retargetLeaders,
  visibleSections,
} from "@/lib/visualizer";
import { drawTransformLabels, transformLabelsAt } from "@/lib/visualizer/transform-labels";
import { composeFrame, displayLayer, GlowTrack, legendNotes, prepareEvents, WebGLGlowRenderer, type AudioDrive } from "@/lib/visualizer/glow";
import {
  AUDIO_BITRATE,
  AUDIO_CHUNK_FRAMES,
  EXPORT_LOGICAL,
  RESOLUTIONS,
  audioChunkCount,
  audioProgress,
  captionDetail,
  codecLabel,
  defaultVideoBitrate,
  exportFrameCount,
  exportPixelRatio,
  frameDurationUs,
  frameTimeSec,
  frameTimestampUs,
  framesProgress,
  isKeyFrame,
  muxCodecFor,
  planarStereo,
  videoCodecCandidates,
  type ExportFrameRate,
  type ExportResolution,
} from "./frames";

export interface RenderMp4Options {
  infoMap: InfoMap;
  display: DisplaySettings;
  /** merged alignment (empty when playback is generated from the score) */
  aligned: MeasureAlignment[];
  /** uploaded recording or renderScoreToAudioBuffer() output; null = silent video */
  audio: AudioBuffer | null;
  /**
   * Recording-wide intensity for the scene: features of the uploaded recording
   * (featuresFor), or NEUTRAL_DRIVE for generated playback. Never analyze the
   * synthesized audio.
   */
  drive: AudioDrive;
  /** seconds of video (recording time when aligned, else score time) */
  durationSec: number;
  resolution: ExportResolution;
  frameRate: ExportFrameRate;
  title: string;
  /** progress 0–1 with a short message */
  onProgress?: (progress: number, message: string) => void;
  signal?: AbortSignal;
  /** video bits per second; defaults by resolution and frame rate */
  videoBitrate?: number;
  /** seconds between keyframes (default 2) */
  keyframeIntervalSec?: number;
  /** draw the "Title · bar N of M" caption (default true) */
  caption?: boolean;
  /** the caption's title; default `title`; empty leaves it out */
  captionTitle?: string;
  /** "bar N of M" in the caption (default true) */
  barNumber?: boolean;
  /** the effects key's heading; default "Motifs" or "Effects"; empty leaves it out */
  keyTitle?: string;
  /** draw a section color key top-left when labels are off (default true) */
  legend?: boolean;
  /** draw the notes that explain what a transform or color rule changes, top-left (default true) */
  notes?: boolean;
  /** draw the key for motifs and effects (pitch trails, doubling bands), top-left (default true); the effects themselves still draw */
  effectsKey?: boolean;
  /** kept motifs draw rings, particles and a key (ADR 0035), unless display.showMotifs is off */
  motifs?: MotifMap | null;
}

export interface RenderMp4Result {
  blob: Blob;
  /** WebCodecs codec string actually used, e.g. "avc1.640028" */
  codec: string;
  /** "H.264", "HEVC (H.265)" or "VP9" */
  codecName: string;
  mimeType: string;
  frames: number;
  hasAudio: boolean;
  /** things the user should know (no audio track, fallback codec, …) */
  warnings: string[];
}

/** Readable reason when this browser cannot export, or null when it can. */
export function mp4ExportUnsupportedReason(): string | null {
  if (typeof document === "undefined") return "MP4 export runs in the browser.";
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") {
    return "This browser cannot encode video (WebCodecs is missing). Use a current Chrome, Edge or Safari to export an MP4.";
  }
  return null;
}

/**
 * Render the visual frame by frame with the same scene evaluator and
 * WebGLGlowRenderer as Preview, copy each WebGL frame into a 2D canvas, draw
 * the stage guides, labels, legend and caption over it, encode with
 * WebCodecs and mux to MP4 with mp4-muxer.
 *
 * Every input is captured when the job starts: the score, display, timing
 * (applied alignment for an uploaded recording, score timing otherwise) and
 * the recording features. Edits made while it runs do not reach this video.
 */
export async function renderMp4(options: RenderMp4Options): Promise<RenderMp4Result> {
  const unsupported = mp4ExportUnsupportedReason();
  if (unsupported) throw new Error(unsupported);

  const { infoMap, display, aligned, frameRate, resolution, signal } = options;
  const report = throttledProgress(options.onProgress);
  const warnings: string[] = [];
  const checkAbort = () => {
    if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
  };

  report(0, "Preparing renderer", true);
  checkAbort();
  const style = await loadExportFonts();
  if (!style.bravura) warnings.push("The music font (Bravura) did not load; dynamics are drawn as letters.");
  checkAbort();

  const { width, height } = RESOLUTIONS[resolution];
  const dpr = exportPixelRatio(resolution);
  const lw = EXPORT_LOGICAL.width;
  const lh = EXPORT_LOGICAL.height;

  // the video's paper is the same --stage token as Preview's
  const palette = resolveStagePalette();

  const bitrate = options.videoBitrate ?? defaultVideoBitrate(resolution, frameRate);
  const video = await pickVideoConfig(resolution, width, height, frameRate, bitrate);
  if (!video) {
    throw new Error(`This browser cannot encode ${RESOLUTIONS[resolution].label} video. Try a lower resolution.`);
  }
  if (muxCodecFor(video.codec) !== "avc") {
    warnings.push(`H.264 is not available at this resolution in this browser; the video uses ${codecLabel(video.codec)}, which some players (QuickTime) cannot open.`);
  }

  const audioBuffer = options.audio;
  let audioConfig: AudioEncoderConfig | null = null;
  if (audioBuffer) {
    audioConfig = await pickAudioConfig(audioBuffer.sampleRate);
    if (!audioConfig) warnings.push("This browser cannot encode AAC audio, so the MP4 has no sound.");
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: muxCodecFor(video.codec), width, height, frameRate },
    audio: audioConfig ? { codec: "aac", numberOfChannels: 2, sampleRate: audioConfig.sampleRate } : undefined,
    fastStart: "in-memory",
  });

  let encodeError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (encodeError = e instanceof Error ? e : new Error(String(e))),
  });
  let audioEncoder: AudioEncoder | null = null;
  const throwIfFailed = () => {
    if (encodeError) throw new Error(`Encoding failed: ${encodeError.message}`);
  };

  // The glow renders in WebGL at the output size; each frame is copied into the
  // 2D canvas the encoder reads, under the guides, labels, legend and caption.
  // Created after the encoder probes, so nothing can throw between here and
  // the finally that releases the context.
  const glCanvas = document.createElement("canvas");
  // the video's stage is the same paper as the page's (ADR 0048)
  const renderer = new WebGLGlowRenderer({ preserveDrawingBuffer: true, releaseContext: true, paper: hexToUnitRgb(palette.paper) ?? undefined });
  const canvas = document.createElement("canvas");
  let lost: string | null = null;
  try {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Could not create a canvas for the export.");
    renderer.mount(glCanvas);
    renderer.resize(width, height);
    if (!renderer.ready) throw new Error("The graphics context is unavailable, so the visualizer cannot render. Try again.");
    glCanvas.addEventListener("webglcontextlost", () => (lost = "The graphics context was lost during the export. Try again."));
    videoEncoder.configure(video);

    // effects (ADR 0039): built once, sampled at score time per frame, drawn over the copied glow frame
    const motifFx = display.showMotifs !== false ? buildEffectFx(infoMap, display, options.motifs) : null;
    const effectLayers = display.showMotifs !== false ? buildEffectLayers(infoMap, display) : EMPTY_EFFECT_LAYERS;
    const effectSrc = { fx: motifFx, layers: effectLayers };
    const showMotifs = display.showMotifs !== false && hasEffects(effectSrc);
    const trailColor = (id: string) => partColor(infoMap, display, id);
    // the same events Preview builds: note endpoints through the applied alignment, or score timing
    const events = prepareEvents(infoMap, aligned.length > 0 ? (s) => scoreToRecordingTime(infoMap, aligned, s) : null);
    const track = new GlowTrack(events, options.drive, { maxBlocks: 3 });
    const layer = displayLayer(infoMap, display);
    const total = exportFrameCount(options.durationSec, frameRate);
    const mode = display.showLabels ? display.labelMode : null;
    const totalMeasures = infoMap.measures.length;
    // the text besides the part labels follows display.stageText, as the stage does (ADR 0051); options override it
    const text = display.stageText ?? {};
    const captionTitle = options.captionTitle ?? text.captionTitle ?? options.title;
    const showBar = (options.barNumber ?? text.barNumber) !== false;
    const showCaption = (options.caption ?? text.caption) !== false && (captionTitle.trim() !== "" || showBar);
    const keyTitle = options.keyTitle ?? text.effectsKeyTitle;
    const legendOptions =
      (options.legend ?? text.colorKey) === false
        ? null
        : {
            width: lw,
            height: lh,
            sectionColors: sectionColorsOf(display),
            // with labels off, the video still needs to say which color is which section
            sectionsPresent: display.showLabels ? [] : visibleSections(infoMap, display),
            // once parts were regrouped, the key names the color groups instead
            ...(display.groups && !display.showLabels ? { key: colorKey(infoMap, display) } : {}),
            style,
          };
    const legend = legendOptions ? legendBounds(ctx, legendOptions) : null;
    // rule and transform lines go under the legend; labels keep clear of the most there can be, so they don't jump
    const notesY = legend && legend.height > 0 ? legend.y + legend.height + 8 : 16;
    const showNotes = (options.notes ?? text.notes) !== false;
    const allNotes = drawLegendNotes(ctx, 16, notesY, showNotes ? legendNotes(infoMap, display, 0, true) : [], style, false);
    const avoidRight = Math.max(legend ? legend.x + legend.width : 0, allNotes.width > 0 ? allNotes.x + allNotes.width : 0);
    const avoidBottom = Math.max(legend ? legend.y + legend.height : 0, allNotes.height > 0 ? allNotes.y + allNotes.height : 0);
    // the motif key sits under the legend and its notes; sized with every statement counted, so it never grows mid-video
    const motifKeyAt0 = { x: 16, y: Math.max(16, avoidBottom > 0 ? avoidBottom + 8 : 16) };
    const motifKeyBox =
      showMotifs && (options.effectsKey ?? text.effectsKey) !== false
        ? motifKeyBounds(ctx, { ...motifKeyAt0, title: keyTitle, items: [...(motifFx ? motifKeyAt(motifFx.index, Infinity) : []), ...trailKeyItems(effectLayers, null, trailColor), ...bandKeyItems(effectLayers.bands, null)], style })
        : null;
    const keyRight = motifKeyBox && motifKeyBox.width > 0 ? motifKeyBox.x + motifKeyBox.width : 0;
    const keyBottom = motifKeyBox && motifKeyBox.height > 0 ? motifKeyBox.y + motifKeyBox.height : 0;
    const placeOptions = {
      bottomInset: showCaption ? 22 : 0,
      avoidTopLeft: Math.max(avoidRight, keyRight) > 0 ? { right: Math.max(avoidRight, keyRight), bottom: Math.max(avoidBottom, keyBottom) } : undefined,
    };
    const keyEvery = options.keyframeIntervalSec ?? 2;

    report(framesProgress(0, total), `Rendering frames · 0 / ${total}`, true);
    for (let i = 0; i < total; i++) {
      checkAbort();
      throwIfFailed();
      if (lost) throw new Error(lost);
      // transport time drives the scene; score time only names the bar
      const tTransport = frameTimeSec(i, frameRate);
      const tScore = aligned.length > 0 ? recordingToScoreTime(infoMap, aligned, tTransport) : tTransport;
      const composed = composeFrame(events, options.drive, track, layer, { time: tTransport, scoreTime: tScore, reducedMotion: display.reducedMotion });
      const sprites = showMotifs ? effectSprites(infoMap, display, effectSrc, composed, { time: tScore, reducedMotion: display.reducedMotion }) : null;
      composed.frame.shade = sprites ? shadeOf(sprites.spotlights) : undefined;
      renderer.render(composed.frame);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(glCanvas, 0, 0, width, height);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (sprites) drawEffects(ctx, sprites, { w: lw, h: lh });
      // no seating grid or conductor mark in video: the grid is an editing aid only (ADR 0049)
      const rendered = new Map(composed.rendered.map((r) => [r.id, r]));
      const layout = mode ? retargetLeaders(placeLabels(computeLabels(infoMap, display, composed.activity, mode, false, composed.remapped, composed.colors), lw, lh, placeOptions), rendered, lw, lh) : [];
      drawLabels(ctx, layout, { width: lw, height: lh, style });
      if (legendOptions) drawLegend(ctx, legendOptions);
      if (showNotes) drawLegendNotes(ctx, 16, notesY, legendNotes(infoMap, display, tScore), style);
      // the transforms' own labels (ADR 0050), as the stage draws them
      drawTransformLabels(ctx, transformLabelsAt(display, tScore, display.reducedMotion), { width: lw, height: lh, style });
      if (motifKeyBox) drawMotifKey(ctx, { ...motifKeyAt0, title: keyTitle, items: [...(motifFx ? motifKeyAt(motifFx.index, tScore) : []), ...trailKeyItems(effectLayers, tScore, trailColor), ...bandKeyItems(effectLayers.bands, tScore)], style });
      if (showCaption) drawCaption(ctx, { title: captionTitle, detail: showBar ? captionDetail(measureAtScoreTime(infoMap, tScore), totalMeasures) : "" }, { width: lw, height: lh, style });

      const vf = new VideoFrame(canvas, { timestamp: frameTimestampUs(i, frameRate), duration: frameDurationUs(frameRate) });
      try {
        videoEncoder.encode(vf, { keyFrame: isKeyFrame(i, frameRate, keyEvery) });
      } finally {
        vf.close();
      }
      await drainQueue(videoEncoder, 6);
      if (i % 4 === 3) await yieldToEventLoop();
      report(framesProgress(i + 1, total), `Rendering frames · ${i + 1} / ${total}`);
    }
    await videoEncoder.flush();
    throwIfFailed();
    checkAbort();

    if (audioBuffer && audioConfig) {
      report(audioProgress(0, 1), "Encoding audio", true);
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (e) => (encodeError = e instanceof Error ? e : new Error(String(e))),
      });
      audioEncoder.configure(audioConfig);
      const channels = Array.from({ length: Math.min(2, audioBuffer.numberOfChannels) }, (_, c) => audioBuffer.getChannelData(c));
      const sampleRate = audioBuffer.sampleRate;
      const totalFrames = Math.min(audioBuffer.length, Math.ceil(options.durationSec * sampleRate));
      const chunks = audioChunkCount(totalFrames);
      for (let k = 0; k < chunks; k++) {
        checkAbort();
        throwIfFailed();
        const offset = k * AUDIO_CHUNK_FRAMES;
        const frames = Math.min(AUDIO_CHUNK_FRAMES, totalFrames - offset);
        const data = new AudioData({
          format: "f32-planar",
          sampleRate,
          numberOfFrames: frames,
          numberOfChannels: 2,
          timestamp: Math.round((offset * 1_000_000) / sampleRate),
          data: planarStereo(channels, offset, frames),
        });
        try {
          audioEncoder.encode(data);
        } finally {
          data.close();
        }
        await drainQueue(audioEncoder, 32);
        if (k % 64 === 63) {
          await yieldToEventLoop();
          report(audioProgress(k + 1, chunks), "Encoding audio");
        }
      }
      await audioEncoder.flush();
      throwIfFailed();
    }

    checkAbort();
    report(audioProgress(1, 1), "Muxing", true);
    muxer.finalize();
    const blob = new Blob([target.buffer], { type: "video/mp4" });
    report(1, "Done", true);
    return {
      blob,
      codec: video.codec,
      codecName: codecLabel(video.codec),
      mimeType: "video/mp4",
      frames: total,
      hasAudio: !!audioConfig,
      warnings,
    };
  } finally {
    closeQuietly(videoEncoder);
    if (audioEncoder) closeQuietly(audioEncoder);
    renderer.destroy();
    canvas.width = 0;
    canvas.height = 0;
    glCanvas.width = 0;
    glCanvas.height = 0;
  }
}

/** First supported encoder config among the candidates for this resolution. */
export async function pickVideoConfig(
  resolution: ExportResolution,
  width: number,
  height: number,
  frameRate: number,
  bitrate: number,
): Promise<VideoEncoderConfig | null> {
  for (const codec of videoCodecCandidates(resolution)) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate: frameRate,
      bitrateMode: "variable",
      latencyMode: "quality",
    };
    const mux = muxCodecFor(codec);
    if (mux === "avc") (config as VideoEncoderConfig & { avc?: { format: "avc" | "annexb" } }).avc = { format: "avc" };
    if (mux === "hevc") (config as VideoEncoderConfig & { hevc?: { format: "hevc" | "annexb" } }).hevc = { format: "hevc" };
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) return support.config ?? config;
    } catch {
      /* malformed or unknown codec string in this browser: try the next */
    }
  }
  return null;
}

export async function pickAudioConfig(sampleRate: number): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return null;
  const config: AudioEncoderConfig = { codec: "mp4a.40.2", sampleRate, numberOfChannels: 2, bitrate: AUDIO_BITRATE };
  try {
    const support = await AudioEncoder.isConfigSupported(config);
    return support.supported ? (support.config ?? config) : null;
  } catch {
    return null;
  }
}

/** Load Inter, Lora and Bravura Text before the first frame so labels don't render in a fallback. */
async function loadExportFonts() {
  const pre = resolveLabelStyle();
  if (typeof document !== "undefined" && document.fonts) {
    await Promise.allSettled([
      document.fonts.load(`19px "Bravura Text"`, BRAVURA_SAMPLE),
      document.fonts.load(`600 10px ${pre.sans}`),
      document.fonts.load(`500 12px ${pre.sans}`),
      document.fonts.load(`600 13px ${pre.serif}`),
      document.fonts.load(`italic 600 19px ${pre.serif}`),
    ]);
    await withTimeout(document.fonts.ready, 3000);
  }
  return resolveLabelStyle();
}

/** Back-pressure: wait until the encoder's queue is short again. */
async function drainQueue(encoder: VideoEncoder | AudioEncoder, max: number) {
  while (encoder.encodeQueueSize > max) {
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        encoder.removeEventListener("dequeue", finish);
        resolve();
      };
      encoder.addEventListener("dequeue", finish);
      // browsers without the dequeue event: poll
      setTimeout(finish, 4);
    });
  }
}

function yieldToEventLoop() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function withTimeout<T>(p: Promise<T>, ms: number) {
  return Promise.race([p, new Promise<void>((resolve) => setTimeout(resolve, ms))]);
}

function closeQuietly(encoder: VideoEncoder | AudioEncoder) {
  try {
    if (encoder.state !== "closed") encoder.close();
  } catch {
    /* already closed */
  }
}

/** At most ~10 progress callbacks per second, plus forced ones at phase changes. */
function throttledProgress(cb?: (progress: number, message: string) => void) {
  let last = 0;
  return (progress: number, message: string, force = false) => {
    if (!cb) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (!force && now - last < 100) return;
    last = now;
    cb(Math.max(0, Math.min(1, progress)), message);
  };
}
