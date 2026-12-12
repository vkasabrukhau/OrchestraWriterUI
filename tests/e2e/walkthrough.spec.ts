import { buildProject, expect, open, passCustomizeSetup, reload, setToursDone, test } from "./helpers";

/**
 * The spotlight walkthroughs (ADR 0048): on a first visit to Sync and to
 * Customize the page dims, one feature at a time is lit with a short box
 * beside it, the last box points at the ? button, and finishing is saved so
 * it doesn't start by itself again. The ? button replays it.
 */
test("the Sync and Customize walkthroughs: first visit, step through, saved, replay from ?", async ({ page, account }) => {
  void account;
  test.setTimeout(240_000);
  const shots = process.env.E2E_SHOTS;
  await page.setViewportSize({ width: 1440, height: 900 });
  await setToursDone(page.request, []);
  const dialog = page.getByRole("dialog", { name: /./ }).filter({ has: page.locator("#tour-title") });
  const toursDone = async () => (await page.request.get("/api/me").then((r) => r.json())).profile.preferences.toursDone as string[];

  const walk = async (name: string, titles: string[], during?: (title: string) => Promise<void>) => {
    for (const [i, title] of titles.entries()) {
      await expect(dialog.locator("#tour-title")).toHaveText(title);
      await during?.(title);
      await expect(dialog).toContainText(`${i + 1} of ${titles.length}`);
      if (shots) {
        await page.waitForTimeout(450);
        await page.screenshot({ path: `${shots}/${name}-${i + 1}.png` });
      }
      await dialog.getByRole("button", { name: i === titles.length - 1 ? "Done" : "Next" }).click();
    }
    await expect(dialog).toHaveCount(0);
  };

  await test.step("Sync: starts by itself and walks through eight boxes", async () => {
    const project = await buildProject(page.request, { recording: true });
    await open(page, `/projects/${project.id}/sync`);
    await expect(dialog).toBeVisible({ timeout: 90_000 });
    // outside the lit area the page can't be clicked
    const url = page.url();
    await page.getByRole("button", { name: "Continue to Customize" }).click({ force: true });
    expect(page.url()).toBe(url);
    await walk("sync", ["The score", "How sure the sync is", "Watch and listen", "Play", "Add a marker", "Apply your markers", "When it sounds right", "See this again"], async (title) => {
      // the lit feature works during the walkthrough: Play plays
      if (title === "Watch and listen") await expect(page.locator("[data-tour-overlay]").getByText("← Playhead")).toBeVisible();
      if (title === "Play") {
        const transport = page.locator('[data-tour="sync-transport"]');
        const play = transport.getByRole("button", { name: "Play", exact: true });
        await expect(play).not.toHaveAttribute("aria-busy", "true", { timeout: 60_000 });
        await expect(play).toBeEnabled({ timeout: 60_000 });
        await play.click();
        await expect(transport.getByRole("button", { name: "Pause" })).toBeVisible();
        await transport.getByRole("button", { name: "Pause" }).click();
      }
      if (title === "Add a marker") await expect(page.locator("[data-tour-overlay]").getByText("Example marker")).toBeVisible();
    });
    await expect.poll(toursDone).toEqual(["sync"]);
    await reload(page);
    await expect(page.getByRole("region", { name: "Score" })).toBeVisible({ timeout: 90_000 });
    await expect(dialog).toHaveCount(0);
  });

  await test.step("Customize: starts by itself; Esc skips it, ? replays it", async () => {
    const project = await buildProject(page.request);
    await open(page, `/projects/${project.id}/customize`);
    await passCustomizeSetup(page);
    await expect(dialog).toBeVisible();
    await walk("customize", [
      "The stage",
      "Try it",
      "Who’s on stage",
      "Colors",
      "The look",
      "Effects",
      "Text on screen",
      "Change a passage",
      "Add an effect",
      "Watch it",
      "See this again",
    ]);
    await expect.poll(toursDone).toEqual(["sync", "customize"]);

    await page.getByRole("button", { name: "Replay the walkthrough" }).click();
    await expect(dialog.locator("#tour-title")).toHaveText("The stage");
    await page.keyboard.press("ArrowRight");
    await expect(dialog.locator("#tour-title")).toHaveText("Try it");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
});
