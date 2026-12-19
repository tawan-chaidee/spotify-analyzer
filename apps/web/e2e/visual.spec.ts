import { expect, test } from "@playwright/test";
import { mockSpotify, seedAuth } from "./support/app-fixture";

const viewports = [
  {
    suffix: "desktop",
    viewport: { width: 1440, height: 900 },
  },
  {
    suffix: "mobile",
    viewport: { width: 390, height: 844 },
  },
] as const;

for (const { suffix, viewport } of viewports) {
  test(`matches the login-${suffix} visual baseline`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");

    await expect(page.getByText("Your listening taste, ranked.")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    await expect(page).toHaveScreenshot(`login-${suffix}.png`, {
      animations: "disabled",
      caret: "hide",
      fullPage: true,
      maxDiffPixelRatio: 0.02,
    });
  });

  test(`matches the dashboard-${suffix} visual baseline`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await seedAuth(page);
    await mockSpotify(page);
    await page.goto("/");

    await expect(
      page.getByText("Your listening, in one place."),
    ).toBeVisible();
    await expect(
      page.locator('[data-component="ranking-list"] li'),
    ).toHaveCount(50);
    await page.waitForFunction(async () => {
      await document.fonts.ready;
      return Array.from(document.images)
        .filter(
          (image) =>
            image.getBoundingClientRect().top < window.innerHeight,
        )
        .every((image) => image.complete);
    });

    await expect(page).toHaveScreenshot(`dashboard-${suffix}.png`, {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.02,
    });
  });

  test(`matches the playlists-${suffix} visual baseline`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await seedAuth(page);
    await mockSpotify(page);
    await page.goto("/");

    await expect(
      page.getByText("Your listening, in one place."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Playlists" }).click();
    await expect(
      page.getByRole("heading", { name: "Your playlist library" }),
    ).toBeVisible();
    await expect(
      page.locator('[data-component="playlist-list"] li'),
    ).toHaveCount(3);
    await page.waitForFunction(async () => {
      await document.fonts.ready;
      return Array.from(document.images)
        .filter(
          (image) =>
            image.getBoundingClientRect().top < window.innerHeight,
        )
        .every((image) => image.complete);
    });

    await expect(page).toHaveScreenshot(`playlists-${suffix}.png`, {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.02,
    });
  });
}
