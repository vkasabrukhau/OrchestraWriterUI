import type { Locator, Page } from "@playwright/test";
import { api, buildProject, expect, open, previewBar, test } from "./helpers";

/**
 * The Orchestra Glow renderer in the running app: the WebGL stage draws, it
 * reads the uploaded recording's features (or neutral intensity without one),
 * a collapsed Preview keeps counting bars without drawing, and Customize's
 * paused arrangement view fills every part and keeps drag + undo.
 */

/**
 * How much ink the stage shows on screen (decoded in the page; no image
 * library needed). The stage is paper (ADR 0048), so every pixel is light;
 * what tells a playing part from a resting one is color. `inked` counts
 * pixels with clear chroma: the paper, the hairline guides and the grey
 * label text have next to none, a filled glow has thousands.
 */
async function stageInk(page: Page, stage: Locator): Promise<{ mean: number; inked: number }> {
  const png = (await stage.screenshot()).toString("base64");
  return page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext("2d")!;
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    let sum = 0;
    let inked = 0;
    for (let i = 0; i < d.length; i += 4) {
      sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
      if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 64) inked++;
    }
    return { mean: sum / (d.length / 4), inked };
  }, png);
}

test("the glow stage draws the recording-driven scene in Preview and the arrangement in Customize", async ({ page, account }) => {
  void account;
  test.setTimeout(240_000);
  const project = await buildProject(page.request, { recording: true, markers: [], stage: "preview" });

  const stage = page.locator(".stage-frame").first();

  await test.step("Preview: WebGL draws, with the recording's features", async () => {
    await open(page, `/projects/${project.id}/preview`);
    await expect(stage).toHaveAttribute("data-glow-audio", "ready", { timeout: 60_000 });
    await expect(stage.getByRole("alert")).toHaveCount(0);
    const play = page.getByRole("button", { name: "Play", exact: true });
    await expect(play).not.toHaveAttribute("aria-busy", "true", { timeout: 30_000 });
    await play.click();
    await expect.poll(() => previewBar(page), { timeout: 20_000 }).toBeGreaterThan(2);
    await expect.poll(async () => (await stageInk(page, stage)).inked, { message: "filled glows while the orchestra plays" }).toBeGreaterThan(2000);
  });

  await test.step("Preview: reduced motion keeps the glows filled", async () => {
    await page.getByRole("switch", { name: "Reduced motion" }).click();
    await expect.poll(async () => (await stageInk(page, stage)).inked).toBeGreaterThan(2000);
    await page.getByRole("switch", { name: "Reduced motion" }).click();
  });

  await test.step("Preview: a collapsed visualizer stops drawing but keeps the bar counter moving", async () => {
    await page.getByRole("button", { name: "Visualizer" }).click();
    await expect(page.locator(".stage-frame canvas")).toHaveCount(0);
    const before = await previewBar(page);
    await expect.poll(() => previewBar(page), { timeout: 15_000 }).toBeGreaterThan(before);
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await page.getByRole("button", { name: "Visualizer" }).click();
    // the glow, the effects overlay (ADR 0039) and the guides
    await expect(page.locator(".stage-frame canvas")).toHaveCount(3);
  });

  await test.step("Customize (paused): every part filled at its seat; a drag is one undo step", async () => {
    await open(page, `/projects/${project.id}/customize`);
    const editorStage = page.locator("[data-editor-stage]");
    await expect(editorStage).toBeVisible({ timeout: 30_000 });
    await expect(editorStage.getByRole("alert")).toHaveCount(0);
    await expect.poll(async () => (await stageInk(page, editorStage)).inked, { message: "arrangement view fills the parts while paused" }).toBeGreaterThan(2000);

    const { display } = await api(page.request).getProject(project.id);
    const [id, from] = Object.entries(display!.positions)[0];
    const box = (await editorStage.boundingBox())!;
    const to = { x: Math.min(0.9, from.x + 0.12), y: Math.min(0.85, from.y + 0.06) };
    await page.mouse.move(box.x + from.x * box.width, box.y + from.y * box.height);
    await page.mouse.down();
    await page.mouse.move(box.x + to.x * box.width, box.y + to.y * box.height, { steps: 10 });
    await page.mouse.up();
    await expect(page.getByText("Unsaved changes")).toBeHidden({ timeout: 15_000 });
    const moved = (await api(page.request).getProject(project.id)).display!.positions[id];
    expect(moved.x).toBeCloseTo(to.x, 1);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Unsaved changes")).toBeHidden({ timeout: 15_000 });
    await expect
      .poll(async () => (await api(page.request).getProject(project.id)).display!.positions[id].x, { timeout: 15_000 })
      .toBeCloseTo(from.x, 3);
  });
});

test("without a recording the stage uses neutral intensity and still draws", async ({ page, account }) => {
  void account;
  const project = await buildProject(page.request, { stage: "preview" });
  await open(page, `/projects/${project.id}/preview`);
  const stage = page.locator(".stage-frame").first();
  await expect(stage).toHaveAttribute("data-glow-audio", "neutral");
  await expect(stage.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(async () => (await stageInk(page, stage)).inked, { timeout: 20_000 }).toBeGreaterThan(2000);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
});
