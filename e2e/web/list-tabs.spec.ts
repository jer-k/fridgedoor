import { expect } from "@playwright/test";
import { test } from "../support/isolated-household.ts";

test("keeps Add items in place while the lists arrive late @phone", async ({
  page,
  request,
  emptyHousehold,
}) => {
  for (const [id, name] of [
    ["errands", "Errands"],
    ["groceries", "Groceries"],
  ]) {
    await expect(
      await request.post(`${emptyHousehold}/api/lists`, { data: { id, name } }),
    ).toBeOK();
  }

  const held = Promise.withResolvers<void>();

  await page.route(
    (url) => url.pathname === "/api/lists",
    async (route) => {
      await held.promise;
      await route.continue();
    },
  );

  await page.goto(`${emptyHousehold}/lists?list=groceries`);

  const items = page.getByRole("textbox", { name: "Add items" });
  const tabs = page.getByRole("tablist", { name: "Household lists" }).getByRole("tab");

  await items.pressSequentially("Oat ");

  /** A phone closes its keyboard, or garbles the word being typed, if the field leaves the page. */
  const moves = await items.evaluateHandle((field) => {
    const seen = { count: 0 };

    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.removedNodes) if (node.contains(field)) seen.count += 1;
      }
    }).observe(document.body, { childList: true, subtree: true });

    return seen;
  });

  held.resolve();

  await expect(tabs).toHaveText(["Errands", "Groceries"]);
  await expect(items).toBeFocused();
  await page.keyboard.type("milk");
  await expect(items).toHaveValue("Oat milk");
  expect(await moves.evaluate((seen) => seen.count)).toBe(0);
});
