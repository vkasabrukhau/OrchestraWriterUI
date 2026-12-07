import { buildProject, expect, open, reload, test } from "./helpers";

/** Effect clips on the Customize page (ADR 0028): draw a clip on the effects track, edit it, saved with display. */
test("draws an effect clip, picks its parts and look, and saves it", async ({ page, account }) => {
  void account;
  const project = await buildProject(page.request);
  await open(page, `/projects/${project.id}/customize`);

  const panel = page.getByRole("complementary", { name: "Properties panel" });
  const effects = panel.getByRole("group", { name: "Effects" });
  const track = page.getByRole("listbox", { name: /Effect clips/ });

  await test.step("dragging on the effects track adds a clip and opens it", async () => {
    await expect(track).toBeVisible();
    const box = (await track.boundingBox())!;
    await page.mouse.move(box.x + 4, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(track.getByRole("option", { name: /Effect 1/ })).toBeVisible();
    await expect(panel.getByRole("tab", { name: "Effects" })).toHaveAttribute("aria-selected", "true");
    await expect(effects.getByRole("radio", { name: "Effect clips" })).toHaveAttribute("aria-checked", "true");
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

  await test.step("Delete removes the selected clip", async () => {
    const option = page.getByRole("listbox", { name: /Effect clips/ }).getByRole("option", { name: /Opening glow/ });
    await option.click();
    await page.keyboard.press("Delete");
    await expect(option).toHaveCount(0);
  });
});

/** Finding an effect (ADR 0029): quick insert with E, and dragging a card from the library onto the track. */
test("inserts an effect from quick insert and from the library", async ({ page, account }) => {
  void account;
  const project = await buildProject(page.request);
  await open(page, `/projects/${project.id}/customize`);

  const track = page.getByRole("listbox", { name: /Effect clips/ });
  const panel = page.getByRole("complementary", { name: "Properties panel" });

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
    await page.keyboard.press("Escape"); // deselect, so the library is open
    await panel.getByRole("tab", { name: "Effects" }).click();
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
