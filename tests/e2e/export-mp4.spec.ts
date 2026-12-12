import { SHORT_SCORE_FILE, buildProject, expect, open, stepUrl, test } from "./helpers";

/**
 * A complete MP4 export, on a piece short enough to finish on CI. The Stage
 * renders in WebGL, and CI has no GPU: its software GL manages about 4 frames
 * a second, so the 129 s demo recording (workflow-recording.spec.ts) would take
 * ~18 minutes there. This 8 s score is 240 frames: render, encode, mux and the
 * export history run for real, in about a minute.
 */
test("an MP4 of a short score renders to the end at 720p / 30 fps and lands in the history", async ({ page, account }) => {
  void account;
  test.setTimeout(300_000);
  const project = await buildProject(page.request, { score: SHORT_SCORE_FILE, stage: "export" });

  await open(page, `/projects/${project.id}/export`);
  await expect(page).toHaveURL(stepUrl("export"));

  const card = page.getByRole("region", { name: "Video (MP4)" });
  await card.getByRole("radio", { name: "720p" }).click();
  await card.getByRole("radio", { name: "30 fps" }).click();
  await expect(card.getByRole("radio", { name: "720p" })).toBeChecked();
  await expect(card.getByRole("radio", { name: "30 fps" })).toBeChecked();
  // no recording: the audio is generated from the score
  await expect(card.getByRole("radio", { name: "Generated from score" })).toBeChecked();
  await card.getByRole("button", { name: "Render MP4" }).click();

  const result = card.getByTestId("export-result");
  await expect(result).toBeVisible({ timeout: 240_000 });
  await expect(result).toContainText(/\.mp4/);

  const history = page.getByRole("region", { name: "Export history" }).getByRole("listitem");
  await expect(history).toHaveCount(1);
  await expect(history.filter({ hasText: "MP4 · 720p · 30 fps" })).toHaveCount(1);
});
