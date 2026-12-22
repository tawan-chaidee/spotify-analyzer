import { expect, test } from "@playwright/test";

test("filters demo rankings and playlist tracks by text, year, decade, and typo", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Try interactive demo/ }).click();
  await expect(page.getByText("Demo data")).toBeVisible();

  const searchBox = page.getByRole("searchbox", { name: "Search Top tracks" });
  await searchBox.fill("90s");
  await expect(page.getByText("No Surprises").first()).toBeVisible();
  await expect(page.getByText("From The Start")).toHaveCount(0);

  await searchBox.fill("radiohaed");
  await expect(page.getByText("No Surprises").first()).toBeVisible();

  await searchBox.fill("nonexistent-query-xyz");
  await expect(page.getByText(/No matches for/)).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).first().click();
  await expect(
    page.locator('[data-component="ranking-list"] li'),
  ).toHaveCount(39);

  await page.getByRole("button", { name: "Playlists" }).click();
  const trackSearch = page.getByRole("searchbox", {
    name: "Search playlist tracks",
  });
  await trackSearch.fill("deftones");
  await expect(
    page.getByText("Be Quiet and Drive (Far Away)").first(),
  ).toBeVisible();
});
