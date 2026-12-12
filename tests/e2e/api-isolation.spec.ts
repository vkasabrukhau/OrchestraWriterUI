import { ORIGIN, api, deleteAccount, expect, newCredentials, open, prepareContext, signUpViaApi, test } from "./helpers";

test.describe("another user's project", () => {
  // The per-route 404 matrix lives in tests/api/projects.test.ts ("isolation between users"); this covers the pages.
  test("shows not-found to a second signed-in user and stays out of their library", async ({ page, account, browser, clientIp }) => {
    void account;
    const mine = await api(page.request).createProject("Private rehearsal");

    // user B: a separate browser context, so a separate cookie jar
    const other = await browser.newContext({ baseURL: ORIGIN });
    await prepareContext(other, clientIp);
    const intruder = newCredentials("intruder");
    try {
      await signUpViaApi(other.request, intruder, clientIp);
      const theirs = await other.newPage();
      await open(theirs, "/library");
      await expect(theirs.getByRole("heading", { name: "Library", level: 1 })).toBeVisible();
      await expect(theirs.getByText("Private rehearsal")).toHaveCount(0);

      // the workflow pages show not-found rather than A's project
      await open(theirs, `/projects/${mine.id}/customize`);
      await expect(theirs.getByRole("heading", { name: "This page is resting" })).toBeVisible({ timeout: 30_000 });
      await expect(theirs.getByText("Private rehearsal")).toHaveCount(0);
    } finally {
      await deleteAccount(other.request, intruder, clientIp);
      await other.close();
    }

    // A's project is untouched
    const after = await api(page.request).getProject(mine.id);
    expect(after.title).toBe("Private rehearsal");
  });
});
