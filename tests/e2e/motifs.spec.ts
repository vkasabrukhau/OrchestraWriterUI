import { buildProject, expect, open, passCustomizeSetup, reload, test } from "./helpers";

/**
 * Motifs on the Customize page (ADR 0035, 0039): find, keep, mark bars on the
 * Timeline, find similar, saved with the project. Motifs is a Display section
 * of the Editor panel; the open motif's passages are a row on the Timeline.
 */
test("finds motifs, keeps one, finds passages like marked bars, and saves them", async ({ page, account }) => {
  void account;
  const project = await buildProject(page.request);
  await open(page, `/projects/${project.id}/customize`);
  await passCustomizeSetup(page);

  const header = page.locator('[data-sidebar-section="editor-motifs"]');
  const motifs = page.getByRole("group", { name: "Motifs" });
  const timeline = page.getByRole("region", { name: "Timeline" });
  // Motifs sits inside the Effects section (ADR 0053)
  const effects = page.locator('[data-sidebar-section="editor-effects"]');
  const openMotifs = async () => {
    if ((await effects.getAttribute("aria-expanded")) !== "true") await effects.click();
    if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  };

  await test.step("the Motifs section starts empty", async () => {
    await openMotifs();
    await expect(motifs.getByText(/No motifs yet/)).toBeVisible();
  });

  await test.step("Find motifs suggests motifs and shows the first one's passages on the Timeline", async () => {
    await motifs.getByRole("button", { name: "Find motifs" }).click();
    const first = motifs.getByRole("button", { name: /^Motif A/ });
    await expect(first).toBeVisible({ timeout: 15_000 });
    await expect(first).toHaveAttribute("aria-expanded", "true");
    const passages = timeline.getByRole("list", { name: "Passages of Motif A" });
    await expect(passages.getByRole("listitem").first()).toBeAttached();
    await motifs.getByRole("button", { name: "Keep" }).click();
    await expect(first.getByText("Kept")).toBeVisible();
  });

  await test.step("bars marked on the Timeline ruler feed Find similar", async () => {
    const ruler = (await timeline.getByTitle("Click to go there; drag across bars to mark a passage", { exact: true }).boundingBox())!;
    await page.mouse.move(ruler.x + ruler.width * 0.02, ruler.y + ruler.height / 2);
    await page.mouse.down();
    await page.mouse.move(ruler.x + ruler.width * 0.08, ruler.y + ruler.height / 2, { steps: 6 });
    await page.mouse.up();
    await motifs.getByRole("button", { name: "Use marked bars" }).click();
    const from = Number(await motifs.getByLabel("From bar").inputValue());
    const to = Number(await motifs.getByLabel("To bar").inputValue());
    expect(from).toBeGreaterThanOrEqual(1);
    expect(to).toBeGreaterThanOrEqual(from);
    await motifs.getByRole("button", { name: "Find similar" }).click();
    await expect(motifs.getByRole("button", { name: /^Motif B/ })).toBeVisible();
  });

  await test.step("motifs are saved with the project", async () => {
    await expect.poll(async () => (await (await page.request.get(`/api/projects/${project.id}`)).json()).project.motifs?.motifs.length ?? 0, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
    await reload(page);
    await openMotifs();
    await expect(motifs.getByRole("button", { name: /^Motif A/ }).getByText("Kept")).toBeVisible();
    await expect(motifs.getByRole("button", { name: /^Motif B/ })).toBeVisible();
  });
});
