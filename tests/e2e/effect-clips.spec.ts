import type { Page } from "@playwright/test";
import { buildProject, expect, open, passCustomizeSetup, reload, test } from "./helpers";

/** The Editor panel (ADR 0031); its title names the view: "Display", or the open clip. */
const editorPanel = (page: Page) => page.getByRole("complementary").filter({ has: page.locator("#editor-panel-title") });

/** Open a Display section of the Editor panel (ADR 0039: Effects, Motifs) if it is closed. */
async function openDisplaySection(page: Page, id: string): Promise<void> {
  const header = page.locator(`[data-sidebar-section="editor-${id}"]`);
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
}

/** Effect clips on the Customize page (ADR 0036, 0039): draw a clip on the Timeline's effects row, edit it in the Editor panel, saved with display. */
test("draws an effect clip, picks its parts and look, and saves it", async ({ page, account }) => {
  void account;
  const project = await buildProject(page.request);
  await open(page, `/projects/${project.id}/customize`);
  await passCustomizeSetup(page);

  const panel = editorPanel(page);
  const title = page.locator("#editor-panel-title");
  const track = page.getByRole("listbox", { name: /Effect clips/ });

  await test.step("dragging on the effects track adds a clip and opens it", async () => {
    await expect(track).toBeVisible();
    const box = (await track.boundingBox())!;
    await page.mouse.move(box.x + 4, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(track.getByRole("option", { name: /Effect 1/ })).toBeVisible();
    // the clip opens in the Editor panel, and drawing one turns on clips mode
    await expect(title).toHaveText("Effect 1");
    await page.keyboard.press("Escape");
    await expect(title).toHaveText("Display");
    await openDisplaySection(page, "effects");
    await expect(panel.getByRole("group", { name: "Effects" }).getByRole("radio", { name: "Effect clips" })).toHaveAttribute("aria-checked", "true");
    await track.getByRole("option", { name: /Effect 1/ }).click();
    await expect(title).toHaveText("Effect 1");
  });

  await test.step("the clip's parts, fade and look can be edited", async () => {
    const settings = panel.getByRole("group", { name: "Effect 1 settings" });
    await settings.getByRole("button", { name: "Parts playing here" }).click();
    await expect(settings.getByText(/^[1-9]\d* of \d+$/)).toBeVisible();
    await settings.getByRole("radio", { name: "Rose" }).first().click();
    await expect(settings.getByRole("radio", { name: "Rose" }).first()).toHaveAttribute("aria-checked", "true");
    await settings.getByLabel("Name").fill("Opening glow");
    await settings.getByLabel("Name").press("Enter");
    await expect(track.getByRole("option", { name: /Opening glow/ })).toBeVisible();
  });

  await test.step("clips are saved with display", async () => {
    await expect
      .poll(async () => (await (await page.request.get(`/api/projects/${project.id}`)).json()).project.display?.effectClips?.[0]?.name ?? null, { timeout: 10_000 })
      .toBe("Opening glow");
    await reload(page);
    await expect(page.getByRole("listbox", { name: /Effect clips/ }).getByRole("option", { name: /Opening glow/ })).toBeVisible();
  });

  await test.step("hiding note rings keeps the clip, marks it hidden, and is saved (ADR 0040)", async () => {
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    await page.keyboard.press("Escape");
    await expect(page.locator("#editor-panel-title")).toHaveText("Display");
    await openDisplaySection(page, "effects");
    const show = editorPanel(page).getByRole("switch", { name: "Show note rings" });
    await expect(show).toBeChecked();
    await show.click();
    await expect(show).not.toBeChecked();
    await expect(page.getByRole("listbox", { name: /Effect clips/ }).getByRole("option", { name: /Opening glow \(hidden\)/ })).toBeVisible();
    await expect
      .poll(async () => (await (await page.request.get(`/api/projects/${project.id}`)).json()).project.display?.hiddenEffects ?? null, { timeout: 10_000 })
      .toEqual(["note-rings"]);
    await show.click();
    await expect(page.getByRole("listbox", { name: /Effect clips/ }).getByRole("option", { name: /Opening glow \(hidden\)/ })).toHaveCount(0);
  });

  await test.step("Delete removes the selected clip", async () => {
    const option = page.getByRole("listbox", { name: /Effect clips/ }).getByRole("option", { name: /Opening glow/ });
    await option.click();
    await page.keyboard.press("Delete");
    await expect(option).toHaveCount(0);
  });

  await test.step("with the track focused, Cmd/Ctrl+D duplicates and Cmd/Ctrl+Z undoes each step", async () => {
    // the app's modifier follows the platform it reports (Playwright's Desktop Chrome reports Windows)
    const mod = (await page.evaluate(() => /mac/i.test((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform)))
      ? "Meta"
      : "Control";
    const options = page.getByRole("listbox", { name: /Effect clips/ }).getByRole("option");
    await page.keyboard.press(`${mod}+z`); // undo the Delete
    await expect(options).toHaveCount(1);
    await options.first().click();
    for (let i = 0; i < 3; i++) await page.keyboard.press(`${mod}+d`);
    await expect(options).toHaveCount(4);
    for (let i = 0; i < 3; i++) await page.keyboard.press(`${mod}+z`);
    await expect(options).toHaveCount(1);
    await expect(options.first()).toHaveAccessibleName(/Opening glow/);
  });

  await test.step("a click on empty track space adds nothing; a short drag adds a one-bar clip", async () => {
    const track = page.getByRole("listbox", { name: /Effect clips/ });
    const options = track.getByRole("option");
    const box = (await track.boundingBox())!;
    const x = box.x + box.width - 40;
    const y = box.y + box.height - 3;
    await page.mouse.click(x, y);
    await expect(options).toHaveCount(1);
    await page.mouse.move(x - 20, y);
    await page.mouse.down();
    await page.mouse.move(x - 12, y, { steps: 2 });
    await page.mouse.up();
    await expect(options).toHaveCount(2);
    // not a sliver: the saved clip spans a whole bar
    await expect
      .poll(async () => {
        const clips = (await (await page.request.get(`/api/projects/${project.id}`)).json()).project.display?.effectClips ?? [];
        const c = clips[1];
        return c ? { bars: c.end.bar - c.start.bar, beat: c.end.beat === c.start.beat } : null;
      }, { timeout: 10_000 })
      .toEqual({ bars: 1, beat: true });
  });
});

/** Finding an effect (ADR 0037): quick insert with E, and dragging a card from the library onto the track. */
test("inserts an effect from quick insert and from the library", async ({ page, account }) => {
  void account;
  const project = await buildProject(page.request);
  await open(page, `/projects/${project.id}/customize`);
  await passCustomizeSetup(page);

  const track = page.getByRole("listbox", { name: /Effect clips/ });
  const panel = editorPanel(page);

  await test.step("E opens quick insert; typing and Enter add the effect at the playhead", async () => {
    await expect(track).toBeVisible();
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    await page.keyboard.press("e");
    const box = page.getByRole("combobox", { name: "Search effects" });
    await expect(box).toBeFocused();
    await box.fill("ring");
    await expect(page.getByRole("option", { name: /Note rings/ })).toHaveAttribute("aria-selected", "true");
    await box.press("Enter");
    await expect(track.getByRole("option", { name: /Effect 1/ })).toBeVisible();
    await expect(box).toHaveCount(0);
  });

  await test.step("the effect is remembered as recently used", async () => {
    await expect
      .poll(async () => (await (await page.request.get("/api/me")).json()).profile.preferences.recentEffects, { timeout: 10_000 })
      .toEqual(["note-rings"]);
    await page.getByRole("button", { name: "Insert effect" }).click();
    await expect(page.getByRole("group", { name: "Recent" }).getByRole("option", { name: /Note rings/ })).toBeVisible();
    await page.keyboard.press("Escape");
  });

  await test.step("a library card dragged onto the track adds a second clip", async () => {
    await track.getByRole("option", { name: /Effect 1/ }).click();
    await page.keyboard.press("Escape"); // leave the clip: the panel is Display again
    await expect(page.locator("#editor-panel-title")).toHaveText("Display");
    await openDisplaySection(page, "effects");
    const card = panel.getByRole("button", { name: /Note rings/ }).first();
    const box = (await track.boundingBox())!;
    await card.dragTo(track, { targetPosition: { x: Math.min(box.width - 10, 400), y: box.height / 2 } });
    await expect(track.getByRole("option", { name: /Effect 2/ })).toBeVisible();
  });

  await test.step("clips that overlap get their own sub-row, the newer one above, and both stay clickable", async () => {
    const before = (await track.boundingBox())!.height;
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    await page.keyboard.press("e");
    await page.getByRole("combobox", { name: "Search effects" }).press("Enter"); // at the playhead, over Effect 1
    const first = track.getByRole("option", { name: /Effect 1/ });
    const newer = track.getByRole("option", { name: /Effect 3/ });
    await expect(newer).toBeVisible();
    expect((await track.boundingBox())!.height).toBeGreaterThan(before);
    expect((await newer.boundingBox())!.y).toBeLessThan((await first.boundingBox())!.y);
    await first.click();
    await expect(first).toHaveAttribute("aria-selected", "true");
  });
});

/** Spotlight, rhythm line and pitch trail clips (ADR 0038): insert each, change its settings, drag a trail head. */
test("adds a spotlight, a rhythm line and a pitch trail and edits their settings", async ({ page, account }) => {
  void account;
  const project = await buildProject(page.request);
  await open(page, `/projects/${project.id}/customize`);
  await passCustomizeSetup(page);

  const track = page.getByRole("listbox", { name: /Effect clips/ });
  const panel = editorPanel(page);
  const insert = async (query: string, name: RegExp) => {
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    await page.keyboard.press("e");
    const box = page.getByRole("combobox", { name: "Search effects" });
    await box.fill(query);
    await expect(page.getByRole("option", { name })).toHaveAttribute("aria-selected", "true");
    await box.press("Enter");
  };
  const saved = async () => (await (await page.request.get(`/api/projects/${project.id}`)).json()).project.display?.effectClips ?? [];

  await test.step("spotlight: several parts, darkness", async () => {
    await expect(track).toBeVisible();
    await insert("spotlight", /Spotlight/);
    const settings = panel.getByRole("group", { name: "Effect 1 settings" });
    await settings.getByRole("button", { name: "Parts playing here" }).click();
    await expect(settings.getByText(/^([2-9]|\d{2,}) of \d+$/)).toBeVisible();
    const darkness = settings.getByRole("slider", { name: "Darkness" });
    await darkness.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await saved())[0]?.darkness, { timeout: 10_000 }).toBeCloseTo(0.61, 5);
  });

  await test.step("rhythm line: whole stage, even accent, hidden resting particles", async () => {
    await insert("rhythm", /Rhythm line/);
    await expect(track.getByRole("option", { name: /Effect 2, Rhythm line, whole stage/ })).toBeVisible();
    const settings = panel.getByRole("group", { name: "Effect 2 settings" });
    await expect(settings.getByRole("button", { name: "Parts playing here" })).toHaveCount(0);
    await settings.getByRole("radio", { name: "Even" }).click();
    await settings.getByRole("switch", { name: "Hide resting particles" }).click();
    await expect.poll(async () => (await saved())[1], { timeout: 10_000 }).toMatchObject({ effect: "rhythm-line", accent: "even", hideResting: true, parts: [] });
  });

  await test.step("pitch trail: direction, and a head dragged on the stage", async () => {
    await insert("pitch", /Pitch trail/);
    const settings = panel.getByRole("group", { name: "Effect 3 settings" });
    await settings.getByRole("button", { name: "Parts playing here" }).click();
    await settings.getByRole("button", { name: "Drift up" }).click();
    await expect(settings.getByText(/Higher notes sit toward the left/)).toBeVisible();
    const handle = page.getByRole("button", { name: /trail head/ }).first();
    await expect(handle).toBeVisible();
    const hb = (await handle.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + 60, hb.y - 40, { steps: 5 });
    await page.mouse.up();
    await expect(settings.getByRole("button", { name: "Reset dragged heads" })).toBeVisible();
    await expect
      .poll(async () => {
        const t = (await saved())[2];
        return t ? { angle: t.angle, heads: Object.keys(t.heads).length } : null;
      }, { timeout: 10_000 })
      .toEqual({ angle: 90, heads: 1 });
  });
});
