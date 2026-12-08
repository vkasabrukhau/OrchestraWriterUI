import { SCORE_FILE, expect, open, passCustomizeSetup, reload, stepUrl, test } from "./helpers";

/** Palettes and color ranges by their ends (ADR 0034). */
test("palettes: pick from one, apply it, make your own; a range by its two ends", async ({ page, account }) => {
  void account;
  const shots = process.env.E2E_SHOTS;
  await open(page, "/projects/new");
  await page.getByTestId("score-input").setInputFiles(SCORE_FILE);
  await expect(page.getByRole("region", { name: "Score" }).getByText("Parsed", { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continue to Customize" }).click();
  await expect(page).toHaveURL(stepUrl("customize"));
  await passCustomizeSetup(page);
  const mod = "Control";
  const groups = page.getByRole("list", { name: "Color groups" });

  await test.step("apply a built-in palette to the groups, one undo step", async () => {
    await page.getByRole("button", { name: /^Palettes/ }).click();
    await page.getByLabel("Palette", { exact: true }).selectOption({ label: "Cool" });
    await page.getByRole("button", { name: "Apply to color groups" }).click();
    await groups.getByRole("button", { name: /^Strings\b/ }).click();
    await expect(page.getByRole("region", { name: "Color rule" }).getByLabel("Hue color", { exact: true })).toHaveValue("#5cc8d6");
    if (shots) await page.screenshot({ path: `${shots}/p1-group.png` });
    await page.locator("body").press(`${mod}+z`);
    await expect(page.getByRole("region", { name: "Color rule" }).getByLabel("Hue color", { exact: true })).toHaveValue("#e2b04c");
  });

  await test.step("pick a group color from the palette beside the picker", async () => {
    const rule = page.getByRole("region", { name: "Color rule" });
    await rule.getByRole("button", { name: "Hue color: palette" }).click();
    const pop = page.getByRole("dialog", { name: "Hue color: palette" });
    await expect(pop.getByRole("button", { name: "#4FA3E0" })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/p2-popover.png` });
    await pop.getByRole("button", { name: "#4FA3E0" }).click();
    await expect(pop).toBeHidden();
    await expect(rule.getByLabel("Hue color", { exact: true })).toHaveValue("#4fa3e0");
    // Esc closes the popover only, not the group view
    await rule.getByRole("button", { name: "Hue color: palette" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Hue color: palette" })).toBeHidden();
    await expect(rule).toBeVisible();
  });

  await test.step("a range by its two ends: pick the high end, swap, back to ± spread", async () => {
    const rule = page.getByRole("region", { name: "Color rule" });
    await rule.getByLabel("Hue varies by").selectOption("pitch");
    await expect(rule.getByLabel("Color at low", { exact: true })).toBeVisible();
    await rule.getByRole("button", { name: "Color at high: palette" }).click();
    await page.getByRole("dialog", { name: "Color at high: palette" }).getByRole("button", { name: "#8F6FE0" }).click();
    await expect(rule.getByLabel("Color at high", { exact: true })).toHaveValue("#8f6fe0");
    await expect(rule.getByText("Spread", { exact: true })).toBeHidden();
    if (shots) await page.screenshot({ path: `${shots}/p3-ends.png` });
    const low = await rule.getByLabel("Color at low", { exact: true }).inputValue();
    await rule.getByRole("button", { name: "Swap ends" }).click();
    await expect(rule.getByLabel("Color at low", { exact: true })).toHaveValue("#8f6fe0");
    await expect(rule.getByLabel("Color at high", { exact: true })).toHaveValue(low);
    await rule.getByRole("button", { name: "Use ± spread" }).click();
    await expect(rule.getByText("Spread", { exact: true })).toBeVisible();
  });

  await test.step("make a palette from the groups; it's saved to the account", async () => {
    await page.getByRole("button", { name: "Display" }).first().click();
    await page.getByRole("button", { name: "New palette from the groups" }).click();
    await expect(page.getByLabel("Palette name")).toHaveValue("My palette 1");
    await page.getByLabel("Palette name").fill("Night");
    await page.getByLabel("Palette name").press("Enter");
    await page.getByRole("button", { name: "Add a color" }).click();
    if (shots) await page.screenshot({ path: `${shots}/p4-mine.png` });
    await expect
      .poll(async () => (await (await page.request.get("/api/me")).json()).profile.preferences.palettes.map((p: { name: string }) => p.name))
      .toEqual(["Night"]);
    await reload(page);
    if (!(await page.getByLabel("Palette name").isVisible())) await page.getByRole("button", { name: /^Palettes/ }).click();
    await expect(page.getByLabel("Palette name")).toHaveValue("Night");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByLabel("Palette", { exact: true })).toHaveValue("preset-concert");
  });
});
