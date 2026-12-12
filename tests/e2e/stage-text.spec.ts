import { SCORE_FILE, expect, open, passCustomizeSetup, projectIdFrom, stepUrl, test } from "./helpers";

/** The text besides the part labels (ADR 0045): set in Customize, shown on the stage and in Preview, saved with the project. */
test("stage text: reword the caption, drop the bar number and the notes; Preview shows and changes the same", async ({ page, account }) => {
  void account;
  const shots = process.env.E2E_SHOTS;
  await open(page, "/projects/new");
  await page.getByTestId("score-input").setInputFiles(SCORE_FILE);
  await expect(page.getByRole("region", { name: "Score" }).getByText("Parsed", { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continue to Customize" }).click();
  await expect(page).toHaveURL(stepUrl("customize"));
  await passCustomizeSetup(page);
  const id = projectIdFrom(page);
  const saved = async () => (await (await page.request.get(`/api/projects/${id}`)).json()).project.display?.stageText ?? null;

  const caption = page.locator("[data-editor-stage]").getByLabel("Caption");
  await expect(caption).toContainText("bar 1 of");

  const panel = page.locator("#panel-editor");
  const section = panel.locator("#side-editor-stage");
  if ((await section.getAttribute("aria-expanded")) === "false") await section.click();
  const title = panel.getByRole("textbox", { name: "Caption title" });
  await title.fill("Live at the Hall");
  await panel.getByRole("switch", { name: "Bar number" }).click();
  await panel.getByRole("switch", { name: "Transform notes" }).click();
  await expect(caption).toHaveText("Live at the Hall");
  await expect.poll(saved, { timeout: 10_000 }).toEqual({ captionTitle: "Live at the Hall", barNumber: false, notes: false });
  if (shots) await page.screenshot({ path: `${shots}/stage-text-customize.png` });

  await page.getByRole("button", { name: "Continue to Preview" }).click();
  await expect(page).toHaveURL(stepUrl("preview"));
  const previewCaption = page.getByLabel("Caption").first();
  await expect(previewCaption).toHaveText("Live at the Hall");

  // Preview has the same settings behind its Text button
  await page.getByRole("button", { name: "Text", exact: true }).click();
  const pop = page.getByRole("dialog", { name: "Text on screen" });
  await pop.getByRole("switch", { name: "Bar number" }).click();
  await expect(previewCaption).toContainText("Live at the Hall · bar 1 of");
  if (shots) await page.screenshot({ path: `${shots}/stage-text-preview.png` });
  await expect.poll(saved, { timeout: 10_000 }).toEqual({ captionTitle: "Live at the Hall", notes: false });
});
