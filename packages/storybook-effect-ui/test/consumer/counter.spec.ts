import { expect, test } from "@playwright/test";

test("URL args render in the preview and presses reach the Actions panel", async ({ page }) => {
  const errors: Array<Error> = [];
  page.on("pageerror", (error) => errors.push(error));

  await page.goto("/?path=/story/counter--default&args=label:Clicks;count:5");

  const counter = page.frameLocator("#storybook-preview-iframe").getByRole("button", {
    name: "Clicks 5",
    exact: true,
  });

  await expect(counter).toBeVisible();
  await page.getByRole("tab", { name: "Actions", exact: true }).click();
  await counter.click();
  await expect(page.getByText("Pressed", { exact: true })).toBeVisible();

  expect(errors).toEqual([]);
});
