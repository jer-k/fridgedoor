import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { test } from "../support/isolated-household.ts";

async function seed(request: APIRequestContext, origin: string) {
  for (const [id, name] of [
    ["errands", "Errands"],
    ["groceries", "Groceries"],
  ]) {
    await expect(await request.post(`${origin}/api/lists`, { data: { id, name } })).toBeOK();
  }
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

const items = (page: Page) => page.getByRole("textbox", { name: "Add items" });

test("keeps a typed draft through switches between lists @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await seed(request, emptyHousehold);
  await page.goto(`${emptyHousehold}/lists?list=groceries`);
  await items(page).fill("Oat milk");

  for (let turn = 0; turn < 3; turn += 1) {
    await tab(page, "Errands").tap();
    await expect(heading(page, "Errands")).toBeVisible();
    await expect(items(page)).toHaveValue("");
    await tab(page, "Groceries").tap();
    await expect(heading(page, "Groceries")).toBeVisible();
    await expect(items(page)).toHaveValue("Oat milk");
  }
});

test("moves between lists with Back and Forward and keeps the list on reload @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await seed(request, emptyHousehold);
  await page.goto(`${emptyHousehold}/lists?list=groceries&density=wall`);
  await items(page).fill("Oat milk");
  await tab(page, "Errands").focus();
  await page.keyboard.press("Enter");
  await expect(heading(page, "Errands")).toBeVisible();
  await expect(tab(page, "Errands")).toBeFocused();
  await expect(page).toHaveURL(/list=errands/u);
  await expect(page).toHaveURL(/density=wall/u);

  await page.goBack();
  await expect(heading(page, "Groceries")).toBeVisible();
  await expect(tab(page, "Groceries")).toHaveAttribute("aria-selected", "true");
  await expect(items(page)).toHaveValue("Oat milk");

  await page.goForward();
  await expect(heading(page, "Errands")).toBeVisible();
  await expect(tab(page, "Errands")).toHaveAttribute("aria-selected", "true");

  await page.reload();
  await expect(heading(page, "Errands")).toBeVisible();
  await expect(tab(page, "Errands")).toHaveAttribute("aria-selected", "true");
});
