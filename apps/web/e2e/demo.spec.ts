import { expect, test } from "@playwright/test";

test("opens the interactive demo from the login page and exits cleanly", async ({
  page,
}) => {
  await page.goto("/");

  await page.getByRole("button", { name: /Try interactive demo/ }).click();

  await expect(page.getByText("Demo data")).toBeVisible();
  await expect(
    page.locator('[data-component="ranking-list"] li'),
  ).toHaveCount(39);

  await expect(page.getByText("No Surprises").first()).toBeVisible();

  await page.getByText("1 year", { exact: true }).click();
  await expect(page.getByText("From The Start").first()).toBeVisible();
  await expect(
    page.locator('[data-component="ranking-list"] li'),
  ).toHaveCount(35);

  await page.getByText("4 weeks", { exact: true }).click();
  await expect(
    page.getByText("Every Day Is Exactly The Same").first(),
  ).toBeVisible();

  await page.getByRole("button", { name: "Playlists" }).click();
  await expect(
    page.getByRole("button", { name: /Grunge & Nu-Mental/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Monday Jasmine Tea/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Dreamy Poppy/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Exit demo" }).click();
  await expect(
    page.getByRole("heading", { name: "Your listening taste, ranked." }),
  ).toBeVisible();
});
