import { buildProject, expect, open, reload, setMarkerGuideDone, test } from "./helpers";

const SHOTS = process.env.SHOT_DIR;

/**
 * The marker guide (ADR 0042): a new user's first visit to the Sync workspace
 * opens the walkthrough. Each step is ticked off as the user does it on their
 * own project, and finishing is remembered on the profile.
 */
test("Marker guide: a new user is walked through placing and applying a marker", async ({ page, account }) => {
  void account;
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await setMarkerGuideDone(page.request, false);

  const project = await buildProject(page.request, { recording: true, markers: [] });
  await open(page, `/projects/${project.id}/sync`);

  const coach = page.getByRole("region", { name: "Marker guide walkthrough" });
  const next = coach.getByRole("button", { name: "Next", exact: true });

  await test.step("the intro opens by itself and starts the walkthrough", async () => {
    const intro = page.getByRole("dialog", { name: "Learn to place markers" });
    await expect(intro).toBeVisible({ timeout: 90_000 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/guide-intro.png` });
    await intro.getByRole("button", { name: "Start the walkthrough" }).click();
    await expect(coach).toContainText("step 1 of 7");
    await expect(coach).toContainText("Find a bar to check");
    await expect(page.locator(".engraved-score svg").first()).toBeVisible({ timeout: 60_000 });
  });

  await test.step("find, listen and choose: selecting and playing tick the steps", async () => {
    const score = page.getByRole("region", { name: "Score" });
    await score.getByRole("button", { name: "Select bar 3", exact: true }).click({ position: { x: 12, y: 40 } });
    await expect(coach).toContainText("Done. A bar is selected.");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/guide-step1.png` });
    await next.click();

    await expect(coach).toContainText("Listen before you mark");
    await page.getByRole("button", { name: /^Play from / }).click();
    await expect(coach).toContainText("Done. You played the passage.", { timeout: 30_000 });
    await page.getByRole("region", { name: "Score" }).getByRole("button", { name: "Select bar 3", exact: true }).click({ position: { x: 12, y: 40 } });
    await page.keyboard.press("Space");
    await next.click();

    await expect(coach).toContainText("Choose the right note");
    await coach.getByRole("button", { name: "Good to know" }).click();
    await expect(coach).toContainText("Mark the first place the sync goes wrong");
    await next.click();
  });

  await test.step("add and place the marker", async () => {
    await expect(coach).toContainText("Add the marker");
    const score = page.getByRole("region", { name: "Score" });
    await score.getByRole("button", { name: "Select bar 3", exact: true }).click({ button: "right", position: { x: 12, y: 40 } });
    await page.getByRole("menu").getByRole("menuitem", { name: "Add marker" }).click();
    await expect(coach).toContainText("Done. The marker is on the note.");
    await next.click();

    await expect(coach).toContainText("Move it to where you hear the note");
    // "Next" closed the new marker's popover: open it from the Markers list and nudge it there
    await page.locator('ul[aria-label="Markers"] li button[aria-expanded]').first().click();
    await page.getByRole("button", { name: "+100 ms", exact: true }).first().click();
    await expect(coach).toContainText("Done. The marker moved.");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/guide-place.png` });
    await page.keyboard.press("Escape");
    await next.click();
  });

  await test.step("recompute applies it; finishing is remembered", async () => {
    await expect(coach).toContainText("Recompute to apply it");
    await expect(coach.getByRole("button", { name: "Skip this step" })).toBeVisible();
    await page.getByRole("button", { name: /^Recompute bars? / }).first().click();
    await expect(coach).toContainText("Done. The marker is applied.", { timeout: 90_000 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/guide-recompute.png` });
    await next.click();

    await expect(coach).toContainText("step 7 of 7");
    await coach.getByRole("button", { name: "Finish" }).click();
    await expect(coach).toHaveCount(0);
    await expect.poll(async () => (await page.request.get("/api/me").then((r) => r.json())).profile.preferences.markerGuideDone).toBe(true);
  });

  await test.step("it does not open again; the help button shows the whole guide", async () => {
    await reload(page);
    await expect(page.getByRole("complementary", { name: "Sync sidebar" })).toBeVisible({ timeout: 90_000 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Marker guide", exact: true }).click();
    const guide = page.getByRole("dialog", { name: "Marker guide" });
    await expect(guide).toContainText("Choose the right note");
    await expect(guide).toContainText("Keys");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/guide-reference.png` });
  });

  expect(errors).toEqual([]);
});
