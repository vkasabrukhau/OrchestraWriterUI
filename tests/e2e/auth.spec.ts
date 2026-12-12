import { expect, open, test } from "./helpers";

test.describe("accounts", () => {
  test("signing up lands on an empty library", async ({ page, credentials }) => {
    await open(page, "/sign-up");
    await page.getByLabel("Name").fill(credentials.name);
    await page.getByLabel("Email").fill(credentials.email);
    await page.getByLabel("Password", { exact: true }).fill(credentials.password);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/library$/);
    await expect(page.getByRole("heading", { name: "Library", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Start with a score" })).toBeVisible();
    await expect(page.getByText("0 scores")).toBeVisible();
  });

  test("after signing out, signing in from a protected link returns to that page", async ({ page, account }) => {
    await open(page, "/library");
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);

    // the session is really gone: a protected page bounces with next
    await open(page, "/programs");
    await expect(page).toHaveURL((url) => url.pathname === "/sign-in" && url.searchParams.get("next") === "/programs");

    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(account.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    await expect(page).toHaveURL(/\/programs$/);
    await expect(page.getByRole("heading", { name: "Programs", level: 1 })).toBeVisible();
  });

  test("a wrong password shows an error and stays on sign-in", async ({ page, context, account }) => {
    await context.clearCookies();
    await open(page, "/sign-in");
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(`${account.password}-wrong`);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    // Next's route announcer is also an alert; pick ours by its text
    await expect(page.getByRole("alert").filter({ hasText: "That email and password don't match." })).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
  });
});

test.describe("response headers", () => {
  test("pages and API responses carry the security headers and do not name the framework", async ({ request }) => {
    for (const path of ["/sign-in", "/api/health"]) {
      const headers = (await request.get(path)).headers();
      expect(headers["x-content-type-options"], path).toBe("nosniff");
      expect(headers["x-frame-options"], path).toBe("DENY");
      expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
      expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
      expect(headers["strict-transport-security"], path).toContain("max-age=");
      expect(headers["x-powered-by"], path).toBeUndefined();
    }
  });
});
