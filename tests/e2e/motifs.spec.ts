import { buildProject, expect, open, reload, test } from "./helpers";

/** Motifs on the Customize page (ADR 0027): find, keep, pick bars on a lane, find similar, saved with the project. */
test("finds motifs, keeps one, finds passages like picked bars, and saves them", async ({ page, account }) => {
  void account;
  const project = await buildProject(page.request);
  await open(page, `/projects/${project.id}/customize`);

  const panel = page.getByRole("complementary", { name: "Properties panel" });
  const motifs = panel.getByRole("group", { name: "Motifs" });
  const lanes = page.getByTestId("part-lanes");

  await test.step("the Motifs tab starts empty", async () => {
    await panel.getByRole("tab", { name: "Motifs" }).click();
    await expect(motifs.getByText(/No motifs yet/)).toBeVisible();
  });

  await test.step("Find motifs suggests motifs and outlines the first on the lanes", async () => {
    await motifs.getByRole("button", { name: "Find motifs" }).click();
    const first = motifs.getByRole("button", { name: /^Motif A/ });
    await expect(first).toBeVisible({ timeout: 15_000 });
    await expect(first).toHaveAttribute("aria-expanded", "true");
    await expect(lanes.locator('rect[stroke="var(--ink)"]').first()).toBeAttached();
    await motifs.getByRole("button", { name: "Keep" }).click();
    await expect(first.getByText("Kept")).toBeVisible();
  });

  await test.step("dragging across a lane picks bars for Find similar", async () => {
    await page.getByRole("button", { name: "Select bars for Find similar" }).click();
    // opening a motif scrolls the lanes to it; start from bar 1 of the first lane
    await lanes.evaluate((el) => el.scrollTo(0, 0));
    const svg = lanes.locator("svg.cursor-crosshair");
    const box = (await svg.boundingBox())!;
    // the first lane, from the start of bar 1 to the middle of bar 2
    const width = Number(await svg.getAttribute("width"));
    const pxPerBar = (width - 24) / 56;
    await page.mouse.move(box.x + 2, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + pxPerBar * 1.5, box.y + 10, { steps: 4 });
    await page.mouse.up();
    await expect(motifs.getByLabel("From bar")).toHaveValue("1");
    await expect(motifs.getByLabel("To bar")).toHaveValue("2");
    await motifs.getByRole("button", { name: "Find similar" }).click();
    await expect(motifs.getByRole("button", { name: /^Motif B/ })).toBeVisible();
  });

  await test.step("motifs are saved with the project", async () => {
    await expect(page.getByText("Saved", { exact: false }).first()).toBeVisible({ timeout: 10_000 });
    await expect.poll(async () => (await (await page.request.get(`/api/projects/${project.id}`)).json()).project.motifs?.motifs.length ?? 0).toBeGreaterThanOrEqual(2);
    await reload(page);
    await panel.getByRole("tab", { name: "Motifs" }).click();
    await expect(motifs.getByRole("button", { name: /^Motif A/ }).getByText("Kept")).toBeVisible();
    await expect(motifs.getByRole("button", { name: /^Motif B/ })).toBeVisible();
  });
});
