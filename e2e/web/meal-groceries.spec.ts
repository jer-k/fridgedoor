import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { Schema } from "effect";
import { DinnerDay, Meal } from "../../packages/domain/src/dinners.ts";
import { AddListItems, ListItem, SharedListDetail } from "../../packages/domain/src/lists.ts";
import { test } from "../support/isolated-household.ts";

const date = "2026-11-01";

const label = "Sunday, November 1, 2026";

const ingredients = [
  "1 can beans",
  "3 limes",
  "4 limes",
  "4 limes",
  "6 tortillas",
  "3 Limes",
  " 3 limes",
];

const groceries = { id: "groceries", name: "Groceries" };

const market = { id: "market", name: "Market" };

const readItem = Schema.decodeUnknownSync(ListItem);

const readList = Schema.decodeUnknownSync(SharedListDetail);

const readMeal = Schema.decodeUnknownSync(Meal);

const readDinner = Schema.decodeUnknownSync(DinnerDay);

const readBatch = Schema.decodeUnknownSync(Schema.fromJsonString(AddListItems));

test.use({ locale: "en-US", timezoneId: "America/Los_Angeles" });

function slot(page: Page) {
  return page
    .getByRole("region", { name: "Dinner plan" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: label, exact: true }) });
}

function launcher(page: Page) {
  return slot(page).getByRole("button", { name: `Dinner actions for ${label}`, exact: true });
}

function reviewDialog(page: Page) {
  return page.getByRole("dialog", { name: "Add to list", exact: true });
}

function ingredient(dialog: Locator, name: string, nth = 0) {
  return dialog.getByRole("checkbox", { name, exact: true }).nth(nth);
}

async function chooseList(dialog: Locator, name: string) {
  await dialog.getByRole("combobox", { name: "Destination list" }).click();
  await dialog.page().getByRole("option", { name, exact: true }).click();
}

async function seed(request: APIRequestContext, origin: string) {
  const mealsUrl = `${origin}/api/meals`;
  const dinnerUrl = `${origin}/api/dinners/${date}`;
  const groceriesUrl = `${origin}/api/lists/${groceries.id}`;
  const marketUrl = `${origin}/api/lists/${market.id}`;

  const createdMeal = await request.post(mealsUrl, {
    data: { id: "tacos", name: "Bean tacos", ingredients },
  });

  await expect(createdMeal).toBeOK();
  const meal = readMeal(await createdMeal.json());

  const planned = await request.put(dinnerUrl, {
    data: { version: null, dinner: { kind: "meal", mealId: meal.id } },
  });

  await expect(planned).toBeOK();
  const day = readDinner(await planned.json());

  for (const list of [groceries, market]) {
    await expect(await request.post(`${origin}/api/lists`, { data: list })).toBeOK();
  }

  await expect(
    await request.post(`${groceriesUrl}/items`, { data: { id: "active", text: "3 limes" } }),
  ).toBeOK();

  const bought = await request.post(`${groceriesUrl}/items`, {
    data: { id: "bought", text: "6 tortillas" },
  });

  await expect(bought).toBeOK();
  const { id, text, version } = readItem(await bought.json());

  await expect(
    await request.put(`${groceriesUrl}/items/${id}`, { data: { text, version, checked: true } }),
  ).toBeOK();

  return { meal, day, dinnerUrl, groceriesUrl, marketUrl };
}

test("lines up the week, keeps the menu beside the recipe and retires stale actions", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const { day, dinnerUrl } = await seed(request, emptyHousehold);
  const name = "Roasted peppers with garlic, capers, toasted almonds and a lemon dressing";

  await expect(
    await request.post(`${emptyHousehold}/api/meals`, {
      data: { id: "peppers", name, ingredients: [] },
    }),
  ).toBeOK();
  await page.goto(`${emptyHousehold}/meals?date=${date}&density=wall`);

  const open = launcher(page);
  const plan = page.getByRole("region", { name: "Dinner plan" });

  await expect(open).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  for (const width of [1280, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });

    const rows = await plan.getByRole("listitem").evaluateAll((items) =>
      items.map((item) => {
        const title = item.querySelector("p")!;
        const rect = title.getBoundingClientRect();
        const heading = item.querySelector("h3")!.getBoundingClientRect();

        return {
          x: rect.x,
          horizontalGap: rect.left - heading.right,
          verticalGap: rect.top - heading.bottom,
          indent: rect.left - heading.left,
          overflow: item.scrollWidth - item.clientWidth,
        };
      }),
    );

    expect(rows).toHaveLength(7);

    for (const row of rows) {
      expect(row.x).toBeCloseTo(rows[0]!.x);

      if (width >= 820) {
        expect(row.horizontalGap).toBeGreaterThanOrEqual(8);
      } else {
        expect(row.indent).toBeCloseTo(0);
        expect(row.verticalGap).toBeGreaterThanOrEqual(8);
      }

      expect(row.overflow).toBe(0);
    }

    const wednesday = plan
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: /^Wednesday/u }) });

    const planned = wednesday.getByText("No dinner planned");
    await expect(planned).toBeVisible();
    expect(
      await planned.evaluate((element) => {
        const text = element.firstChild!;
        const range = document.createRange();
        range.setStart(text, "No dinner ".length);
        range.setEnd(text, text.textContent!.length);

        return range.getClientRects().length;
      }),
    ).toBe(1);

    const more = await open.boundingBox();

    const view = await slot(page)
      .getByRole("link", { name: /^View recipe/u })
      .boundingBox();

    expect(more!.y).toBeCloseTo(view!.y);
    expect(more!.x - view!.x - view!.width).toBeGreaterThanOrEqual(8);
    expect(more!.width).toBeGreaterThanOrEqual(56);
  }

  await page.evaluate(() => {
    document.documentElement.style.fontSize = "24px";
  });

  const targets = await slot(page)
    .getByRole("link", { name: /^View recipe/u })
    .or(open)
    .evaluateAll((actions) =>
      actions.map((action) => {
        const rect = action.getBoundingClientRect();

        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
      }),
    );

  expect(targets[0]!.bottom + 8).toBeLessThanOrEqual(targets[1]!.top);
  expect(targets[0]!.right).toBeCloseTo(targets[1]!.right);
  expect(targets[0]!.left).toBeGreaterThanOrEqual(0);
  expect(targets[1]!.right).toBeLessThanOrEqual(320);
  await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
  await open.tap();
  await expect(page.getByRole("menuitem", { name: "Add ingredients" })).toBeVisible();
  await expect(
    await request.put(dinnerUrl, {
      data: { version: day.version, dinner: { kind: "meal", mealId: "peppers" } },
    }),
  ).toBeOK();
  await expect(slot(page).getByText(name)).toBeVisible();
  await expect(page.getByRole("menu")).toBeHidden();
  await open.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Edit dinner" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Add ingredients" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
});

test("reviews pantry exclusions and exact matches by keyboard at 320px", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const { groceriesUrl, marketUrl } = await seed(request, emptyHousehold);
  await expect(
    await request.post(`${emptyHousehold}/api/meals`, {
      data: {
        id: "wholemeal-pancakes",
        name: "Wholemeal pancakes with roasted pears, blueberries, toasted hazelnuts, cinnamon mascarpone and maple syrup",
        ingredients: [],
      },
    }),
  ).toBeOK();

  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`${emptyHousehold}/meals?date=${date}`);

  const editMeals = page
    .getByRole("region", { name: "Saved meals" })
    .getByRole("button", { name: /^Edit meal /u });

  await expect(editMeals).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);

  for (const width of [480, 320]) {
    await page.setViewportSize({ width, height: 740 });

    const targets = await editMeals.evaluateAll((buttons) =>
      buttons.map((button) => {
        const box = button.getBoundingClientRect();
        const label = document.createRange();
        label.selectNodeContents(
          document.createTreeWalker(button, NodeFilter.SHOW_TEXT).nextNode()!,
        );
        const card = button.closest("li")!;
        const title = card.querySelector("h3")!.getBoundingClientRect();
        const view = card.querySelector("a")!.getBoundingClientRect();

        return {
          x: box.x,
          width: box.width,
          height: box.height,
          lines: label.getClientRects().length,
          gap: Math.min(box.top, view.top) - title.bottom,
          separation: Math.max(box.left - view.right, box.top - view.bottom),
        };
      }),
    );

    for (const target of targets) {
      expect(target.x).toBeCloseTo(targets[0]!.x);
      expect(target.width).toBeCloseTo(targets[0]!.width);
      expect(target.width).toBeGreaterThanOrEqual(44);
      expect(target.height).toBeGreaterThanOrEqual(44);
      expect(target.lines).toBe(1);
      expect(target.gap).toBeGreaterThanOrEqual(8);
      expect(target.separation).toBeGreaterThanOrEqual(8);
    }
  }

  const open = launcher(page);
  const dialog = reviewDialog(page);

  await expect(open).toHaveAttribute("aria-haspopup", "menu");
  await open.press("Enter");
  await page.getByRole("menuitem", { name: "Edit dinner" }).press("Enter");
  await expect(page.getByRole("combobox", { name: "Dinner type" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await open.press("Enter");
  await page.getByRole("menuitem", { name: "Add ingredients" }).press("Enter");
  await expect(dialog).toBeVisible();
  await expect
    .poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
    .toBe(true);

  const destination = dialog.getByRole("combobox", { name: "Destination list" });

  await destination.press("Enter");
  await page.getByRole("option", { name: groceries.name, exact: true }).press("Enter");
  await expect(destination).toBeFocused();
  const choices = dialog.getByRole("group", { name: "Ingredients to add" });
  await expect(choices.getByRole("checkbox")).toHaveCount(ingredients.length);
  await expect(ingredient(dialog, "3 limes")).toBeDisabled();
  await expect(ingredient(dialog, "3 limes")).toHaveAccessibleDescription("Already on the list");
  await expect(ingredient(dialog, "4 limes", 1)).toBeDisabled();
  await expect(ingredient(dialog, "4 limes", 1)).toHaveAccessibleDescription("Repeated ingredient");
  await expect(ingredient(dialog, "6 tortillas")).toBeChecked();
  const beans = ingredient(dialog, "1 can beans");
  await beans.press("Space");
  await expect(beans).not.toBeChecked();
  await page.keyboard.press("Escape");
  const question = page.getByRole("alertdialog", { name: "Discard your changes?" });
  await question.getByRole("button", { name: "Keep editing" }).press("Enter");
  await expect(beans).toBeFocused();
  await expect(beans).not.toBeChecked();
  await dialog
    .getByRole("button", { name: "Review selected ingredients", exact: true })
    .press("Enter");
  await expect(dialog.getByText("Add to Groceries", { exact: true })).toBeVisible();
  await expect(dialog.getByText("1 can beans", { exact: true })).toBeHidden();
  await expect(
    dialog.getByRole("button", { name: "Back to ingredients", exact: true }),
  ).toBeFocused();

  const before = readList(await (await request.get(groceriesUrl)).json());

  expect(before.items.map(({ id }) => id)).toEqual(["active", "bought"]);
  expect(
    await dialog.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);

  await dialog.getByRole("button", { name: "Add 4 to list", exact: true }).press("Enter");
  await expect(dialog.getByRole("status")).toHaveText("4 added to Groceries.");
  await dialog.getByRole("button", { name: "Done", exact: true }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();

  const after = readList(await (await request.get(groceriesUrl)).json());

  expect(after.items.map(({ text, checked }) => ({ text, checked }))).toEqual([
    { text: "3 limes", checked: false },
    { text: "4 limes", checked: false },
    { text: "6 tortillas", checked: false },
    { text: "3 Limes", checked: false },
    { text: " 3 limes", checked: false },
    { text: "6 tortillas", checked: true },
  ]);
  expect(readList(await (await request.get(marketUrl)).json()).items).toEqual([]);
});

test("replays a committed wall-display send while another device changes the list and plan", async ({
  page,
  browser,
  request,
  emptyHousehold,
}) => {
  const { day, dinnerUrl, groceriesUrl } = await seed(request, emptyHousehold);

  await page.setViewportSize({ width: 1440, height: 900 });
  const url = `${emptyHousehold}/meals?date=${date}&density=wall`;

  const secondDevice = await browser.newContext({
    locale: "en-US",
    timezoneId: "America/Los_Angeles",
  });

  const other = await secondDevice.newPage();

  try {
    await page.goto(url);
    await other.goto(url);

    const open = launcher(page);
    const dialog = reviewDialog(page);
    const otherDialog = reviewDialog(other);

    await expect(open).toHaveCSS("height", "56px");
    await open.tap();
    await page.getByRole("menuitem", { name: "Add ingredients" }).tap();
    await launcher(other).click();
    await other.getByRole("menuitem", { name: "Add ingredients" }).click();
    await chooseList(dialog, groceries.name);
    await chooseList(otherDialog, groceries.name);
    await dialog.getByRole("checkbox", { name: "1 can beans", exact: true }).tap();
    const review = dialog.getByRole("button", { name: "Review selected ingredients", exact: true });

    await expect(review).toHaveCSS("min-height", "56px");
    await review.tap();
    const firstAdd = dialog.getByRole("button", { name: "Add 4 to list", exact: true });

    await expect(firstAdd).toBeEnabled();
    await expect(
      await secondDevice.request.post(`${groceriesUrl}/items`, {
        data: { id: "other-quantity", text: "4 limes" },
      }),
    ).toBeOK();
    await expect(firstAdd).toHaveJSProperty("disabled", true);
    await expect(dialog.getByRole("alert")).toHaveText(/The meal or list changed/);
    await dialog.getByRole("button", { name: "Back to ingredients", exact: true }).tap();
    await expect(ingredient(dialog, "4 limes")).toBeDisabled();
    await expect(ingredient(dialog, "4 limes")).toHaveAccessibleDescription("Already on the list");
    await review.tap();

    const batches: Array<string | null> = [];

    await page.route(`${groceriesUrl}/items/batch`, async (route) => {
      batches.push(route.request().postData());

      if (batches.length > 1) {
        await route.continue();

        return;
      }

      await expect(
        await secondDevice.request.post(`${groceriesUrl}/items`, {
          data: { id: "other-wording", text: "3 Limes" },
        }),
      ).toBeOK();
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    });

    await dialog.getByRole("button", { name: "Add 3 to list", exact: true }).dblclick();
    await expect(dialog.getByRole("alert")).toHaveText(/Couldn’t confirm the add to Groceries/);
    await expect(dialog).toHaveAttribute("data-open", "");
    await page.keyboard.press("Escape");
    const question = page.getByRole("alertdialog", { name: "Close without retrying?" });
    await expect(question).toContainText("Your changes may already be saved.");
    await question.getByRole("button", { name: "Keep editing" }).tap();
    await expect(dialog).toBeVisible();
    expect(batches).toHaveLength(1);
    await expect(ingredient(otherDialog, "6 tortillas")).toBeDisabled();
    await expect(ingredient(otherDialog, "6 tortillas")).toHaveAccessibleDescription(
      "Already on the list",
    );

    const committed = readList(await (await secondDevice.request.get(groceriesUrl)).json());

    await expect(
      await secondDevice.request.put(dinnerUrl, {
        data: { version: day.version, dinner: { kind: "text", text: "Leftovers tonight" } },
      }),
    ).toBeOK();

    const edit = page.getByRole("button", {
      name: `Edit dinner for ${label}`,
      exact: true,
      includeHidden: true,
    });

    await expect(page.getByText("Leftovers tonight", { exact: true })).toBeAttached();
    await expect(
      page.getByRole("button", {
        name: `Dinner actions for ${label}`,
        exact: true,
        includeHidden: true,
      }),
    ).toHaveCount(0);
    await dialog.getByRole("button", { name: "Retry add", exact: true }).tap();
    await expect(dialog.getByRole("status")).toHaveText(
      "2 added to Groceries. 1 already on the list or repeated.",
    );
    expect(batches).toHaveLength(2);
    expect(batches[1]).toBe(batches[0]);
    const payload = readBatch(batches[0]);

    expect(payload.skipActiveDuplicates).toBe(true);
    expect(payload.items.map(({ text }) => text)).toEqual(["6 tortillas", "3 Limes", " 3 limes"]);
    expect(readList(await (await request.get(groceriesUrl)).json())).toEqual(committed);
    await dialog.getByRole("button", { name: "Done", exact: true }).tap();
    await expect(dialog).toBeHidden();
    await expect(edit).toBeFocused();
  } finally {
    await secondDevice.close();
  }
});
