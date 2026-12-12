import type { GlowFrame } from "./glow/frame";

/**
 * The one renderer interface. Preview, Customize, the sign-in demo and MP4
 * export all draw a GlowFrame through it (WebGLGlowRenderer, the browser port
 * of Orchestra Glow's OpenGL renderer). Swap the implementation without
 * touching the pages.
 */
export interface GlowRenderer {
  mount(canvas: HTMLCanvasElement | OffscreenCanvas): void;
  /** backing size in device pixels */
  resize(width: number, height: number): void;
  render(frame: GlowFrame): void;
  destroy(): void;
}
