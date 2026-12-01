import { DEMO, SCORE_FILE, api, expect, open, projectIdFrom, stepUrl, test } from "./helpers";

/**
 * Customize (ADR 0027): first-visit setup (style, then arrangement) with no
 * header or tool bar, then the editor: Viewer, Editor panel, Timeline.
 */
test("Customize: setup, then the Viewer, Editor panel and Timeline", async ({ page, account }) => {
  void account;

  await open(page, "/projects/new");
  await page.getByTestId("score-input").setInputFiles(SCORE_FILE);
  await expect(page.getByRole("region", { name: "Score" }).getByText("Parsed", { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continue to Customize" }).click();
  await expect(page).toHaveURL(stepUrl("customize"));
  const projectId = projectIdFrom(page);
  const steps = page.getByRole("navigation", { name: "Project steps" });

  await test.step("the style chooser shows only the two styles", async () => {
    await expect(page.getByRole("button", { name: "Standard" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Abstract" })).toHaveAttribute("aria-disabled", "true");
    await expect(steps).toHaveCount(0);
    await expect(page.getByRole("toolbar", { name: "Editing tools" })).toHaveCount(0);
    await expect(page).toHaveURL(/#style$/);
  });

  const presets = page.getByRole("radiogroup", { name: "Arrangement" });

  await test.step("Standard opens the arrangement; Back returns to the styles", async () => {
    await page.getByRole("button", { name: "Standard" }).click();
    await expect(presets).toBeVisible();
    await expect(page).toHaveURL(/#arrangement$/);
    // the suggestion comes first and is the one in use
    await expect(presets.getByRole("radio").first()).toHaveAttribute("aria-checked", "true");
    await expect(presets.getByRole("radio", { name: /Original seating/ })).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Parts" }).getByRole("button")).toHaveCount(DEMO.parts);
    await expect(steps).toHaveCount(0);
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("button", { name: "Standard" })).toBeVisible();
  });

  await test.step("a refresh resumes the arrangement; Confirm opens the editor", async () => {
    await page.getByRole("button", { name: "Standard" }).click();
    await presets.getByRole("radio", { name: /Chamber group/ }).click();
    await page.reload();
    await expect(presets).toBeVisible();
    await presets.getByRole("radio", { name: /Chamber group/ }).click();
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByRole("heading", { name: "Customize the display", level: 1 })).toBeAttached();
    await expect(steps.getByRole("link", { name: "Customize" })).toHaveAttribute("aria-current", "step");
    await expect(page).not.toHaveURL(/#/);
    await expect(page.getByText("Unsaved changes")).toBeHidden({ timeout: 15_000 });
    const { display } = await api(page.request).getProject(projectId);
    expect(display?.layout).toEqual({ style: "standard", preset: "chamber-group", confirmed: true });
  });

  await test.step("undo never sends the user back to setup, and a reload stays in the editor", async () => {
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("region", { name: "Section colors" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Customize the display", level: 1 })).toBeAttached();
    await expect(page.getByRole("button", { name: "Standard" })).toHaveCount(0);
  });

  const panelTitle = page.locator("#editor-panel-title");
  const posX = page.getByLabel("Position X");
  const mod = (await page.evaluate(() => /mac/i.test((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform)))
    ? "Meta"
    : "Control";

  await test.step("clicking a glow opens the part; arrows nudge it; undo and redo", async () => {
    const { display } = await api(page.request).getProject(projectId);
    const violin = Object.entries(display!.positions).find(([id]) => id === "P10") ?? Object.entries(display!.positions)[0];
    const box = (await page.locator(".stage-frame").boundingBox())!;
    await page.mouse.click(box.x + violin[1].x * box.width, box.y + violin[1].y * box.height);
    await expect(page.getByRole("region", { name: "Selected part" })).toBeVisible();
    const startX = Number(await posX.inputValue());
    await page.getByRole("group", { name: /Orchestra stage/ }).focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
    await expect.poll(async () => Number(await posX.inputValue())).toBeCloseTo(startX + 3, 1);
    await page.keyboard.press(`${mod}+z`);
    await expect.poll(async () => Number(await posX.inputValue())).toBeCloseTo(startX + 2, 1);
    await page.keyboard.press(`${mod}+Shift+z`);
    await expect.poll(async () => Number(await posX.inputValue())).toBeCloseTo(startX + 3, 1);
    // Esc returns the panel to Main
    await page.keyboard.press("Escape");
    await expect(panelTitle).toHaveText("Main");
  });

  await test.step("transforms and effects on the timeline switch the Editor panel", async () => {
    const timeline = page.getByRole("region", { name: "Timeline" });
    await timeline.getByRole("button", { name: "Add transform" }).click();
    await expect(panelTitle).toHaveText("Transform 1");
    await page.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Override" }).click();
    await expect(timeline.getByRole("button", { name: "Transform 1 (override)" })).toBeVisible();
    await timeline.getByRole("button", { name: "Add transform" }).click();
    await expect(panelTitle).toHaveText("Transform 2");
    await timeline.getByRole("button", { name: "Add effect" }).click();
    await expect(panelTitle).toHaveText("Effect 1");
    await timeline.getByRole("button", { name: "Transform 1 (override)" }).click();
    await expect(panelTitle).toHaveText("Transform 1");
    await page.getByRole("button", { name: "Back to Main" }).click();
    await expect(panelTitle).toHaveText("Main");
    await timeline.getByRole("button", { name: "Effect 1" }).click();
    await page.getByRole("button", { name: "Delete effect" }).click();
    await expect(timeline.getByRole("button", { name: "Effect 1" })).toHaveCount(0);
    await expect(panelTitle).toHaveText("Main");
  });

  await test.step("render scale lowers the Viewer's canvas resolution", async () => {
    const canvas = page.locator(".stage-frame canvas").first();
    const full = await canvas.evaluate((c: HTMLCanvasElement) => c.width);
    await page.getByRole("radio", { name: "½ resolution" }).click();
    await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width)).toBeLessThan(full * 0.6);
    await page.getByRole("radio", { name: "Full resolution" }).click();
    await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width)).toBe(full);
  });

  await test.step("the panels resize and toggle; sizes are remembered", async () => {
    const panelBox = async (id: string) => (await page.locator(`#panel-${id}`).boundingBox())!;
    const drag = async (name: string, dx: number, dy: number) => {
      const h = (await page.getByRole("separator", { name }).boundingBox())!;
      const x = h.x + h.width / 2;
      const y = h.y + h.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx / 2, y + dy / 2);
      await page.mouse.move(x + dx, y + dy);
      await page.mouse.up();
    };
    const editor = (await panelBox("editor")).width;
    await drag("Resize editor panel", -60, 0);
    await expect.poll(async () => (await panelBox("editor")).width).toBeCloseTo(editor + 60, -1);
    const timeline = (await panelBox("timeline")).height;
    await drag("Resize timeline", 0, -40);
    await expect.poll(async () => (await panelBox("timeline")).height).toBeCloseTo(timeline + 40, -1);
    await page.reload();
    await expect.poll(async () => (await panelBox("editor")).width).toBeCloseTo(editor + 60, -1);
    await page.getByRole("separator", { name: "Resize editor panel" }).dblclick();
    await page.getByRole("separator", { name: "Resize timeline" }).dblclick();

    // Alt+2 hides the timeline, Alt+1 the Editor panel
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Alt+2");
    await expect(page.locator("#panel-timeline")).toHaveCount(0);
    await page.keyboard.press("Alt+2");
    await expect(page.locator("#panel-timeline")).toBeVisible();
    await page.keyboard.press("Alt+1");
    await expect(page.locator("#panel-editor")).toHaveCount(0);
    await page.keyboard.press("Alt+1");
    await expect(page.locator("#panel-editor")).toBeVisible();
  });

  await test.step("Arrangement reopens setup from the editor; Back returns without changes", async () => {
    await page.getByRole("button", { name: "Arrangement" }).click();
    const original = presets.getByRole("radio", { name: /Original seating/ });
    await expect(original).toHaveAttribute("aria-checked", "true");
    await expect(presets.getByRole("radio").first()).toHaveAccessibleName(/Original seating/);
    await expect(steps).toHaveCount(0);
    await presets.getByRole("radio", { name: /Symphony orchestra/ }).click();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { name: "Customize the display", level: 1 })).toBeAttached();
    await expect(page.getByRole("button", { name: "Redo" })).toBeDisabled();

    // leaving the page from an Arrangement opened in the editor: the next visit opens the editor
    await page.getByRole("button", { name: "Arrangement" }).click();
    await expect(presets).toBeVisible();
    await page.goBack();
    await expect(page).not.toHaveURL(stepUrl("customize"));
    await open(page, `/projects/${projectId}/customize`);
    await expect(page.getByRole("heading", { name: "Customize the display", level: 1 })).toBeAttached();
    await expect(presets).toHaveCount(0);
  });

  await test.step("the ⋯ menu holds every menu, at any width", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("menuitem", { name: "More" }).click();
    await expect(page.getByRole("group", { name: "Edit" }).getByRole("menuitem", { name: "Reset all positions" })).toBeVisible();
    await expect(page.getByRole("group", { name: "View" }).getByRole("menuitemcheckbox", { name: "Timeline" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Continue to Preview" })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await test.step("edits autosave, and Preview drops the editor surface", async () => {
    await expect(page.getByText("Unsaved changes")).toBeHidden({ timeout: 15_000 });
    await page.getByRole("button", { name: "Continue to Preview" }).click();
    await expect(page).toHaveURL(stepUrl("preview"));
    await expect(page.locator("html")).not.toHaveAttribute("data-surface", "editor");
  });
});
