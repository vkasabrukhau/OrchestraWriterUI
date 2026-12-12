import { DEMO, SCORE_FILE, api, expect, open, projectIdFrom, stepUrl, test } from "./helpers";

/**
 * Customize (ADR 0027): first-visit setup (style, then arrangement) with no
 * header or tool bar, then the editor: Viewer, Editor panel, Timeline.
 */
test("Customize: setup, then the Viewer, Editor panel and Timeline", async ({ page, account }) => {
  void account;
  // The Stage renders in WebGL, and CI has no GPU (software GL, about 2x slower than a laptop on it):
  // this one test needs ~55 s on a laptop in software GL and over 120 s on a CI runner.
  test.setTimeout(240_000);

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
    await expect(page.getByRole("list", { name: "Color groups" })).toBeVisible();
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
    // Esc returns the panel to the whole display
    await page.keyboard.press("Escape");
    await expect(panelTitle).toHaveText("Display");
  });

  await test.step("the parts list finds, hides, shows and selects parts, also hidden ones", async () => {
    const parts = page.locator("#panel-editor").getByRole("list", { name: "Parts" });
    const visibleCount = async () => (await api(page.request).getProject(projectId)).display!.visibleParts.length;
    await expect(parts.getByRole("button", { name: /^Hide / })).toHaveCount(DEMO.parts + 5); // parts + one per section

    // hide one part, then a whole section; the list says what is hidden
    await parts.getByRole("button", { name: "Hide Harp" }).click();
    await parts.getByRole("button", { name: "Hide all Brass" }).click();
    await expect(page.getByText(/^4 of 14 hidden$/)).toBeVisible();
    await expect(page.getByText("Unsaved changes")).toBeHidden({ timeout: 15_000 });
    expect(await visibleCount()).toBe(DEMO.parts - 4);

    // a hidden part is not on the stage, but the list still selects it and shows it again
    await parts.getByRole("button", { name: /^Harp/ }).click();
    await expect(panelTitle).toHaveText("Harp");
    await expect(page.getByText("Hidden: not on the stage, in Preview or in the video.")).toBeVisible();
    await page.getByRole("switch", { name: "Show Harp" }).click();
    await expect(page.getByRole("switch", { name: "Show Harp" })).toBeChecked();

    // show only this part, then the earlier set comes back (Brass stays hidden)
    await page.getByRole("button", { name: "Show only this part" }).click();
    await expect(page.getByText("Only Harp is shown")).toBeVisible();
    await page.getByRole("button", { name: "Show the others" }).click();
    await expect(page.getByText("Only Harp is shown")).toHaveCount(0);
    await page.getByRole("button", { name: "Display", exact: true }).click();
    await expect(panelTitle).toHaveText("Display");
    await expect(page.getByText(/^3 of 14 hidden$/)).toBeVisible();

    // search by name, then Show all is one undo step
    await page.getByLabel("Find a part").fill("trum");
    await expect(parts.getByRole("button", { name: /^Trumpet/ })).toBeVisible();
    await expect(parts.getByRole("button", { name: /^Flute/ })).toHaveCount(0);
    await page.getByLabel("Find a part").fill("");
    await page.getByRole("button", { name: "Show all", exact: true }).click();
    await expect(page.getByText(/^All 14 parts shown$/)).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText(/^3 of 14 hidden$/)).toBeVisible();
    await page.getByRole("button", { name: "Show all", exact: true }).click();
  });

  await test.step("labels are one control, and one undo step", async () => {
    const labels = page.getByRole("radiogroup", { name: "Labels" });
    await labels.getByRole("radio", { name: "Every part" }).click();
    await expect(labels.getByRole("radio", { name: "Every part" })).toBeChecked();
    await labels.getByRole("radio", { name: "Off" }).click();
    await expect(page.locator(".stage-frame").getByText("Violin I", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(labels.getByRole("radio", { name: "Every part" })).toBeChecked();
    await labels.getByRole("radio", { name: "Sections" }).click();
  });

  await test.step("ticked parts become a color group whose color follows pitch", async () => {
    await page.getByRole("button", { name: "Select", exact: true }).click();
    await page.getByRole("checkbox", { name: "Tick Violin I", exact: true }).check();
    await page.getByRole("button", { name: "Make a color group of 1" }).click();
    await page.getByLabel("New color group name").fill("Melody");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(panelTitle).toHaveText("Melody");
    await page.getByLabel("Hue varies by").selectOption("pitch");
    await expect(page.getByRole("list", { name: "What color and brightness show here" })).toContainText(/Melody: .*color follows pitch/);
    await expect(page.getByText("Unsaved changes")).toBeHidden({ timeout: 15_000 });
    const { display } = await api(page.request).getProject(projectId);
    const melody = display!.groups!.find((g) => g.name === "Melody")!;
    expect(Object.values(display!.groupOf!).filter((g) => g === melody.id)).toHaveLength(1);
    expect(melody.rule.hue.by).toBe("pitch");
  });

  await test.step("dragging across the ruler marks bars; Add transform makes a clip", async () => {
    const timeline = page.getByRole("region", { name: "Timeline" });
    await expect(timeline.getByText("The whole piece. Drag across bars, or press T, to change a passage.")).toBeVisible();
    const ruler = (await timeline.getByTitle("Click to go there; drag across bars to mark a passage", { exact: true }).boundingBox())!;
    await page.mouse.move(ruler.x + ruler.width * 0.2, ruler.y + ruler.height / 2);
    await page.mouse.down();
    await page.mouse.move(ruler.x + ruler.width * 0.5, ruler.y + ruler.height / 2, { steps: 8 });
    await page.mouse.up();
    await timeline.getByRole("button", { name: "Add transform", exact: true }).click();
    await expect(panelTitle).toHaveText("Transform 1");
    await expect(timeline.getByRole("button", { name: /^Transform 1, replaces/ })).toBeVisible();
    await expect(timeline.getByRole("button", { name: "Add effect" })).toHaveCount(0);
    await expect(page.getByText("Unsaved changes")).toBeHidden({ timeout: 15_000 });
    const { display } = await api(page.request).getProject(projectId);
    expect(display!.transforms).toHaveLength(1);
    expect(display!.transforms![0].end).toBeGreaterThan(display!.transforms![0].start);
    await page.getByRole("button", { name: "Delete transform" }).click();
    await expect(timeline.getByRole("button", { name: /^Transform 1, replaces/ })).toHaveCount(0);
  });

  await test.step("the Timeline: the whole piece, layers holding transforms, drift (ADR 0033)", async () => {
    const timeline = page.getByRole("region", { name: "Timeline" });
    const layers = timeline.getByRole("list", { name: "Layers, top first" });
    const rowLabels = () => layers.getByRole("listitem").evaluateAll((rows) => rows.map((r) => r.getAttribute("aria-label") ?? ""));
    const clip = (name: string) => timeline.getByRole("button", { name: new RegExp(`^${name.replace(/[()]/g, "\\$&")}, `) });
    const ruler = (await timeline.getByTitle("Click to go there; drag across bars to mark a passage", { exact: true }).boundingBox())!;

    // the whole piece is a track of its own: selecting it is the Display view
    await timeline.getByTitle(/edit the whole piece/).click();
    await expect(panelTitle).toHaveText("Display");

    // (the step above left Layer 1 empty) a new transform and its first edits undo as one step
    await expect.poll(rowLabels).toEqual(["Layer 1, 0 transforms"]);
    await page.locator("body").press("t");
    await expect(panelTitle).toHaveText("Transform 1");
    await expect.poll(rowLabels).toEqual(["Layer 1, 1 transform"]);
    await page.getByRole("radio", { name: "Add to" }).click();
    await page.locator("body").press(`${mod}+z`);
    await expect.poll(rowLabels).toEqual(["Layer 1, 0 transforms"]);

    // two transforms on the same bars: the second goes on a new layer above
    await page.locator("body").press("t");
    await page.locator("body").press("Escape");
    await expect(panelTitle).toHaveText("Display");
    await page.locator("body").press("t");
    await expect(panelTitle).toHaveText("Transform 2");
    await expect.poll(rowLabels).toEqual(["Layer 2, 1 transform", "Layer 1, 1 transform"]);

    // ⌘D puts a copy right after it on the same layer
    await page.locator("body").press(`${mod}+d`);
    await expect(panelTitle).toHaveText("Transform 2 copy");
    await expect.poll(rowLabels).toEqual(["Layer 2, 2 transforms", "Layer 1, 1 transform"]);

    // a layer is selected from its row; ⌘[ moves it down; its eye turns it off
    await layers.getByRole("button", { name: "Layer 2", exact: true }).click();
    await expect(panelTitle).toHaveText("Layer 2");
    await page.locator("body").press(`${mod}+BracketLeft`);
    await expect.poll(rowLabels).toEqual(["Layer 1, 1 transform", "Layer 2, 2 transforms"]);
    await layers.getByRole("button", { name: "Turn Layer 2 off" }).click();
    await expect.poll(rowLabels).toEqual(["Layer 1, 1 transform", "Layer 2 (off), 2 transforms"]);
    await page.getByRole("slider", { name: "Opacity" }).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(layers.getByText("95%")).toBeVisible();

    // split (⌘K) at the playhead: put it in the middle of Transform 1 first
    const box = (await clip("Transform 1").boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, ruler.y + ruler.height / 2);
    await clip("Transform 1").click();
    await page.locator("body").press(`${mod}+k`);
    await expect(panelTitle).toHaveText("Transform 1 (2)");
    await expect.poll(rowLabels).toEqual(["Layer 1, 2 transforms", "Layer 2 (off), 2 transforms"]);

    // a transform can be dragged down onto another layer where it's free there (Alt+↓ does it by keyboard)
    await clip("Transform 1 (2)").press("Alt+ArrowDown");
    await expect.poll(rowLabels).toEqual(["Layer 1, 2 transforms", "Layer 2 (off), 2 transforms"]);
    const l3 = page.getByRole("button", { name: "New layer" });
    await l3.click();
    await expect(panelTitle).toHaveText("Layer 3");
    await expect.poll(rowLabels).toEqual(["Layer 3, 0 transforms", "Layer 1, 2 transforms", "Layer 2 (off), 2 transforms"]);
    const from = (await clip("Transform 1 (2)").boundingBox())!;
    await page.mouse.move(from.x + 6, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 6, from.y + from.height / 2 - 26, { steps: 5 });
    await page.mouse.up();
    await expect.poll(rowLabels).toEqual(["Layer 3, 1 transform", "Layer 1, 1 transform", "Layer 2 (off), 2 transforms"]);

    // ⌘Z in the middle of a drag cancels the drag, and only the drag
    const before = (await clip("Transform 1").boundingBox())!;
    await page.mouse.move(before.x + 6, before.y + before.height / 2);
    await page.mouse.down();
    await page.mouse.move(before.x + 6 + Math.min(200, ruler.width / 4), before.y + before.height / 2, { steps: 6 });
    await page.keyboard.press(`${mod}+z`);
    await page.mouse.move(before.x + 6 + Math.min(260, ruler.width / 3), before.y + before.height / 2, { steps: 3 });
    await page.mouse.up();
    await expect.poll(async () => Math.round((await clip("Transform 1").boundingBox())!.x)).toBe(Math.round(before.x));

    // saved: three layers bottom to top, Layer 2 off at 95 %
    await expect(page.getByText("Unsaved changes")).toBeHidden({ timeout: 15_000 });
    const { display } = await api(page.request).getProject(projectId);
    expect(display!.layers!.map((l) => l.name)).toEqual(["Layer 2", "Layer 1", "Layer 3"]);
    expect(display!.layers![0]).toMatchObject({ enabled: false, opacity: 0.95 });
    expect(display!.transforms).toHaveLength(4);

    // clean up for the steps below: deleting a layer deletes its transforms
    for (let i = 0; i < 3; i++) {
      await layers.getByRole("listitem").first().locator("button[title='Double-click to rename']").click();
      await page.getByRole("button", { name: "Delete layer and its transforms" }).click();
    }
    await expect(layers).toHaveCount(0);
  });

  await test.step("render scale lowers the Viewer's canvas resolution", async () => {
    const canvas = page.locator(".stage-frame canvas").first();
    const full = await canvas.evaluate((c: HTMLCanvasElement) => c.width);
    await page.getByRole("radio", { name: "½ resolution" }).click();
    await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width)).toBeLessThan(full * 0.6);
    await page.getByRole("radio", { name: "Full resolution" }).click();
    await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width)).toBe(full);
  });

  await test.step("dock: lines resize panels and columns, and sizes are remembered", async () => {
    const panelBox = async (id: string) => (await page.locator(`#panel-${id}`).boundingBox())!;
    const drag = async (name: string | RegExp, dx: number, dy: number) => {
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
    await drag(/^Resize between the Stage, .* column and Editor$/, -60, 0);
    await expect.poll(async () => (await panelBox("editor")).width).toBeCloseTo(editor + 60, -1);
    const stage = (await panelBox("stage")).height;
    await drag("Resize between Stage and Playback", 0, 40);
    await expect.poll(async () => (await panelBox("stage")).height).toBeCloseTo(stage + 40, -1);
    await page.reload();
    await expect.poll(async () => (await panelBox("editor")).width).toBeCloseTo(editor + 60, -1);
    await expect.poll(async () => (await panelBox("stage")).height).toBeCloseTo(stage + 40, -1);
  });

  await test.step("dock: minimize, maximize and hide; playback keeps working without its panel", async () => {
    const timeline = page.getByRole("region", { name: "Timeline" });
    await page.getByRole("button", { name: "Minimize Timeline" }).click();
    await expect(timeline).toHaveCount(0);
    await page.getByRole("button", { name: "Restore Timeline" }).first().click();
    await expect(timeline).toBeVisible();

    await page.getByRole("button", { name: "Maximize Stage" }).click();
    await expect(page.locator("#panel-editor")).toBeHidden();
    const full = (await page.locator("#panel-stage").boundingBox())!;
    const dock = (await page.locator("[data-dock]").boundingBox())!;
    expect(full.width).toBeCloseTo(dock.width, -1);
    await page.getByRole("button", { name: "Restore the layout" }).click();
    await expect(page.locator("#panel-editor")).toBeVisible();

    // Alt+2 hides the timeline, Alt+1 the Editor panel, Alt+3 shows the score, Alt+4 hides playback
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Alt+2");
    await expect(page.locator("#panel-timeline")).toHaveCount(0);
    await page.keyboard.press("Alt+2");
    await expect(page.locator("#panel-timeline")).toBeVisible();
    await page.keyboard.press("Alt+1");
    await expect(page.locator("#panel-editor")).toHaveCount(0);
    await page.keyboard.press("Alt+1");
    await expect(page.locator("#panel-editor")).toBeVisible();
    await page.keyboard.press("Alt+4");
    await expect(page.locator("#panel-playback")).toHaveCount(0);
    // the clock and Space live with the page, not the transport
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Space");
    await expect.poll(() => page.evaluate(() => document.querySelector<HTMLElement>("[data-editor-stage]") !== null)).toBe(true);
    await page.waitForTimeout(600);
    await page.keyboard.press("Space");
    await page.keyboard.press("Alt+4");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    await expect(page.locator("#panel-playback")).not.toContainText("0:00.000");
  });

  await test.step("dock: move a panel by its menu or by dragging; the stage is never rebuilt", async () => {
    // mark the canvas: the same element after moves and resizes means no remount
    await page.locator(".stage-frame canvas").first().evaluate((c) => ((c as HTMLCanvasElement & { __mark?: number }).__mark = 7));
    await page.getByRole("button", { name: "Timeline panel options" }).click();
    await page.getByRole("menuitem", { name: "New column on the right" }).click();
    // a column of its own right beside the one it left: between the Stage's column and the Editor
    const t = (await page.locator("#panel-timeline").boundingBox())!;
    const st = (await page.locator("#panel-stage").boundingBox())!;
    const e = (await page.locator("#panel-editor").boundingBox())!;
    expect(t.x).toBeGreaterThan(st.x + st.width - 2);
    expect(e.x).toBeGreaterThan(t.x + t.width - 2);
    expect(t.y).toBeLessThan(st.y + 2);

    // drag the Editor by its header to the far left
    const header = (await page.locator("[data-dock-header=editor]").boundingBox())!;
    const dock = (await page.locator("[data-dock]").boundingBox())!;
    await page.mouse.move(header.x + 60, header.y + header.height / 2);
    await page.mouse.down();
    await page.mouse.move(header.x + 120, header.y + 80, { steps: 4 });
    await page.mouse.move(dock.x + 6, dock.y + dock.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await page.locator("#panel-editor").boundingBox())!.x).toBeCloseTo(dock.x, -1);

    // Esc cancels a move in progress
    const before = (await page.locator("#panel-timeline").boundingBox())!;
    const th = (await page.locator("[data-dock-header=timeline]").boundingBox())!;
    await page.mouse.move(th.x + 60, th.y + th.height / 2);
    await page.mouse.down();
    await page.mouse.move(dock.x + 6, dock.y + 100, { steps: 6 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect((await page.locator("#panel-timeline").boundingBox())!.x).toBeCloseTo(before.x, 0);

    expect(await page.locator(".stage-frame canvas").first().evaluate((c) => (c as HTMLCanvasElement & { __mark?: number }).__mark)).toBe(7);
    await page.reload();
    await expect.poll(async () => (await page.locator("#panel-editor").boundingBox())!.x).toBeCloseTo(dock.x, -1);

    // Reset layout puts everything back
    await page.getByRole("button", { name: "Stage panel options" }).click();
    await page.getByRole("menuitem", { name: "Reset layout" }).click();
    await expect.poll(async () => (await page.locator("#panel-editor").boundingBox())!.x).toBeGreaterThan(dock.x + dock.width / 2);
  });

  await test.step("dock: the Score panel opens on demand and follows playback", async () => {
    const score = page.locator("#panel-score");
    await expect(score.getByText(/Page 1 of/)).toHaveCount(0);
    await page.getByRole("button", { name: "Restore Score" }).first().click();
    await expect(score.getByText(/Page 1 of \d+/)).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Minimize Score" }).click();
  });

  await test.step("dock: a narrow window stacks the panels, same elements", async () => {
    await page.locator(".stage-frame canvas").first().evaluate((c) => ((c as HTMLCanvasElement & { __mark?: number }).__mark = 9));
    const wide = page.viewportSize()!;
    await page.setViewportSize({ width: 900, height: 900 });
    const st = (await page.locator("#panel-stage").boundingBox())!;
    const ed = (await page.locator("#panel-editor").boundingBox())!;
    expect(Math.abs(st.x - ed.x)).toBeLessThan(2);
    expect(ed.y).toBeGreaterThan(st.y);
    await expect(page.getByRole("button", { name: "Maximize Stage" })).toHaveCount(0);
    await page.setViewportSize(wide);
    expect(await page.locator(".stage-frame canvas").first().evaluate((c) => (c as HTMLCanvasElement & { __mark?: number }).__mark)).toBe(9);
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
