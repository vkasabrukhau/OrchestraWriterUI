import { SCORE_FILE, expect, open, passCustomizeSetup, projectIdFrom, stepUrl, test } from "./helpers";

/** A transform's own label (ADR 0050): turn it on, write and style it, drag it on the stage; it saves. */
test("a transform label: write it, style it, drag it into place", async ({ page, account }) => {
  void account;
  const shots = process.env.E2E_SHOTS;
  await open(page, "/projects/new");
  await page.getByTestId("score-input").setInputFiles(SCORE_FILE);
  await expect(page.getByRole("region", { name: "Score" }).getByText("Parsed", { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continue to Customize" }).click();
  await expect(page).toHaveURL(stepUrl("customize"));
  await passCustomizeSetup(page);
  const id = projectIdFrom(page);
  const saved = async () => (await (await page.request.get(`/api/projects/${id}`)).json()).project.display?.transforms?.[0]?.label ?? null;

  // T makes a transform at the playhead and selects it (the playhead moves into it)
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.locator("body").press("t");
  const panel = page.locator("#panel-editor");
  await panel.getByRole("switch", { name: "Show a label" }).click();
  await panel.getByLabel("Label text").fill("Theme returns");
  await panel.getByRole("button", { name: "Bold" }).click();
  await panel.getByRole("radio", { name: "Sans" }).click();
  await panel.getByRole("switch", { name: "Box behind the label" }).click();
  await panel.getByRole("button", { name: "Top left" }).click();
  await expect.poll(saved, { timeout: 10_000 }).toMatchObject({ text: "Theme returns", bold: true, font: "sans", box: true, x: 0.05, y: 0.1, align: "left" });

  // the dashed handle sits over the label on the stage; dragging it moves the label
  const handle = page.locator("[data-label-handle]");
  await expect(handle).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/label-1.png` });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 80, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await saved())?.x ?? 0, { timeout: 10_000 }).toBeGreaterThan(0.1);
  if (shots) await page.screenshot({ path: `${shots}/label-2.png` });

  // turning it off removes it
  await panel.getByRole("switch", { name: "Show a label" }).click();
  await expect.poll(saved, { timeout: 10_000 }).toBeNull();
});
