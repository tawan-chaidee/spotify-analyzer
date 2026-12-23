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
  await mockSpotify(sharedPage);
  await sharedPage.goto(shareUrl);
  await expect(sharedPage.getByText("Your friend’s taste.")).toBeVisible();
  await expect(sharedPage.getByText("See your own taste")).toBeVisible();
  await expect(
    sharedPage.getByRole("button", { name: "Playlists" }),
  ).toHaveCount(0);

  const ownTasteLink = sharedPage.getByRole("link", {
    name: "See your own taste",
  });
  await expect(ownTasteLink).toHaveAttribute("href", "/");
  await ownTasteLink.click();
  await expect(sharedPage).toHaveURL("http://127.0.0.1:5174/");
  await expect(sharedPage.getByText("Your friend’s taste.")).toHaveCount(0);
  await expect(
    sharedPage.getByRole("button", { name: "Playlists" }),
  ).toBeVisible();
});

test("creates and opens a short /s/:id share link when /api/share is available", async ({
  browser,
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: "http://127.0.0.1:5174",
  });
  let savedPayload = "";
  let postCount = 0;
  const shortId = "AbCdEf123456";

  await seedAuth(page);
  await mockSpotify(page);
  await page.route("**/api/share", async (route) => {
    postCount += 1;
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
  expect(postCount).toBe(1);

  // Clicking Copy again and even after a page reload reuses the 24h client cache (0 extra POSTs).
  await page.getByText("Copy share link", { exact: true }).click();
  await page.reload();
  await expect(
    page.getByText("Copy share link", { exact: true }),
  ).toBeVisible();
  await page.getByText("Copy share link", { exact: true }).click();
  await expect(page.getByText("Link copied", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    shareUrl,
  );
  expect(postCount).toBe(1);

  // Signed-in user opening a short share link can return to their own dashboard.
  const sharedPage = await context.newPage();
  await mockSpotify(sharedPage);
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

  const ownTasteLink = sharedPage.getByRole("link", {
    name: "See your own taste",
  });
  await expect(ownTasteLink).toHaveAttribute("href", "/");
  await ownTasteLink.click();
  await expect(sharedPage).toHaveURL("http://127.0.0.1:5174/");
  await expect(sharedPage.getByText("Your friend’s taste.")).toHaveCount(0);
  await expect(
    sharedPage.getByRole("button", { name: "Playlists" }),
  ).toBeVisible();

  // Signed-out visitor opening a short share link returns to the login page at "/".
  const visitorContext = await browser.newContext();
  try {
    const visitorPage = await visitorContext.newPage();
    await visitorPage.route(`**/api/share/${shortId}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: savedPayload,
      });
    });
    await visitorPage.goto(shareUrl);
    await expect(visitorPage.getByText("Your friend’s taste.")).toBeVisible();

    const visitorOwnTasteLink = visitorPage.getByRole("link", {
      name: "See your own taste",
    });
    await expect(visitorOwnTasteLink).toHaveAttribute("href", "/");
    await visitorOwnTasteLink.click();
    await expect(visitorPage).toHaveURL("http://127.0.0.1:5174/");
    await expect(
      visitorPage.getByRole("button", { name: /Try interactive demo/ }),
    ).toBeVisible();
  } finally {
    await visitorContext.close();
  }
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
  await expect(page).toHaveURL("http://127.0.0.1:5174/");
});

test("rejects malformed share links", async ({ page }) => {
  await page.goto("/#share=gz.invalid");
  await expect(
    page.getByText(/Unable to open shared view/),
  ).toBeVisible();
  await expect(page).toHaveURL("http://127.0.0.1:5174/");
});
