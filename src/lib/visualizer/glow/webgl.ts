import { BG_FRAG, BG_VERT, FINISH_FRAG, FINISH_VERT, LINE_FRAG, LINE_VERT, ORB_FRAG, ORB_VERT, POOL_FRAG, SHADE_FRAG, SHADE_MAX_HOLES, SHADE_VERT } from "./shaders";
import type { GlowFrame, Vec3 } from "./frame";
import type { GlowRenderer } from "../renderer";

/**
 * WebGL2 port of Orchestra Glow's OpenGLRenderer (renderers.py): background,
 * additive links and orbs into a half-float scene buffer, then the "finish"
 * pass onto the canvas. Same passes and draw order as the library, plus one
 * of ours: the spotlight shade (ADR 0039) between the background and the
 * links, skipped when a frame has none.
 *
 * The stage is paper (ADR 0048): what adds up in the scene buffer is ink
 * (absorbance), and the finish pass lays it on `paper`. Colors are converted
 * on the way in by `inkOf`.
 *
 * Failures (no WebGL2, no float color buffers, shader errors, lost context)
 * surface through `onError`; there is no fallback renderer.
 */
export interface WebGLGlowRendererOptions {
  /** keep the drawn frame readable after the task ends (export copies it into a 2D canvas) */
  preserveDrawingBuffer?: boolean;
  onError?: (message: string) => void;
  /** a lost context came back and the renderer re-initialized */
  onRestored?: () => void;
  /**
   * Release the GL context on destroy (WEBGL_lose_context). Only for a canvas
   * that is thrown away afterwards (export): a canvas element that may be
   * mounted again (React re-running effects) would get the lost context back.
   */
  releaseContext?: boolean;
  /** the stage's paper, 0–1 RGB (default `STAGE_PAPER`); `setPaper` changes it later */
  paper?: Vec3;
}

/** The stage's paper when the page gives none: `--stage` in globals.css. */
export const STAGE_PAPER: Vec3 = [0xfb / 255, 0xfb / 255, 0xfa / 255];

/**
 * A 0–1 RGB color as ink: the absorbance that, laid on white paper once,
 * shows that color (−ln c). The gain deepens every hue a little so a full
 * glow reads on paper, and the floor keeps a near-white color visible (on a
 * dark stage white was the brightest glow; on paper it would be no ink).
 */
export function inkOf(r: number, g: number, b: number): Vec3 {
  const a = (c: number) => -Math.log(Math.min(1, Math.max(INK_MIN_CHANNEL, c))) * INK_GAIN + INK_FLOOR;
  return [a(r), a(g), a(b)];
}
const INK_MIN_CHANNEL = 0.05;
const INK_GAIN = 1.12;
const INK_FLOOR = 0.07;

interface Program {
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  uniforms: Map<string, WebGLUniformLocation | null>;
}

export class GlowRendererError extends Error {}

export class WebGLGlowRenderer implements GlowRenderer {
  private canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private programs: Record<"bg" | "shade" | "pool" | "orb" | "line" | "finish", Program> | null = null;
  private buffers: WebGLBuffer[] = [];
  private sceneTex: WebGLTexture | null = null;
  private sceneFbo: WebGLFramebuffer | null = null;
  private width = 0;
  private height = 0;
  private lost = false;
  private paper: Vec3;
  private readonly onLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
    this.programs = null;
    this.buffers = [];
    this.sceneTex = null;
    this.sceneFbo = null;
    this.options.onError?.("The graphics context was lost. The visualizer will resume when the browser restores it.");
  };
  private readonly onRestoredEvent = () => {
    this.lost = false;
    try {
      this.init();
      if (this.width && this.height) this.allocate(this.width, this.height);
      this.options.onRestored?.();
    } catch (err) {
      this.options.onError?.(err instanceof Error ? err.message : String(err));
    }
  };

  constructor(private readonly options: WebGLGlowRendererOptions = {}) {
    this.paper = options.paper ?? STAGE_PAPER;
  }

  /** The paper the ink is laid on, 0–1 RGB (the page's `--stage`). */
  setPaper(paper: Vec3) {
    this.paper = paper;
  }

  /** Throws GlowRendererError when WebGL2 or float render targets are unavailable. */
  mount(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: this.options.preserveDrawingBuffer ?? false,
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new GlowRendererError("This browser cannot run the visualizer: WebGL 2 is unavailable.");
    this.gl = gl;
    canvas.addEventListener("webglcontextlost", this.onLost as EventListener);
    canvas.addEventListener("webglcontextrestored", this.onRestoredEvent as EventListener);
    if (gl.isContextLost()) {
      // lost before these listeners existed, so nothing asked the browser to
      // restore it and no restore event will come: report it instead of
      // drawing nothing
      throw new GlowRendererError("The graphics context is unavailable. Reload the page to restart the visualizer.");
    }
    this.init();
  }

  private init() {
    const gl = this.gl!;
    if (!gl.getExtension("EXT_color_buffer_float")) {
      throw new GlowRendererError("This browser cannot run the visualizer: floating-point render targets (EXT_color_buffer_float) are unavailable.");
    }
    const quad = this.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    const lineVerts: number[] = [];
    for (let i = 0; i < 33; i++) {
      const s = -1 + (2 * i) / 32;
      lineVerts.push(s, -1, s, 1);
    }
    const line = this.buffer(new Float32Array(lineVerts));
    this.programs = {
      bg: this.program(BG_VERT, BG_FRAG, quad),
      shade: this.program(SHADE_VERT, SHADE_FRAG, quad),
      pool: this.program(SHADE_VERT, POOL_FRAG, quad),
      orb: this.program(ORB_VERT, ORB_FRAG, quad),
      line: this.program(LINE_VERT, LINE_FRAG, line),
      finish: this.program(FINISH_VERT, FINISH_FRAG, quad),
    };
  }

  /** Backing size in device pixels; the design space is mapped onto it. */
  resize(width: number, height: number) {
    const w = Math.max(2, Math.round(width));
    const h = Math.max(2, Math.round(height));
    if (w === this.width && h === this.height && this.sceneTex) return;
    this.width = w;
    this.height = h;
    if (this.canvas) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (this.gl && !this.lost && this.programs) this.allocate(w, h);
  }

  private allocate(w: number, h: number) {
    const gl = this.gl!;
    if (this.sceneTex) gl.deleteTexture(this.sceneTex);
    if (this.sceneFbo) gl.deleteFramebuffer(this.sceneFbo);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fbo);
      this.sceneTex = null;
      this.sceneFbo = null;
      throw new GlowRendererError(`The visualizer could not allocate a ${w} × ${h} frame buffer (status ${status}).`);
    }
    this.sceneTex = tex;
    this.sceneFbo = fbo;
  }

  get ready() {
    return !!(this.gl && this.programs && this.sceneFbo && !this.lost);
  }

  render(frame: GlowFrame) {
    const gl = this.gl;
    const p = this.programs;
    if (!gl || !p || !this.sceneFbo || !this.sceneTex || this.lost) return;
    const { width, height } = this;
    const s = frame.style;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    // no ink
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // background
    this.use(p.bg);
    this.set1(p.bg, "time", frame.time);
    this.set1(p.bg, "level", frame.level);
    this.set1(p.bg, "background", s.background);
    this.set2(p.bg, "swells", frame.swells[0], frame.swells[1]);
    const tint = inkOf(frame.tint[0], frame.tint[1], frame.tint[2]);
    this.set3(p.bg, "tint", tint[0], tint[1], tint[2]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // everything from here adds ink
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    // spotlight shade: a wash on the paper around the holes
    if (frame.shade?.length) {
      this.use(p.shade);
      for (const sh of frame.shade) {
        if (!(sh.alpha > 0)) continue;
        const count = Math.min(SHADE_MAX_HOLES, Math.floor(sh.holes.length / 3));
        this.set1(p.shade, "alpha", sh.alpha);
        gl.uniform1i(this.loc(p.shade, "count"), count);
        if (count > 0) gl.uniform3fv(this.loc(p.shade, "holes"), this.holeData(sh.holes, count));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      // then a warm pool on the paper under each spotlit part (ink too, so it adds)
      this.use(p.pool);
      for (const sh of frame.shade) {
        const count = Math.min(SHADE_MAX_HOLES, Math.floor(sh.holes.length / 3));
        if (!(sh.alpha > 0) || count === 0) continue;
        this.set1(p.pool, "alpha", sh.alpha);
        gl.uniform1i(this.loc(p.pool, "count"), count);
        gl.uniform3fv(this.loc(p.pool, "holes"), this.holeData(sh.holes, count));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    // links
    if (frame.links.length) {
      this.use(p.line);
      this.set1(p.line, "bend", -38);
      for (const l of frame.links) {
        if (!(l.strength > 0)) continue;
        this.set2(p.line, "a", l.a[0], l.a[1]);
        this.set2(p.line, "b", l.b[0], l.b[1]);
        const ink = inkOf(l.color[0], l.color[1], l.color[2]);
        this.set3(p.line, "color", ink[0], ink[1], ink[2]);
        this.set1(p.line, "strength", l.strength);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 66);
      }
    }

    // orbs
    this.use(p.orb);
    this.set1(p.orb, "time", frame.time);
    this.set1(p.orb, "glow", s.glow);
    this.set1(p.orb, "motion", s.motion);
    this.set1(p.orb, "ripples", s.ripples);
    this.set1(p.orb, "rest_value", s.restOpacity);
    for (const o of frame.orbs) {
      this.set2(p.orb, "center", o.center[0], o.center[1]);
      this.set2(p.orb, "halo_center", o.halo[0], o.halo[1]);
      this.set1(p.orb, "extent", o.haloRadius * 2.7);
      const ink = inkOf(o.color[0], o.color[1], o.color[2]);
      this.set3(p.orb, "color", ink[0], ink[1], ink[2]);
      this.set1(p.orb, "radius", o.radius);
      this.set1(p.orb, "halo_radius", o.haloRadius);
      this.set1(p.orb, "opacity", o.opacity);
      this.set1(p.orb, "volume", o.volume);
      this.set1(p.orb, "attack", o.attack);
      this.set1(p.orb, "sustain", o.sustain);
      this.set1(p.orb, "vibrato", o.vibrato);
      this.set1(p.orb, "tremolo", o.tremolo);
      this.set1(p.orb, "seed", o.index * 1.719);
      this.set3(p.orb, "ripple_ages", o.ripples[0], o.ripples[1], o.ripples[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // finish: the ink onto the paper, dithered
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    this.use(p.finish);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.uniform1i(this.loc(p.finish, "scene"), 0);
    this.set3(p.finish, "paper", this.paper[0], this.paper[1], this.paper[2]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  destroy() {
    const gl = this.gl;
    const canvas = this.canvas;
    if (canvas) {
      canvas.removeEventListener("webglcontextlost", this.onLost as EventListener);
      canvas.removeEventListener("webglcontextrestored", this.onRestoredEvent as EventListener);
    }
    if (gl && !this.lost) {
      if (this.programs) {
        for (const pr of Object.values(this.programs)) {
          gl.deleteVertexArray(pr.vao);
          gl.deleteProgram(pr.program);
        }
      }
      for (const b of this.buffers) gl.deleteBuffer(b);
      if (this.sceneTex) gl.deleteTexture(this.sceneTex);
      if (this.sceneFbo) gl.deleteFramebuffer(this.sceneFbo);
      // release the context now instead of waiting for GC (browsers cap live contexts)
      if (this.options.releaseContext) gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
    this.programs = null;
    this.buffers = [];
    this.sceneTex = null;
    this.sceneFbo = null;
    this.gl = null;
    this.canvas = null;
  }

  /* ------------------------------ helpers ------------------------------ */

  private holeScratch = new Float32Array(SHADE_MAX_HOLES * 3);

  /** the first `count` holes, in a reused buffer (uniform3fv takes the subarray's length) */
  private holeData(holes: number[], count: number): Float32Array {
    const out = this.holeScratch.subarray(0, count * 3);
    for (let i = 0; i < count * 3; i++) out[i] = holes[i];
    return out;
  }

  private buffer(data: Float32Array): WebGLBuffer {
    const gl = this.gl!;
    const b = gl.createBuffer();
    if (!b) throw new GlowRendererError("The visualizer could not allocate a vertex buffer.");
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    this.buffers.push(b);
    return b;
  }

  private program(vs: string, fs: string, vbo: WebGLBuffer): Program {
    const gl = this.gl!;
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const log = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        throw new GlowRendererError(`Visualizer shader failed to compile: ${log}`);
      }
      return sh;
    };
    const v = compile(gl.VERTEX_SHADER, vs);
    const f = compile(gl.FRAGMENT_SHADER, fs);
    const program = gl.createProgram()!;
    gl.attachShader(program, v);
    gl.attachShader(program, f);
    gl.bindAttribLocation(program, 0, "in_pos");
    gl.linkProgram(program);
    gl.deleteShader(v);
    gl.deleteShader(f);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new GlowRendererError(`Visualizer shader failed to link: ${gl.getProgramInfoLog(program)}`);
    }
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return { program, vao, uniforms: new Map() };
  }

  private use(p: Program) {
    this.gl!.useProgram(p.program);
    this.gl!.bindVertexArray(p.vao);
  }

  private loc(p: Program, name: string) {
    let l = p.uniforms.get(name);
    if (l === undefined) {
      l = this.gl!.getUniformLocation(p.program, name);
      p.uniforms.set(name, l);
    }
    return l;
  }

  private set1(p: Program, name: string, v: number) {
    this.gl!.uniform1f(this.loc(p, name), v);
  }
  private set2(p: Program, name: string, a: number, b: number) {
    this.gl!.uniform2f(this.loc(p, name), a, b);
  }
  private set3(p: Program, name: string, a: number, b: number, c: number) {
    this.gl!.uniform3f(this.loc(p, name), a, b, c);
  }
}
