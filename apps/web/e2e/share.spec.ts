import { expect, test } from "@playwright/test";
import { mockSpotify, seedAuth } from "./support/app-fixture";

test("creates and opens a no-login share link", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: "http://127.0.0.1:5174",
  });
  await seedAuth(page);
  await mockSpotify(page);
  await page.goto("/");

  await page.getByText("Copy share link", { exact: true }).click();
  await expect(page.getByText("Link copied", { exact: true })).toBeVisible();
  const shareUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(shareUrl).toContain("#share=gz.");

  const sharedPage = await context.newPage();
  await sharedPage.goto(shareUrl);
  await expect(sharedPage.getByText("Your friend’s taste.")).toBeVisible();
  await expect(sharedPage.getByText("See your own taste")).toBeVisible();
  await expect(
    sharedPage.getByRole("button", { name: "Playlists" }),
  ).toHaveCount(0);
});

test("creates and opens a short /s/:id share link when /api/share is available", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: "http://127.0.0.1:5174",
  });
  let savedPayload = "";
  const shortId = "AbCdEf123456";

  await seedAuth(page);
  await mockSpotify(page);
  await page.route("**/api/share", async (route) => {
    savedPayload = route.request().postData() || "";
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        id: shortId,
        url: `/s/${shortId}`,
        expiresAt: Date.now() + 86_400_000,
      }),
    });
  });

  await page.goto("/");
  await page.getByText("Copy share link", { exact: true }).click();
  await expect(page.getByText("Link copied", { exact: true })).toBeVisible();
  const shareUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(shareUrl).toBe(`http://127.0.0.1:5174/s/${shortId}`);

  const sharedPage = await context.newPage();
  await sharedPage.route(`**/api/share/${shortId}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: savedPayload,
    });
  });
  await sharedPage.goto(shareUrl);
  await expect(sharedPage.getByText("Your friend’s taste.")).toBeVisible();
  await expect(sharedPage.getByText("See your own taste")).toBeVisible();
});

test("shows a clear message for expired short share links", async ({ page }) => {
  await page.route("**/api/share/Expired12345", async (route) => {
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: "Not found" }),
    });
  });
  await page.goto("/s/Expired12345");
  await expect(
    page.getByText(/This share link has expired or does not exist/),
  ).toBeVisible();
});

test("rejects malformed share links", async ({ page }) => {
  await page.goto("/#share=gz.invalid");
  await expect(
    page.getByText(/Unable to open shared view/),
  ).toBeVisible();
});
