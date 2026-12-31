import { Predicate, Schema } from "effect";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { ics, vevent } from "../../apps/server/test/fake-ics-feed.ts";
import {
  DateValue,
  Occurrence,
  UtcValue,
  ZonedValue,
} from "../../packages/calendar/src/model-entry.ts";
import { Series, StoredCalendar, StoredEvent } from "../../packages/domain/src/calendar.ts";
import { DinnerDay, Meal } from "../../packages/domain/src/dinners.ts";
import { SharedList } from "../../packages/domain/src/lists.ts";
import { AfterCompletionSchedule, OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { drag } from "../support/browser-interactions.ts";
import { failReadsUntilNextClick } from "../support/failed-reads.ts";
import { test } from "../support/isolated-household.ts";
import { settledBoard } from "../support/settled-board.ts";
import { keepHouseholdChangesAlive } from "../support/household-change-clock.ts";
import { settledClock } from "../support/settled-clock.ts";
import { pickTime } from "../support/pick-controls.ts";
import { settledSheet } from "../support/settled-sheet.ts";

async function addMember(page: Page, name: string, colour: string) {
  await page.getByRole("button", { name: "Add member" }).tap();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByRole("radio", { name: colour, exact: true }).tap();
  await page.getByRole("button", { name: "Save member" }).tap();
  await expect(page.getByRole("button", { name: `Edit ${name}` })).toBeEnabled();
}

async function expectNoPageOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

async function expectCompactNavigation(navigation: Locator) {
  const links = navigation.getByRole("link");
  await expect(links).toHaveText(["Today", "Calendar", "Tasks", "Lists", "Meals", "Settings"]);
  await expect(navigation).toHaveCSS("position", "fixed");
  await expect(navigation).toHaveCSS("bottom", "0px");
  await navigation.evaluate(async () => {
    await document.fonts.ready;
  });

  const boxes = await links.evaluateAll((anchors) =>
    anchors.map((anchor) => {
      const { x, y, width, height } = anchor.getBoundingClientRect();

      return { x, y, width, height, tabIndex: anchor.tabIndex };
    }),
  );

  for (const [index, box] of boxes.entries()) {
    const link = links.nth(index);
    await expect(link).toBeInViewport({ ratio: 1 });
    await expect(link).toHaveCSS("font-size", "16px");
    expect(box.tabIndex).toBe(0);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.y).toBe(boxes[index < 3 ? 0 : 3]!.y);

    if (index < 3) {
      const below = boxes[index + 3]!;
      expect(below.x).toBe(box.x);
      expect(below.y - box.y - box.height).toBeGreaterThanOrEqual(4);
    }

    if (index % 3 !== 0) {
      const previous = boxes[index - 1]!;
      expect(box.x - previous.x - previous.width).toBeGreaterThanOrEqual(4);
    }
  }
}

const shown = (value: string) => value.replace(/^(\d{4})-(\d{2})-(\d{2})$/u, "$2/$3/$1");

async function pick(box: Locator, name: string) {
  await box.click();
  await box.page().getByRole("option", { name, exact: true }).click();
}

test.describe("Shared lists", () => {
  test("holds the initial list and its draft when an earlier list arrives", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const listsUrl = `${emptyHousehold}/api/lists`;

    const groceries = await request.post(listsUrl, {
      data: { id: "z-groceries", name: "Groceries" },
    });

    expect(groceries.status()).toBe(201);
    await page.goto(`${emptyHousehold}/lists`);
    await expect(page.getByRole("heading", { name: "Groceries" })).toBeVisible();
    const draft = page.getByRole("textbox", { name: "Add items" });

    await draft.fill("Pears");
    const errands = await request.post(listsUrl, { data: { id: "a-errands", name: "Errands" } });

    expect(errands.status()).toBe(201);
    const switcher = page.getByRole("tablist", { name: "Household lists" });

    await expect(switcher.getByRole("tab")).toHaveText(["Errands", "Groceries"]);
    await expect(switcher.getByRole("tab", { name: "Groceries" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("heading", { name: "Groceries" })).toBeVisible();
    await expect(draft).toHaveValue("Pears");
    await expect(draft).toBeFocused();

    const { version } = await groceries.json();
    const removed = await request.delete(`${listsUrl}/z-groceries`, { params: { version } });
    expect(removed.status()).toBe(204);
    await expect(page.getByRole("heading", { name: "Errands" })).toBeVisible();
    const recovered = page.getByRole("textbox", { name: "Items from removed list" });
    await expect(recovered).toHaveValue("Pears");
    await expect(recovered).toHaveAttribute("readonly", "");
    await expect(draft).toHaveValue("");
    await page.getByRole("button", { name: "Discard removed list draft" }).click();
    await expect(recovered).toHaveCount(0);
    await expect(page.getByText("This list is empty.")).toBeVisible();
    const last = Schema.decodeUnknownSync(SharedList)(await errands.json());

    expect(
      (
        await request.delete(`${listsUrl}/a-errands`, { params: { version: last.version } })
      ).status(),
    ).toBe(204);
    await expect(page.getByRole("heading", { name: "No lists yet" })).toBeVisible();
    await expect(switcher.getByRole("tab")).toHaveCount(0);
  });

  test("adds a batch once and checks and undoes items across a phone and a wall display @fixed-app", async ({
    page,
    browser,
    emptyHousehold,
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(`${emptyHousehold}/tasks?view=by-person`);
    const navigation = page.getByRole("navigation", { name: "Main navigation" });
    await expectCompactNavigation(navigation);
    await expectNoPageOverflow(page);
    await navigation.getByRole("link", { name: "Lists" }).tap();
    await expect(page).toHaveURL(`${emptyHousehold}/lists?view=by-person`);
    await expect(page.getByRole("heading", { name: "No lists yet" })).toBeVisible();
    await page.getByRole("button", { name: "New list" }).press("Enter");
    const name = page.getByRole("textbox", { name: "List name" });

    await expect(name).toBeFocused();
    await name.fill("Groceries");
    await name.press("Enter");
    await expect(page.getByRole("heading", { name: "Groceries" })).toBeVisible();
    await expect(page).toHaveURL((url) => url.searchParams.has("list"));

    const link = new URL(page.url());

    const wall = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      hasTouch: true,
    });

    try {
      const wallPage = await wall.newPage();
      link.searchParams.set("density", "wall");
      await wallPage.goto(link.href);
      await expect(wallPage.getByRole("heading", { name: "Groceries" })).toBeVisible();
      await expect(
        wallPage
          .getByRole("navigation", { name: "Main navigation" })
          .getByRole("link", { name: "Lists" }),
      ).toHaveAttribute("aria-current", "page");

      const batchRequests: Array<string | null> = [];

      await page.route("**/api/lists/*/items/batch", async (route) => {
        batchRequests.push(route.request().postData());

        if (batchRequests.length === 1) {
          const response = await route.fetch();
          expect(response.ok()).toBe(true);
          await route.abort("connectionreset");
        } else {
          await route.continue();
        }
      });

      const items = page.getByRole("textbox", { name: "Add items" });
      const lines = "Pears\n\nOats\nPears";

      await items.fill(lines);
      await page.getByRole("button", { name: "Add items" }).tap();
      const retry = page.getByRole("button", { name: "Retry add" });
      await expect(retry).toBeEnabled();
      await expect(items).toHaveValue(lines);
      await expect(items).toBeFocused();
      await expect(wallPage.getByRole("checkbox", { name: "Pears" })).toHaveCount(2);
      await retry.press("Enter");
      await expect(items).toHaveValue("");
      expect(batchRequests).toEqual([batchRequests[0], batchRequests[0]]);

      const rows = page.getByRole("list", { name: "Items", exact: true }).getByRole("checkbox");
      const firstPear = page.getByRole("checkbox", { name: "Pears" }).first();

      await expect(rows).toHaveText(["Pears", "Oats", "Pears"]);
      await firstPear.press("Space");
      await expect(rows).toHaveText(["Oats", "Pears", "Pears"]);
      await expect(rows.last()).toBeChecked();
      await expect(rows.last()).toBeEnabled();

      const wallRows = wallPage
        .getByRole("list", { name: "Items", exact: true })
        .getByRole("checkbox");

      await expect(wallRows.last()).toBeChecked();
      await wallRows.last().tap();
      await expect(rows).toHaveText(["Pears", "Oats", "Pears"]);
      await expect(rows.first()).not.toBeChecked();
      await expectNoPageOverflow(page);
    } finally {
      await wall.close();
    }
  });

  test("refreshes a renamed list after reconnecting and keeps both drafts while switching lists", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const listsUrl = `${emptyHousehold}/api/lists`;
    const created = await request.post(listsUrl, { data: { id: "groceries", name: "Groceries" } });
    expect(created.status()).toBe(201);
    const groceries = Schema.decodeUnknownSync(SharedList)(await created.json());
    const errands = await request.post(listsUrl, { data: { id: "errands", name: "Errands" } });
    expect(errands.status()).toBe(201);

    await page.goto(`${emptyHousehold}/lists?list=groceries`);
    await page.getByRole("button", { name: "Rename list" }).press("Enter");
    const name = page.getByRole("textbox", { name: "List name" });
    const items = page.getByRole("textbox", { name: "Add items" });

    await expect(name).toBeFocused();
    await name.fill("Market shopping");
    await items.fill("Green apples");
    await page.context().setOffline(true);
    await expect(page.getByRole("status").filter({ hasText: "Offline." })).toBeVisible();

    try {
      const renamed = await request.put(`${listsUrl}/groceries`, {
        data: { name: "Weekend groceries", version: groceries.version },
      });

      expect(renamed.ok()).toBe(true);
    } finally {
      await page.context().setOffline(false);
    }

    await expect(page.getByRole("heading", { name: "Weekend groceries" })).toBeVisible();
    await expect(name).toHaveValue("Market shopping");
    await expect(items).toHaveValue("Green apples");
    await page.getByRole("button", { name: "Save name" }).tap();
    await expect(page.getByRole("alert")).toHaveText(/renamed on another device/);

    const switcher = page.getByRole("tablist", { name: "Household lists" });

    await switcher.getByRole("tab", { name: "Errands" }).tap();
    await expect(page.getByRole("heading", { name: "Errands" })).toBeVisible();
    await expect(items).toHaveValue("");
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Weekend groceries" })).toBeVisible();
    await expect(name).toHaveValue("Market shopping");
    await expect(items).toHaveValue("Green apples");
    await page.getByRole("button", { name: "Save name" }).tap();
    await expect(page.getByRole("heading", { name: "Market shopping" })).toBeVisible();
    await expect(switcher.getByRole("tab", { name: "Market shopping" })).toBeVisible();
  });
});

test.describe("Meals planner", () => {
  test.use({ timezoneId: "America/Los_Angeles", locale: "en-US" });

  const date = "2026-11-01";
  const label = "Sunday, November 1, 2026";
  const readDay = Schema.decodeUnknownSync(DinnerDay);
  const readMeals = Schema.decodeUnknownSync(Schema.Array(Meal));

  function dinnerSlot(page: Page, name = label) {
    return page
      .getByRole("region", { name: "Dinner plan" })
      .getByRole("listitem")
      .filter({
        has: page.getByRole("heading", { name, exact: true }),
      });
  }

  test("keeps all six destinations readable at 320px with enlarged fallback text @fixed-app", async ({
    page,
    emptyHousehold,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.route("**/*.woff2", (route) => route.abort());

    for (const density of ["", "?density=wall"]) {
      await page.goto(`${emptyHousehold}/meals${density}`);
      const links = page.getByRole("navigation", { name: "Main navigation" }).getByRole("link");
      await expect(links).toHaveCount(6);
      await page.evaluate(async () => {
        await document.fonts.ready;
      });

      for (const size of [16, 20, 24]) {
        await page.evaluate((px) => {
          document.documentElement.style.fontSize = `${px}px`;
        }, size);

        for (const link of await links.all()) {
          await expect(link).toBeInViewport({ ratio: 1 });

          const target = await link.evaluate((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            const text = range.getBoundingClientRect();
            const box = node.getBoundingClientRect();

            return {
              width: box.width,
              height: box.height,
              contained:
                text.left >= box.left &&
                text.right <= box.right &&
                text.top >= box.top &&
                text.bottom <= box.bottom,
            };
          });

          expect(target.width).toBeGreaterThanOrEqual(44);
          expect(target.height).toBeGreaterThanOrEqual(44);
          expect(target.contained).toBe(true);
        }

        await expectNoPageOverflow(page);
      }
    }
  });

  async function holdDinnerRead(page: Page, failure: "abort" | "503") {
    const weekRead = Promise.withResolvers<void>();
    const weeks = "**/api/dinners?*";

    await page.route(weeks, async (route) => {
      await weekRead.promise;

      if (failure === "abort") await route.abort();
      else await route.fulfill({ status: 503 });
    });

    return async (filter: string) => {
      const search = page.getByRole("searchbox", { name: "Search recipes" });
      await page.evaluate(() => document.fonts.ready);

      const plan = page.getByRole("region", { name: "Dinner plan" });
      const position = () => search.evaluate((input) => input.getBoundingClientRect().top);
      const onPage = () => search.evaluate((input) => input.getBoundingClientRect().top + scrollY);

      await expect(plan.getByRole("status")).toHaveText("Loading dinner plan…");
      await expect(plan.getByRole("button", { name: /Add dinner/ })).toHaveCount(0);
      await search.tap();
      await search.fill(filter);
      await search.evaluate((input) => input.scrollIntoView({ block: "center" }));
      await expect(search).toBeInViewport({ ratio: 1 });
      const top = await position();
      const pending = await onPage();

      weekRead.resolve();
      await expect(plan.getByRole("alert")).toContainText("Couldn’t load dinner plan.");
      await expect(search).toBeFocused();
      await expect(search).toBeInViewport({ ratio: 1 });
      expect(Math.abs((await position()) - top)).toBeLessThanOrEqual(1);

      if (failure === "503") {
        await page.getByRole("button", { name: "New meal" }).tap();
        const editor = page.getByRole("dialog", { name: "New meal" });
        await editor.getByRole("button", { name: "Cancel" }).tap();
        await expect(editor).toHaveCount(0);
        expect(await onPage()).toBeLessThan(top);
      }

      await failReadsUntilNextClick(page, "/api/dinners");
      await page.unroute(weeks);
      await plan.getByRole("button", { name: "Try again to load the dinner plan" }).press("Enter");
      await expect(plan.getByRole("listitem")).toHaveCount(7);
      await expect(plan).toBeFocused();
      await expect(search).toHaveValue(filter);
      expect(await onPage()).toBeCloseTo(pending, 0);
      await search.clear();
    };
  }

  test("opens a dated week at 320px and edits and clears a text dinner by keyboard @fixed-app", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const recover = await holdDinnerRead(page, "503");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(new Date("2026-11-10T07:30:00Z"));
    await page.goto(`${emptyHousehold}/meals?view=by-person&date=${date}`);
    await expect(page.getByText(/No saved meals yet/)).toBeVisible();
    await recover("a");
    await page.setViewportSize({ width: 320, height: 740 });

    const navigation = page.getByRole("navigation", { name: "Main navigation" });
    await expect(navigation.getByRole("link", { name: "Meals" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expectCompactNavigation(navigation);

    const plan = page.getByRole("region", { name: "Dinner plan" });

    await expect(plan.getByRole("listitem")).toHaveCount(7);
    await expect(plan.getByRole("heading", { name: "Monday, October 26, 2026" })).toBeVisible();
    await expectNoPageOverflow(page);

    const slot = dinnerSlot(page);
    const add = slot.getByRole("button", { name: /Add dinner/ });
    const dialog = page.getByRole("dialog", { name: `Dinner for ${label}` });
    const empty = (await slot.getByText("No dinner planned").boundingBox())!;
    const action = (await add.boundingBox())!;

    expect(empty.x + empty.width).toBeLessThan(action.x);
    expect(action.y + action.height / 2).toBeGreaterThanOrEqual(empty.y);
    expect(action.y + action.height / 2).toBeLessThanOrEqual(empty.y + empty.height);

    await add.press("Enter");
    const input = dialog.getByRole("textbox", { name: "Dinner name" });

    await input.fill("Leftovers");
    await input.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(slot.getByText("Leftovers", { exact: true })).toBeVisible();

    const edit = slot.getByRole("button", { name: /Edit dinner/ });
    const planned = (await slot.getByText("Leftovers", { exact: true }).boundingBox())!;

    expect(planned.x).toBeCloseTo(empty.x, 0);
    expect(planned.y + planned.height).toBeLessThan((await edit.boundingBox())!.y);
    await edit.press("Enter");
    await expect(input).toHaveValue("Leftovers");

    const clearDinner = dialog.getByRole("button", { name: "Clear dinner" });
    const saveDinner = dialog.getByRole("button", { name: "Save dinner" });

    await expect
      .poll(async () => {
        const [clear, cancel, save] = await Promise.all([
          clearDinner.boundingBox(),
          dialog.getByRole("button", { name: "Cancel", exact: true }).boundingBox(),
          saveDinner.boundingBox(),
        ]);

        return save?.y === cancel?.y && (clear?.y ?? 0) < (cancel?.y ?? 0);
      })
      .toBe(true);

    await input.fill("Soup and bread");
    await input.press("Escape");
    const question = page.getByRole("alertdialog", { name: "Discard your changes?" });
    await question.getByRole("button", { name: "Keep editing" }).press("Enter");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("Soup and bread");
    await saveDinner.press("Enter");
    await expect(slot.getByText("Soup and bread", { exact: true })).toBeVisible();
    await edit.press("Enter");
    await clearDinner.press("Enter");
    await expect(slot.getByText("No dinner planned")).toBeVisible();
    await expect(add).toBeFocused();

    const cleared = readDay(
      await (await request.get(`${emptyHousehold}/api/dinners/${date}`)).json(),
    );

    expect(cleared).toMatchObject({ date, dinner: null });
    expect(cleared.version).toBeTruthy();

    await plan.getByRole("button", { name: "Next week" }).tap();
    await expect(plan.getByRole("heading", { name: "Monday, November 2, 2026" })).toBeVisible();
    await plan.getByRole("button", { name: "Previous week" }).tap();
    await expect(slot).toBeVisible();
    await plan.getByRole("button", { name: "Today", exact: true }).tap();
    await expect(dinnerSlot(page, "Monday, November 9, 2026")).toBeVisible();
    const search = new URL(page.url()).searchParams;

    expect(search.get("date")).toBeNull();
    expect(search.get("view")).toBe("by-person");
  });

  test("retries a committed recipe, reads it after reload, and clears recipe fields", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const url = `${emptyHousehold}/api/meals`;
    const payloads: Array<string | null> = [];

    await page.route(url, async (route) => {
      if (route.request().method() !== "POST" || payloads.length > 0) {
        if (route.request().method() === "POST") payloads.push(route.request().postData());
        await route.continue();

        return;
      }

      payloads.push(route.request().postData());
      const response = await route.fetch();

      expect(response.status()).toBe(201);
      await route.abort();
    });

    await page.goto(`${emptyHousehold}/meals?view=by-person&density=wall&date=${date}`);
    const navigation = page.getByRole("navigation", { name: "Main navigation" });
    const library = page.getByRole("region", { name: "Saved meals" });

    const ingredients = [
      "1 can black beans",
      "  6 tortillas",
      "2 limes",
      "2 limes",
      "1 onion",
      "2 tomatoes",
      "Cilantro",
      "Cumin",
      "Chilli",
      "Salt",
      "Pepper",
      "Cheese",
    ];

    const newMeal = library.getByRole("button", { name: "New meal" });

    await expect(navigation.getByRole("link", { name: "Tasks" })).toHaveAttribute(
      "href",
      "/tasks?view=by-person&density=wall",
    );
    await expect(newMeal).toHaveCSS("min-height", "56px");
    await expect(newMeal).toHaveAttribute("aria-haspopup", "dialog");
    const dinnerPlan = page.getByRole("region", { name: "Dinner plan" });

    await expect(dinnerPlan.getByRole("listitem")).toHaveCount(7);
    await newMeal.tap();
    const create = page.getByRole("dialog", { name: "New meal" });

    await create.getByRole("textbox", { name: "Meal name" }).fill("Bean tacos");
    await create.getByRole("textbox", { name: "Prep time (minutes)" }).fill("20");
    await create.getByRole("textbox", { name: "Portions" }).fill("4");
    await create
      .getByRole("textbox", { name: "Ingredients (optional)" })
      .fill(ingredients.join("\n"));
    await create.getByRole("button", { name: "Add step" }).tap();
    const step = create.getByRole("textbox", { name: "Step 1" });

    const stepExposed = () =>
      step.evaluate((field) => {
        const { left, width, top, bottom } = field.getBoundingClientRect();

        return [top + 3, bottom - 3].every(
          (y) => document.elementFromPoint(left + width / 2, y) === field,
        );
      });

    await step.fill("Toast the tortillas.");
    await expect.poll(stepExposed).toBe(true);
    const question = page.getByRole("alertdialog", { name: "Discard your changes?" });
    const keep = question.getByRole("button", { name: "Keep editing" });
    await step.press("Escape");
    await expect(keep).toBeFocused();
    await keep.press("Enter");
    await expect(step).toBeFocused();
    await expect(step).toHaveValue("Toast the tortillas.");
    await expect.poll(stepExposed).toBe(true);
    await create.getByRole("button", { name: "Save meal" }).tap();
    await expect(create.getByRole("alert")).toContainText("didn’t confirm the save");
    await create.getByRole("button", { name: "Close", exact: true }).tap();
    const closeQuestion = page.getByRole("alertdialog", { name: "Close without retrying?" });
    await expect(closeQuestion).toContainText("Your changes may already be saved.");
    await closeQuestion.getByRole("button", { name: "Keep editing" }).tap();
    await expect(create.getByRole("textbox", { name: "Meal name" })).toHaveValue("Bean tacos");
    expect(payloads).toHaveLength(1);
    await create.getByRole("button", { name: "Retry save" }).tap();
    await expect(create).toBeHidden();
    await expect(library.getByRole("heading", { name: "Bean tacos" })).toBeVisible();
    expect(payloads).toHaveLength(2);
    expect(payloads[1]).toEqual(payloads[0]);

    const meals = readMeals(await (await request.get(url)).json());

    expect(meals).toHaveLength(1);
    const meal = meals[0]!;

    expect(meal).toMatchObject({
      ingredients,
      prepMinutes: 20,
      portions: 4,
      instructions: ["Toast the tortillas."],
    });

    await page.reload();
    const search = library.getByRole("searchbox", { name: "Search recipes" });
    await expect(library.getByRole("heading", { name: "Bean tacos" })).toBeVisible();
    await search.fill("tortillas");
    await library.getByRole("link", { name: "View recipe for Bean tacos" }).tap();
    const reader = page.getByRole("region", { name: "Recipe" });
    await expect(reader.getByText("2 limes", { exact: true })).toHaveCount(2);
    await expect(reader.getByText("Toast the tortillas.", { exact: true })).toBeVisible();
    await expect(reader.getByText("Prep time 20 min · Portions 4")).toBeVisible();
    await page.getByRole("main").getByRole("link", { name: "Meals", exact: true }).tap();
    await expect(reader).toBeHidden();

    const slot = dinnerSlot(page);

    await slot.getByRole("button", { name: /Add dinner/ }).tap();
    const plan = page.getByRole("dialog", { name: `Dinner for ${label}` });

    const dinnerType = plan.getByRole("combobox", { name: "Dinner type" });
    await expect
      .poll(async () => (await dinnerType.boundingBox())?.height ?? 0)
      .toBeGreaterThanOrEqual(56);
    await dinnerType.tap();
    await page.getByRole("option", { name: "Bean tacos", exact: true }).tap();
    await expect(dinnerType).toHaveText("Bean tacos");
    await plan.getByRole("button", { name: "Save dinner" }).tap();
    await expect(slot.getByText("Bean tacos")).toBeVisible();
    const sundayUrl = `${emptyHousehold}/api/dinners/${date}`;
    const sunday = readDay(await (await request.get(sundayUrl)).json());

    const monday = await request.put(`${emptyHousehold}/api/dinners/2026-10-26`, {
      data: { version: null, dinner: { kind: "meal", mealId: meal.id } },
    });

    await expect(monday).toBeOK();
    const mondaySlot = dinnerSlot(page, "Monday, October 26, 2026");

    await expect(mondaySlot.getByText("Bean tacos")).toBeVisible();

    const updated = await request.put(`${url}/${meal.id}`, {
      data: { version: meal.version, name: "Crispy bean tacos", ingredients },
    });

    await expect(updated).toBeOK();
    await expect(slot.getByText("Crispy bean tacos")).toBeVisible();
    await expect(mondaySlot.getByText("Crispy bean tacos")).toBeVisible();
    const plannedRecipe = slot.getByRole("link", { name: `View recipe for dinner on ${label}` });
    await plannedRecipe.tap();
    const plannedReader = page.getByRole("region", { name: "Recipe" });
    await expect(plannedReader.getByText("Toast the tortillas.", { exact: true })).toBeVisible();
    await plannedReader.getByRole("button", { name: "Edit meal" }).tap();
    const edit = page.getByRole("dialog", { name: "Edit meal" });

    await expect(edit.getByRole("textbox", { name: "Ingredients (optional)" })).toHaveValue(
      ingredients.join("\n"),
    );
    await edit.getByRole("textbox", { name: "Meal name" }).fill("Friday tacos");
    await edit.getByRole("textbox", { name: "Prep time (minutes)" }).fill("");
    await edit.getByRole("textbox", { name: "Portions" }).fill("");
    await edit.getByRole("button", { name: "Remove step 1" }).tap();
    await edit.getByRole("button", { name: "Save meal" }).tap();
    await expect(edit).toBeHidden();
    await expect(plannedReader.getByRole("heading", { name: "Friday tacos" })).toBeVisible();
    await page.getByRole("main").getByRole("link", { name: "Meals", exact: true }).tap();
    await expect(slot.getByText("Friday tacos")).toBeVisible();

    const renamed = readDay(await (await request.get(sundayUrl)).json());

    expect(renamed.version).toBe(sunday.version);
    expect(renamed.dinner).toMatchObject({ kind: "meal", meal: { name: "Friday tacos" } });
    const cleared = readMeals(await (await request.get(url)).json())[0]!;
    expect(cleared.ingredients).toEqual(ingredients);
    expect(cleared.prepMinutes).toBeUndefined();
    expect(cleared.portions).toBeUndefined();
    expect(cleared.instructions).toBeUndefined();
    await plannedRecipe.tap();
    const clearedReader = page.getByRole("region", { name: "Recipe" });
    await expect(clearedReader.getByText("No cooking steps saved.")).toBeVisible();
  });

  test("waits for the library on a cold Back without undoing another move @fixed-app", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const url = `${emptyHousehold}/api/meals`;
    await expect(
      await request.post(url, {
        data: { id: "rice", name: "Rice", ingredients: ["Rice", "Water"] },
      }),
    ).toBeOK();
    await page.setViewportSize({ width: 390, height: 700 });
    const week = `${emptyHousehold}/meals?density=wall&date=${date}`;
    const view = page.getByRole("link", { name: "View recipe for Rice" });
    const next = page.getByRole("button", { name: "Next week" });
    const y = () => page.evaluate(() => window.scrollY);

    const settled = () =>
      page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
          ),
      );

    await page.goto(week);

    for (const action of ["back", "focus", "scroll"]) {
      await expect(view).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await view.evaluate((link) => link.scrollIntoView({ block: "center" }));
      await view.focus();
      const position = await y();
      await view.press("Enter");
      await expect(page).toHaveTitle("Rice · fridgedoor");
      const gate = Promise.withResolvers<void>();
      await page.route(url, async (route) => {
        await gate.promise;
        await route.continue();
      });

      try {
        const started = page.waitForRequest(url);
        await page.reload();
        await started;
        await expect(
          page.getByRole("main").getByRole("link", { name: "Meals", exact: true }),
        ).toBeVisible();
        await page.goBack();
        await expect(page).toHaveURL(week);
        await expect(next).toBeVisible();
        await settled();
        await expect(view).toHaveCount(0);

        if (action === "focus") await next.focus();

        if (action === "scroll") await page.evaluate(() => window.scrollTo(0, 120));
        await settled();
        gate.resolve();
        await expect(view).toBeVisible();
        await settled();

        if (action === "back") {
          await expect(view).toBeFocused();
          await expect.poll(y).toBe(position);
        } else if (action === "focus") await expect(next).toBeFocused();
        else {
          await expect(view).not.toBeFocused();
          expect(await y()).toBe(120);
        }
      } finally {
        gate.resolve();
        await page.unroute(url);
      }
    }
  });

  test("keeps each recipe's own return point across history and starts a shared visit fresh @fixed-app", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    for (const id of ["Apples", "Beans", "Cherries", "Dumplings", "Eggs", "Fish", "Grapes"]) {
      await expect(
        await request.post(`${emptyHousehold}/api/meals`, {
          data: {
            id,
            name: id,
            ingredients: [["Apples", "Cherries", "Grapes"].includes(id) ? "Fruit" : "Salt"],
          },
        }),
      ).toBeOK();
    }

    await page.clock.setFixedTime(new Date("2026-11-09T07:57:00Z"));
    const week = `${emptyHousehold}/meals?density=wall`;
    const search = page.getByRole("searchbox", { name: "Search recipes" });
    const monday = page.getByRole("heading", { name: "Monday, November 2, 2026" });
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto(week);
    const first = page.getByRole("link", { name: "View recipe for Apples" });
    const last = page.getByRole("link", { name: "View recipe for Grapes" });
    const back = page.getByRole("main").getByRole("link", { name: "Meals", exact: true });
    const y = () => page.evaluate(() => window.scrollY);
    await expect(monday).toBeVisible();
    await expect(first).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await first.evaluate((link) => link.scrollIntoView({ block: "center" }));
    const fromFirst = await y();
    await first.press("Enter");
    await expect(back).toBeVisible();
    const shared = page.url();
    await back.press("Enter");
    await expect(first).toBeFocused();
    await search.fill("fruit");
    await expect(page.getByRole("link", { name: /^View recipe/u })).toHaveCount(3);
    await last.evaluate((link) => link.scrollIntoView({ block: "center" }));
    const fromLast = await y();
    expect(fromLast).toBeGreaterThan(fromFirst);
    await last.press("Enter");
    await expect(back).toBeVisible();
    expect(page.url()).not.toContain("fruit");
    await page.clock.setFixedTime(new Date("2026-11-09T08:01:00Z"));
    await page.reload();
    await expect(page).toHaveTitle("Grapes · fridgedoor");
    await page.goBack();
    await expect(last).toBeFocused();
    await expect(monday).toBeVisible();
    await expect(search).toHaveValue("fruit");
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect.poll(y).toBe(fromLast);
    await page.goBack();
    await expect(page).toHaveTitle("Apples · fridgedoor");
    await back.press("Enter");
    await expect(first).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(monday).toBeVisible();
    await expect.poll(y).toBe(fromFirst);
    await page.goto(shared);
    await expect(page).toHaveTitle("Apples · fridgedoor");
    await back.press("Enter");
    await expect(page).toHaveURL(week);
    await expect(search).toHaveValue("");
    await expect(page.getByRole("heading", { name: "Monday, November 9, 2026" })).toBeVisible();
    await expect(first).toBeVisible();
    await expect(page.getByRole("heading", { name: "Meals", level: 1 })).toBeInViewport({
      ratio: 1,
    });
    await expect(first).not.toBeFocused();

    await page.goto(`${emptyHousehold}/meals`);
    await expect(first).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await first.evaluate((link) => link.scrollIntoView({ block: "center" }));
    await first.press("Enter");
    await expect(page).toHaveTitle("Apples · fridgedoor");
    const url = `${emptyHousehold}/api/meals`;

    const rename = async (name: string) => {
      const current = readMeals(await (await request.get(url)).json()).find(
        ({ id }) => id === "Apples",
      );

      await expect(
        await request.put(`${url}/Apples`, {
          data: { version: current!.version, name, ingredients: ["Salt"] },
        }),
      ).toBeOK();
    };

    await rename("Zucchini");
    await expect(page.getByRole("heading", { name: "Zucchini", level: 1 })).toBeVisible();
    await page.goBack();
    const moved = page.getByRole("link", { name: "View recipe for Zucchini" });
    await expect(moved).toBeFocused();
    await expect(moved).toBeInViewport({ ratio: 1 });
    const nav = await page.getByRole("navigation").boundingBox();
    const box = await moved.boundingBox();

    expect(box!.y + box!.height).toBeLessThan(nav!.y);

    await search.fill("Zucchini");
    await moved.press("Enter");
    await expect(page).toHaveTitle("Zucchini · fridgedoor");
    await rename("Courgettes");
    await expect(page).toHaveTitle("Courgettes · fridgedoor");
    await back.press("Enter");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("Zucchini");
    await expect(search).toBeInViewport({ ratio: 1 });
    const empty = page.getByText("No recipes match your search.");
    await expect(empty).toBeInViewport({ ratio: 1 });
    const message = await empty.boundingBox();
    expect(message!.y + message!.height).toBeLessThan(nav!.y);
  });

  test("returns to the scrolled week by Meals or Back, and keeps a shared recipe fresh @fixed-app", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const url = `${emptyHousehold}/api/meals`;

    const meal = {
      id: "ragout",
      name: "Winter ragout",
      ingredients: ["2 onions"],
      instructions: ["Roast slowly."],
    };

    const response = await request.post(url, { data: meal });
    await expect(response).toBeOK();
    const [saved] = readMeals(await (await request.get(url)).json());
    await page.setViewportSize({ width: 390, height: 700 });
    const week = `${emptyHousehold}/meals?density=wall&date=${date}`;
    await page.goto(week);
    const view = page.getByRole("link", { name: "View recipe for Winter ragout" });
    const main = page.getByRole("main");
    const back = main.getByRole("link", { name: "Meals", exact: true });
    const heading = main.getByRole("heading", { level: 1 });
    await expect(view).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await view.evaluate((link) => link.scrollIntoView({ block: "center" }));
    await view.focus();
    const y = await page.evaluate(() => window.scrollY);
    expect(y).toBeGreaterThan(0);

    for (const method of ["browser", "link", "reload-browser", "reload-link"]) {
      await view.press("Enter");
      await expect(heading).toHaveText(meal.name);
      await expect(
        page.getByRole("navigation").getByRole("link", { name: "Meals" }),
      ).toHaveAttribute("aria-current", "page");
      await expect(back).toBeInViewport({ ratio: 1 });

      if (method.startsWith("reload")) await page.reload();
      await expect(page).toHaveTitle("Winter ragout · fridgedoor");

      if (method.endsWith("browser")) await page.goBack();
      else await back.press("Enter");
      await expect(page).toHaveURL(week);
      await expect(view).toBeFocused();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
    }

    await view.tap();
    await expect(heading).toHaveText(meal.name);
    const shared = page.url();
    expect(new URL(shared).searchParams.get("recipe")).toBe(meal.id);
    await page.reload();
    await expect(heading).toHaveText(meal.name);
    let offline = true;
    await page.route(url, (route) => (offline ? route.abort() : route.continue()));
    const failed = page.waitForEvent("requestfailed", (sent) => sent.url() === url);
    await expect(
      await request.put(`${url}/${meal.id}`, {
        data: {
          version: saved!.version,
          name: "Spiced ragout",
          ingredients: ["1 squash"],
          instructions: ["Stir."],
        },
      }),
    ).toBeOK();
    await failed;
    await expect(main.getByText("Roast slowly.")).toBeVisible();
    await expect(main.getByText("2 onions")).toBeVisible();
    const retry = main.getByRole("button", { name: "Try again to load the recipe" });
    await expect(retry).toBeEnabled();
    offline = false;
    await retry.press("Enter");
    await expect(heading).toHaveText("Spiced ragout");
    await expect(main.getByText("Stir.")).toBeVisible();
    await expect(main.getByText(/Recipe updated/)).toBeVisible();
    await expect(main.getByText("Roast slowly.")).toHaveCount(0);
    await expect(heading).toBeFocused();
    const [updated] = readMeals(await (await request.get(url)).json());
    await expect(
      await request.put(`${url}/${meal.id}`, {
        data: { version: updated!.version, name: "Pepper ragout", ingredients: ["1 pepper"] },
      }),
    ).toBeOK();
    await expect(heading).toHaveText("Pepper ragout");
    await page.goto(`${week}&recipe=missing`);
    await expect(main.getByText(/This recipe is unavailable/)).toBeVisible();
    await expect(main.getByRole("button", { name: "Edit meal" })).toHaveCount(0);
    await back.tap();
    await expect(page).toHaveURL(week);
  });

  test("opens the editor at its top and saves nothing on a second tap on Edit meal @fixed-app", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const name = "Thirty step stew";
    const instructions = Array.from({ length: 30 }, (_, index) => `Do step ${index + 1}.`);

    await expect(
      await request.post(`${emptyHousehold}/api/meals`, {
        data: { id: "stew", name, ingredients: ["water"], instructions },
      }),
    ).toBeOK();
    let writes = 0;
    page.on("request", (sent) => {
      if (sent.method() !== "GET") writes += 1;
    });
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto(`${emptyHousehold}/meals`);
    const view = page.getByRole("link", { name: `View recipe for ${name}` });
    const reader = page.getByRole("region", { name: "Recipe" });
    const edit = reader.getByRole("button", { name: "Edit meal" });
    const editor = page.getByRole("dialog", { name: "Edit meal" });
    const nameField = editor.getByRole("textbox", { name: "Meal name" });

    await view.tap();
    await edit.tap({ trial: true });
    const box = (await edit.boundingBox())!;
    const point = [box.x + box.width / 2, box.y + box.height / 2] as const;

    await page.touchscreen.tap(...point);
    await expect(nameField).toBeVisible();
    await settledSheet(editor);
    await page.touchscreen.tap(...point);
    await editor.getByRole("button", { name: "Cancel" }).tap({ trial: true });
    await expect(editor).toBeVisible();
    expect(writes).toBe(0);

    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();
    await expect(edit).toBeFocused();
    await reader.getByText("Do step 30.").scrollIntoViewIfNeeded();
    await page.keyboard.press("Home");
    await expect(edit).toBeInViewport({ ratio: 1 });
    await edit.press("Enter");
    await expect(nameField).toBeInViewport({ ratio: 1 });
    expect(writes).toBe(0);
  });

  test("keeps focus on failed reads and reviews recipe conflicts by keyboard at 320px wall @fixed-app", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const libraryUrl = `${emptyHousehold}/api/meals`;
    const mealUrl = `${libraryUrl}/tacos`;
    const ingredients = ["1 can beans", "2 limes", "2 limes"];
    const instructions = Array.from({ length: 12 }, (_, index) => `Prepare batch ${index + 1}.`);
    const name = "Cheeseburgers with roasted chicken, peppers, tortillas and lime";

    await expect(
      await request.post(libraryUrl, { data: { id: "tacos", name, ingredients, instructions } }),
    ).toBeOK();
    let revision = readMeals(await (await request.get(libraryUrl)).json())[0]!.version;

    const peerEdit = async (name: string, portions: number) => {
      const response = await request.put(mealUrl, {
        data: { version: revision, name, ingredients, portions },
      });

      await expect(response).toBeOK();
      revision = readMeals(await (await request.get(libraryUrl)).json())[0]!.version;
    };

    let failListRead = false;
    let failDetailRead = false;
    let writes = 0;
    await page.route(libraryUrl, (route) =>
      failListRead ? route.fulfill({ status: 503 }) : route.continue(),
    );
    await page.route(mealUrl, (route) => {
      const method = route.request().method();

      if (method === "PUT") {
        writes += 1;
        failDetailRead = false;
      }

      return failDetailRead && method === "GET" ? route.fulfill({ status: 503 }) : route.continue();
    });
    const recover = await holdDinnerRead(page, "abort");
    await page.setViewportSize({ width: 320, height: 740 });
    await Promise.all([
      page.waitForResponse(
        (response) => response.url() === `${emptyHousehold}/api/changes` && response.ok(),
      ),
      page.goto(`${emptyHousehold}/meals?date=${date}&density=wall`),
    ]);

    const library = page.getByRole("region", { name: "Saved meals" });
    const search = library.getByRole("searchbox", { name: "Search recipes" });
    const title = library.getByRole("heading", { name });
    const edit = library.getByRole("button", { name: `Edit meal ${name}` });
    const view = library.getByRole("link", { name: `View recipe for ${name}` });
    await expect(title).toBeVisible();
    await expect(search).toHaveCSS("min-height", "56px");
    await expect(search).toHaveCSS("font-weight", "400");
    await expect(edit).toHaveCSS("min-height", "56px");
    await expect(view).toHaveCSS("min-height", "56px");
    await recover("limes");

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 740 });

      const brokenWords = await title.evaluate((heading) => {
        const range = document.createRange();
        const textNode = heading.firstChild!;

        return Array.from((textNode.textContent ?? "").matchAll(/\S+/gu)).flatMap((word) => {
          range.setStart(textNode, word.index);
          range.setEnd(textNode, word.index + word[0].length);

          return range.getClientRects().length > 1 ? [word[0]] : [];
        });
      });

      expect(brokenWords).toEqual([]);
    }

    const titleBox = (await title.boundingBox())!;
    const editBox = (await edit.boundingBox())!;
    const viewBox = (await view.boundingBox())!;

    expect(editBox.y - (titleBox.y + titleBox.height)).toBeGreaterThanOrEqual(8);
    expect(editBox.x).toBeCloseTo(viewBox.x);
    await view.press("Enter");
    const reader = page.getByRole("region", { name: "Recipe" });

    await expect(
      page.getByRole("main").getByRole("link", { name: "Meals", exact: true }),
    ).toBeInViewport({
      ratio: 1,
    });
    await page.getByRole("main").getByRole("link", { name: "Meals", exact: true }).press("Enter");
    await expect(reader).toBeHidden();
    await expect(view).toBeFocused();
    await search.fill("limes");
    await search.focus();
    failListRead = true;
    await peerEdit(name, 4);
    const outage = page.getByRole("status").filter({ hasText: "Last updated" });
    await expect(outage).toContainText("Couldn’t refresh.");
    await expect(title).toBeVisible();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("limes");
    await failReadsUntilNextClick(page, "/api/meals");
    failListRead = false;
    await page
      .getByRole("button", { name: "Try again to refresh this page", exact: true })
      .press("Enter");
    await expect(outage).toHaveCount(0);
    await expectNoPageOverflow(page);

    const [detail] = await Promise.all([
      page.waitForResponse((response) => response.url() === mealUrl && response.ok()),
      edit.press("Enter"),
    ]);

    expect(detail.request().method()).toBe("GET");
    const editor = page.getByRole("dialog", { name: "Edit meal" });
    const nameField = editor.getByRole("textbox", { name: "Meal name" });
    const portions = editor.getByRole("textbox", { name: "Portions" });
    const current = editor.getByRole("button", { name: "Use current recipe" });
    const keep = editor.getByRole("button", { name: "Keep my changes" });
    const review = editor.getByRole("button", { name: "Review changes" });
    const conflict = editor.getByRole("group", { name: /This meal changed on another device/ });
    const save = editor.getByRole("button", { name: "Save meal" });
    const steps = editor.getByRole("group", { name: "Cooking steps (optional)" });

    await expect(steps).toHaveCSS("row-gap", "16px");
    await nameField.fill("My draft");
    await nameField.focus();
    await peerEdit("Skillet tacos", 6);
    await expect(current).toBeVisible();
    await expect(nameField).toBeFocused();
    await expect(save).toBeHidden();
    await expect(review).toHaveAttribute("type", "submit");
    const panelId = await conflict.getAttribute("id");
    expect(panelId).toBeTruthy();
    await expect(review).toHaveAttribute("aria-controls", panelId!);
    await expect(review).toHaveCSS("min-height", "56px");
    await expect(review).toBeInViewport({ ratio: 1 });
    await editor.getByRole("button", { name: "Add step", exact: true }).press("Tab");
    await expect(editor.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(review).toBeFocused();
    await expect(review).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(conflict).toBeFocused();
    await conflict.getByText("View current recipe", { exact: true }).press("Enter");
    await expect(conflict.getByRole("heading", { level: 4, name: "Ingredients" })).toBeVisible();
    await expect(conflict.getByText("2 limes", { exact: true })).toHaveCount(2);
    await expect(conflict.getByRole("heading", { level: 4, name: "Cooking steps" })).toBeVisible();
    await expect(conflict.getByRole("listitem").last()).toHaveText("12. Prepare batch 12.");
    await expectNoPageOverflow(page);
    expect(writes).toBe(0);
    await current.press("Enter");
    await expect(save).not.toHaveAttribute("aria-controls");
    await expect(nameField).toHaveValue("Skillet tacos");
    await expect(portions).toHaveValue("6");

    await nameField.fill("Friday tacos");
    await save.focus();
    await expect(save).toBeInViewport();
    await peerEdit("Weekend tacos", 8);
    await expect(review).toBeFocused();
    await expect(review).toBeInViewport({ ratio: 1 });
    const longerName = "Weekend tacos with roasted vegetables, avocado, fresh herbs and lime";

    await editor.evaluate((panel) => panel.style.setProperty("overflow-anchor", "none"));
    await peerEdit(longerName, 8);
    await expect(conflict.getByRole("heading", { name: longerName })).toBeVisible();
    await expect(review).toBeFocused();
    await expect(review).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Enter");
    await expect(conflict).toBeFocused();
    expect(writes).toBe(0);
    await nameField.focus();
    await expect(keep).toBeVisible();
    failDetailRead = true;

    const rejected = page.waitForResponse(
      (response) => response.url() === mealUrl && response.status() === 503,
    );

    await expect(
      await request.put(`${emptyHousehold}/api/dinners/${date}`, {
        data: { version: null, dinner: { kind: "text", text: "Soup" } },
      }),
    ).toBeOK();
    await rejected;
    await expect(keep).toBeVisible();
    await expect(nameField).toBeFocused();
    failDetailRead = false;
    await keep.press("Enter");
    await expect(nameField).toHaveValue("Friday tacos");
    await expect(portions).toHaveValue("8");

    failDetailRead = true;
    await peerEdit("Sunday tacos", 10);

    const conflictWrite = page.waitForResponse(
      (response) => response.url() === mealUrl && response.request().method() === "PUT",
    );

    await save.press("Enter");
    expect((await conflictWrite).status()).toBe(409);
    await expect(conflict).toBeFocused();
    await expect(conflict.getByRole("heading", { name: "Sunday tacos" })).toBeVisible();
    await review.press("Enter");
    await expect(conflict).toBeFocused();
    expect(writes).toBe(1);
    await keep.press("Enter");
    await expect(nameField).toHaveValue("Friday tacos");
    await expect(portions).toHaveValue("10");
    await expect(save).toBeEnabled();
    await save.press("Enter");
    await expect(editor).toBeHidden();
    expect(readMeals(await (await request.get(libraryUrl)).json())).toMatchObject([
      { id: "tacos", name: "Friday tacos", portions: 10, ingredients, instructions },
    ]);
  });

  test("refreshes on reconnect and preserves a stale dinner draft during review", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const changesUrl = `${emptyHousehold}/api/changes`;
    const dinnerUrl = `${emptyHousehold}/api/dinners/${date}`;

    await page.route(changesUrl, (route) => route.abort());
    await page.goto(`${emptyHousehold}/meals?date=${date}`);
    const slot = dinnerSlot(page);

    await expect(slot.getByText("No dinner planned")).toBeVisible();

    const stew = await request.put(dinnerUrl, {
      data: { version: null, dinner: { kind: "text", text: "Stew" } },
    });

    await expect(stew).toBeOK();
    await page.unroute(changesUrl);
    await expect(slot.getByText("Stew")).toBeVisible({ timeout: 10_000 });
    await slot.getByRole("button", { name: /Edit dinner/ }).tap();
    const dialog = page.getByRole("dialog", { name: `Dinner for ${label}` });
    const text = dialog.getByRole("textbox", { name: "Dinner name" });

    await text.fill("My dinner draft");
    const current = readDay(await stew.json());

    const frittata = await request.put(dinnerUrl, {
      data: { version: current.version, dinner: { kind: "text", text: "Frittata" } },
    });

    await expect(frittata).toBeOK();
    const save = dialog.getByRole("button", { name: "Save dinner" });

    await save.tap();
    await expect(dialog.getByRole("alert")).toContainText("This changed on another device");
    await expect(dialog.getByText("Frittata")).toBeVisible();
    await expect(text).toHaveValue("My dinner draft");
    await expect(save).toBeDisabled();
    await dialog.getByRole("button", { name: "Keep editing my draft" }).tap();
    await expect(text).toHaveValue("My dinner draft");
    await expect(save).toBeEnabled();
    expect(readDay(await (await request.get(dinnerUrl)).json()).dinner).toEqual({
      kind: "text",
      text: "Frittata",
    });
    await text.fill("Reviewed dinner");
    await save.tap();
    await expect(slot.getByText("Reviewed dinner")).toBeVisible();
  });
});

test.describe("Today dashboard", () => {
  test.use({ timezoneId: "America/Los_Angeles", locale: "en-US" });

  async function expectOrchardBeside(panel: Locator, copy: Locator) {
    const illustration = panel.locator('img[alt=""][aria-hidden="true"]');
    await expect(illustration).toBeVisible();
    await expect(illustration).toHaveJSProperty("complete", true);
    await expect(illustration).toHaveJSProperty("naturalWidth", 480);
    await expect(panel.getByRole("img")).toHaveCount(0);

    const [picture, text] = await Promise.all([illustration.boundingBox(), copy.boundingBox()]);

    expect(picture!.x).toBeGreaterThanOrEqual(text!.x + text!.width - 1);
  }

  test("shows today's real calendar, inspects events and reflects a remote write", async ({
    page,
    request,
    emptyHousehold,
  }, testInfo) => {
    await page.clock.setFixedTime(new Date("2026-12-02T18:00:00Z"));

    for (const name of ["Ada", "Jules", "Robin"]) {
      const member = await request.post(`${emptyHousehold}/api/members`, {
        data: { id: name.toLowerCase(), name, colour: "#27634c" },
      });

      expect(member.status()).toBe(201);
    }

    const calendar = await request.post(`${emptyHousehold}/api/calendars`, {
      data: {
        value: { id: "family", name: "Family", colour: "#27634c", timeZone: "America/Los_Angeles" },
        source: "local",
        ownerId: "ada",
      },
    });

    expect(calendar.status()).toBe(201);

    const events = `${emptyHousehold}/api/calendars/family/events`;

    const pickup = await request.post(events, {
      data: {
        event: {
          uid: "pickup",
          calendarId: "family",
          title: "Library pickup",
          start: UtcValue.make({ value: "2026-12-02T18:15:00Z" }),
          end: UtcValue.make({ value: "2026-12-02T18:30:00Z" }),
          location: "Library entrance",
          description: "Bring the signed form.\n<em>Use the side door.</em>",
        },
        overrides: [],
      },
    });

    expect(pickup.status()).toBe(201);

    const holiday = await request.post(events, {
      data: {
        event: {
          uid: "training",
          calendarId: "family",
          title: "Teacher training day",
          start: DateValue.make({ value: "2026-12-02" }),
          end: DateValue.make({ value: "2026-12-03" }),
        },
        overrides: [],
      },
    });

    expect(holiday.status()).toBe(201);

    await page.goto(`${emptyHousehold}/?view=by-person`);
    await expect(page).toHaveURL(`${emptyHousehold}/tasks?view=by-person`);
    const navigation = page.getByRole("navigation", { name: "Main navigation" });
    await navigation.getByRole("link", { name: "Today" }).tap();
    await expect(page).toHaveURL(`${emptyHousehold}/today?view=by-person`);
    await expect(navigation.getByRole("link", { name: "Today" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const today = page.getByRole("heading", { name: "Today", level: 1 });
    await expect(today).toBeVisible();
    await expect(page.getByRole("button", { name: /Library pickup/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Teacher training day/ })).toBeVisible();

    const overview = page.locator(".today-overview");
    const calendarPanel = page.getByRole("region", { name: "On the calendar" });
    const date = "Wednesday, December 2, 2026";
    const dateButton = calendarPanel.getByRole("button", { name: date });
    const ada = overview.getByRole("radio", { name: "Ada" });

    await expectOrchardBeside(overview, today);
    await expect(overview.getByText(date, { exact: true })).toBeHidden();
    await expect(calendarPanel.getByRole("heading", { level: 3, name: date })).toBeVisible();
    await expect(dateButton).toBeVisible();
    await expect(dateButton.getByText("Today", { exact: true })).toBeHidden();

    const [buttonBox, dateBox] = await Promise.all([
      dateButton.boundingBox(),
      dateButton.getByText(date, { exact: true }).boundingBox(),
    ]);

    expect(
      Math.abs(dateBox!.y + dateBox!.height / 2 - (buttonBox!.y + buttonBox!.height / 2)),
    ).toBeLessThan(1);
    await expect(ada).toHaveCSS("padding-inline-end", "10px");
    await expect(calendarPanel).toHaveCSS("border-top-width", "1px");
    await expect(calendarPanel.getByRole("region", { name: "Agenda" })).toHaveCSS(
      "border-top-width",
      "0px",
    );

    const pickupRow = calendarPanel.getByRole("button", { name: /Library pickup/ });
    await expect(pickupRow.getByText("Ada", { exact: true })).toBeVisible();

    const initials = pickupRow.locator(".fd-ui-avatar");
    const filters = overview.getByRole("radio");

    await expect(filters).toHaveCount(4);

    const [everyoneTop, adaTop, julesTop, robinTop] = await filters.evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().top),
    );

    expect(adaTop).toBe(everyoneTop);
    expect(julesTop).toBe(everyoneTop);

    if (testInfo.project.name.includes("phone portrait")) {
      expect(robinTop).toBeGreaterThan(everyoneTop!);
      await expect(initials).toBeHidden();
    } else {
      expect(robinTop).toBe(everyoneTop);
      await expect(initials).toBeVisible();
    }

    const dialog = page.getByRole("dialog", { name: "Library pickup" });
    const close = dialog.getByRole("button", { name: "Close" });
    const pickupTitle = dialog.getByRole("heading", { name: "Library pickup" });
    await pickupRow.tap();
    await expect(pickupTitle).toBeFocused();
    await expect(dialog.getByRole("heading", { name: "Library pickup" })).toHaveCount(1);
    await expect(dialog.getByText("Ada", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Family", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Dec 2, 2026", { exact: true })).toBeVisible();
    await expect(dialog.getByText(/10:15\s*AM/u)).toBeVisible();
    await expect(dialog.getByText("Library entrance", { exact: true })).toBeVisible();
    await expect(
      dialog.getByText("Bring the signed form. <em>Use the side door.</em>"),
    ).toBeVisible();
    await expect(dialog.getByRole("button")).toHaveCount(1);
    await close.tap();
    await expect(dialog).toHaveCount(0);
    await expect(pickupRow).toBeFocused();

    await expectNoPageOverflow(page);

    await page.goto(`${emptyHousehold}/today?view=by-person&density=wall`);
    const remaining = page.getByRole("region", { name: "Remaining today" });
    const heroHeading = page.getByRole("heading", { name: "Library pickup" });
    await expect(heroHeading).toBeVisible();
    await expect(page.getByText("In 15 min", { exact: true })).toBeVisible();
    const owner = page.getByRole("article").getByText("Ada", { exact: true });
    await expect(owner).toBeVisible();
    const ownerAvatar = owner.locator("..").locator(".fd-ui-avatar");
    await expect(ownerAvatar).toHaveText("A");
    await expect(ownerAvatar).toHaveAttribute("aria-hidden", "true");
    await expect(remaining.getByRole("button", { name: /Library pickup/ })).toHaveCount(0);
    await expect(remaining.getByRole("button", { name: /Teacher training day/ })).toBeVisible();
    await expect(remaining.getByRole("heading", { name: "Remaining today" })).toBeInViewport();

    const details = page.getByRole("button", { name: "View event details" });
    const hero = page.locator(".today-hero");
    await expectOrchardBeside(hero, heroHeading);
    await expectOrchardBeside(hero, details);
    await details.press("Enter");
    await expect(pickupTitle).toBeFocused();
    await expect(dialog.getByText("Ada", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Family", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(details).toBeFocused();

    const update = await request.post(events, {
      data: {
        event: {
          uid: "parcel",
          calendarId: "family",
          title: "Collect a parcel",
          start: UtcValue.make({ value: "2026-12-02T19:30:00Z" }),
        },
        overrides: [],
      },
    });

    expect(update.status()).toBe(201);
    await expect(remaining.getByRole("button", { name: /Collect a parcel/ })).toBeVisible();
    await expect(navigation.getByRole("link", { name: "Tasks" })).toHaveAttribute(
      "href",
      "/tasks?view=by-person&density=wall",
    );
    await expectNoPageOverflow(page);

    await page.setViewportSize({ width: 320, height: 740 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";

      return document.fonts.ready;
    });
    await expect(hero.locator("img")).toBeHidden();

    const titleLines = await heroHeading.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);

      return range.getClientRects().length;
    });

    expect(titleLines).toBeLessThanOrEqual(2);
    await details.tap();
    await expect(pickupTitle).toBeFocused();
  });

  test("checks and undoes chores on Today and follows shared household updates", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const api = `${emptyHousehold}/api`;
    const timeZone = "America/Los_Angeles";
    const overdue = "2020-01-01";

    for (const [id, name] of [
      ["ada", "Ada"],
      ["max", "Max"],
    ]) {
      const member = await request.post(`${api}/members`, {
        data: { id, name, colour: "#27634c" },
      });

      expect(member.status()).toBe(201);
    }

    const personal = await request.post(`${api}/tasks`, {
      data: {
        id: "lunches",
        title: "Pack lunches",
        assignees: ["ada", "max"],
        completion: "each",
        schedule: OnceSchedule.make({ due: DateValue.make({ value: overdue }) }),
        partsOfDay: ["morning"],
        position: 0,
      },
    });

    expect(personal.status()).toBe(201);

    const shared = await request.post(`${api}/tasks`, {
      data: {
        id: "plants",
        title: "Water the plants",
        assignees: ["ada", "max"],
        completion: "any",
        schedule: AfterCompletionSchedule.make({ start: overdue, everyDays: 3 }),
        partsOfDay: [],
        position: 1,
      },
    });

    expect(shared.status()).toBe(201);

    await page.goto(`${emptyHousehold}/today?view=by-person&density=wall`);
    const chores = page.getByRole("region", { name: "Chores", exact: true });
    const remaining = page.getByRole("region", { name: "Remaining today" });
    const ada = chores.getByRole("checkbox", { name: "Pack lunches, Ada · Morning" });
    const max = chores.getByRole("checkbox", { name: "Pack lunches, Max · Morning" });
    const plants = chores.getByRole("checkbox", { name: "Water the plants, Ada, Max" });

    await expect(remaining.getByText("Nothing is scheduled today.")).toBeVisible();
    await expect(chores.getByRole("status")).toHaveText("0 of 3 done");
    await expect(chores.getByRole("checkbox")).toHaveCount(3);
    await expect(ada).toHaveAccessibleName("Pack lunches, Ada · Morning");
    await expect(ada).toHaveAccessibleDescription("Late");
    await expect(chores.getByRole("link", { name: "Open task board" })).toHaveAttribute(
      "href",
      "/tasks?view=by-person&density=wall",
    );
    await expectNoPageOverflow(page);

    await ada.tap();
    await expect(ada).toBeChecked();
    await expect(ada).toBeEnabled();
    const rows = chores.getByRole("checkbox");
    await expect(rows.first()).toHaveAccessibleName("Pack lunches, Ada · Morning");
    await expect(rows.nth(1)).toHaveAccessibleName("Pack lunches, Max · Morning");
    await expect(rows.nth(1)).toHaveAccessibleDescription("Late");
    await page.reload();
    await expect(ada).toBeChecked();
    await expect(max).not.toBeChecked();
    await expect(rows.first()).toBeChecked();
    await ada.tap();
    await expect(ada).not.toBeChecked();
    await expect(ada).toBeEnabled();
    await expect(rows.first()).toHaveAccessibleName("Pack lunches, Ada · Morning");
    await expect(rows.first()).toHaveAccessibleDescription("Late");

    await plants.tap();
    await expect(plants).toBeChecked();
    await expect(plants).toBeEnabled();
    await plants.tap();
    await expect(plants).not.toBeChecked();
    await expect(plants).toBeEnabled();
    await plants.focus();

    const skip = await request.put(`${api}/task-completions`, {
      params: { timeZone },
      data: {
        taskId: "lunches",
        occurrenceKey: "once",
        partOfDay: "morning",
        memberId: "max",
        status: "skipped",
      },
    });

    expect(skip.ok()).toBe(true);
    await expect(max).toBeDisabled();
    await expect(max).toHaveAttribute("aria-description", "Skipped");
    await expect(plants).toBeFocused();
    await expect(chores.getByRole("status")).toHaveText("0 of 2 done");
  });

  for (const recovery of ["Retry chores", "repeated live updates"]) {
    test(`recovers Today chores with ${recovery} when the read after a check stalls`, async ({
      page,
      request,
      emptyHousehold,
    }) => {
      const api = `${emptyHousehold}/api`;
      const displayId = "1499ce7c-7cb1-4b80-b43c-563eec7fa54d";
      const now = Date.parse("2026-12-12T06:10:00Z");
      await page.clock.install({ time: now });
      await page.clock.pauseAt(now + 1_000);
      await keepHouseholdChangesAlive(page);

      await page.addInitScript(
        (id) => localStorage.setItem("fridgedoor.display-id", id),
        displayId,
      );

      const schedule = await request.put(`${api}/displays/${displayId}/night-schedule`, {
        data: { version: 0, enabled: true, start: "22:00", end: "07:00" },
      });

      await expect(schedule).toBeOK();

      const task = {
        id: "lunches",
        title: "Pack lunches",
        assignees: ["ada", "max"],
        completion: "each",
        schedule: OnceSchedule.make({ due: DateValue.make({ value: "2020-01-01" }) }),
        partsOfDay: ["morning"],
        position: 0,
      };

      for (const [id, name] of [
        ["ada", "Ada"],
        ["max", "Max"],
      ]) {
        expect(
          (
            await request.post(`${api}/members`, { data: { id, name, colour: "#27634c" } })
          ).status(),
        ).toBe(201);
      }

      expect((await request.post(`${api}/tasks`, { data: task })).status()).toBe(201);

      let holdReads = false;
      let writes = 0;
      const held = Promise.withResolvers<string>();
      const release = Promise.withResolvers<void>();
      const heldResponses: Array<Promise<void>> = [];

      await page.route("**/api/task-completions?*", (route) => {
        writes++;
        holdReads = true;

        return route.continue();
      });
      await page.route("**/api/task-occurrences?*", (route) => {
        if (!holdReads) return route.continue();

        const url = route.request().url();

        const send = request.get(url).then(async (response) => {
          held.resolve(url);
          await release.promise;
          await route.fulfill({ response });
        });

        heldResponses.push(send);

        return send;
      });

      try {
        const [changes] = await Promise.all([
          page.waitForResponse((response) => response.url() === `${api}/changes` && response.ok()),
          page.goto(`${emptyHousehold}/today?density=wall`),
        ]);

        expect(changes.headers()["content-type"]).toContain("text/event-stream");

        const chores = page.getByRole("region", { name: "Chores", exact: true });
        const check = chores.getByRole("checkbox", { name: "Pack lunches, Ada · Morning" });

        await expect(check).toBeEnabled();
        await expect(page.locator("[data-idle-zone]")).toBeVisible();

        const [saved] = await Promise.all([
          page.waitForResponse(
            (response) => response.url().startsWith(`${api}/task-completions?`) && response.ok(),
          ),
          check.press("Space"),
        ]);

        expect(saved.request().method()).toBe("PUT");
        expect(new URL(saved.url()).searchParams.get("timeZone")).toBe("America/Los_Angeles");
        expect(await saved.json()).toEqual({
          taskId: task.id,
          occurrenceKey: "once",
          partOfDay: "morning",
          memberId: "ada",
          status: "done",
        });

        const read = await request.get(await held.promise);

        expect(await read.json()).toContainEqual(
          expect.objectContaining({
            taskId: task.id,
            slots: expect.arrayContaining([
              expect.objectContaining({ memberId: "ada", completedBy: "ada", status: "done" }),
            ]),
          }),
        );

        const idleBlocker = page.locator(".today-dashboard[data-prevent-idle]");
        await expect(idleBlocker).toHaveCount(1);
        await expect(check).toBeDisabled();
        await expect(check).toHaveAccessibleDescription("Saving…");

        if (recovery === "repeated live updates") {
          for (const id of ["bea", "pat"]) {
            await page.clock.runFor(6_000);

            const refreshed = page.waitForRequest(`${api}/task-occurrences?*`);

            const member = await request.post(`${api}/members`, {
              data: { id, name: id, colour: "#27634c" },
            });

            expect(member.status()).toBe(201);
            await refreshed;
          }

          await expect(idleBlocker).toHaveCount(0);
          await expect(check).toBeDisabled();
          await expect(check).not.toHaveAccessibleDescription("Saving…");
          await expect(chores.getByRole("alert")).toContainText("Chore saved");
          await check.press("Space");
          expect(writes).toBe(1);
        }

        await page.clock.runFor(9_000);

        const outage = page.getByRole("status").filter({ hasText: "Last updated" });
        await expect(outage).toBeVisible();
        await expect(idleBlocker).toHaveCount(0);
        await expect(check).toBeDisabled();
        await expect(check).not.toBeChecked();
        const otherSlot = chores.getByRole("checkbox", { name: "Pack lunches, Max · Morning" });
        await expect(otherSlot).toBeDisabled();
        await check.press("Space");
        await otherSlot.press("Space");
        expect(writes).toBe(1);

        const wake = page.getByRole("button", { name: "Wake display" });
        await expect(page.locator("[data-idle-zone]")).toBeVisible();
        await page.clock.runFor(121_000);
        await expect(wake).toBeVisible();
        await wake.press("Enter");
        await expect(outage).toBeVisible();

        if (recovery === "Retry chores")
          await failReadsUntilNextClick(page, "/api/task-occurrences");
        holdReads = false;

        if (recovery === "Retry chores") {
          const retry = page.getByRole("button", {
            name: "Try again to refresh this page",
            exact: true,
          });

          await expect(retry).toBeEnabled();
          await retry.press("Enter");
          await expect(check).toBeChecked();
          await expect(check).toBeEnabled();
        }

        const added = await request.post(`${api}/tasks`, {
          data: { ...task, id: "bags", title: "Pack bags", position: 1 },
        });

        expect(added.status()).toBe(201);

        const newChore = chores.getByRole("checkbox", { name: "Pack bags, Ada · Morning" });

        await expect(newChore).toBeEnabled();
        await expect(chores.getByRole("alert")).toHaveCount(0);

        release.resolve();
        await Promise.all(heldResponses);
        await page.clock.runFor(100);

        await expect(newChore).toBeEnabled();
        await expect(check).toBeChecked();
        await expect(check).toBeEnabled();
        expect(writes).toBe(1);
      } finally {
        release.resolve();
        await Promise.all(heldResponses);
      }
    });
  }

  test("filters the wall dashboard by person and returns to Everyone after removal @phone", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const api = `${emptyHousehold}/api`;
    const timeZone = "America/Los_Angeles";
    const search = "?view=by-person&density=wall";
    await page.clock.setFixedTime(new Date("2026-12-02T18:00:00Z"));

    for (const [id, name, title, startsAt] of [
      ["ada", "Ada", "Library visit", "2026-12-02T18:15:00Z"],
      ["max", "Max", "Swim lesson", "2026-12-02T19:30:00Z"],
    ] as const) {
      const colour = "#27634c";
      const member = await request.post(`${api}/members`, { data: { id, name, colour } });
      expect(member.status()).toBe(201);

      const calendar = await request.post(`${api}/calendars`, {
        data: { value: { id, name, colour, timeZone }, ownerId: id, source: "local" },
      });

      expect(calendar.status()).toBe(201);

      const event = await request.post(`${api}/calendars/${id}/events`, {
        data: {
          event: { uid: id, calendarId: id, title, start: UtcValue.make({ value: startsAt }) },
          overrides: [],
        },
      });

      expect(event.status()).toBe(201);
    }

    for (const [id, title, completion] of [
      ["bags", "Pack bags", "each"],
      ["plants", "Water plants", "any"],
    ] as const) {
      const task = await request.post(`${api}/tasks`, {
        data: {
          id,
          title,
          completion,
          assignees: ["ada", "max"],
          schedule: OnceSchedule.make({ due: DateValue.make({ value: "2020-01-01" }) }),
          partsOfDay: [],
          position: 0,
        },
      });

      expect(task.status()).toBe(201);
    }

    await page.goto(`${emptyHousehold}/today${search}`);
    const picker = page.getByRole("radiogroup", { name: "Filter by person" });
    const everyone = picker.getByRole("radio", { name: "Everyone" });
    const ada = picker.getByRole("radio", { name: "Ada" });
    const max = picker.getByRole("radio", { name: "Max" });
    const chores = page.getByRole("region", { name: "Chores", exact: true });
    const adaSlot = chores.getByRole("checkbox", { name: "Pack bags, Ada" });
    const maxSlot = chores.getByRole("checkbox", { name: "Pack bags, Max" });
    const adaHero = page.getByRole("heading", { name: "Library visit" });
    const maxHero = page.getByRole("heading", { name: "Swim lesson" });

    await expect(everyone).toBeChecked();
    await expect(adaHero).toBeVisible();
    await expect(page.getByRole("button", { name: /Swim lesson/ })).toBeVisible();
    await expect(chores.getByRole("status")).toHaveText("0 of 3 done");

    await ada.tap();
    await expect(ada).toBeChecked();
    await expect(page.getByRole("button", { name: /Swim lesson/ })).toHaveCount(0);
    await expect(maxSlot).toHaveCount(0);
    await expect(chores.getByRole("checkbox", { name: "Water plants, Ada, Max" })).toBeVisible();
    await expect(chores.getByRole("status")).toHaveText("0 of 2 done");
    await expectNoPageOverflow(page);

    await max.tap();
    await expect(max).toBeChecked();
    await expect(maxHero).toBeVisible();
    await expect(adaHero).toHaveCount(0);
    await expect(adaSlot).toHaveCount(0);
    await expect(maxSlot).toBeVisible();
    await expect(chores.getByRole("status")).toHaveText("0 of 2 done");

    const todayURL = `${emptyHousehold}/today${search}`;
    await expect(page).toHaveURL(`${todayURL}&member=max`);
    await page.reload();
    await expect(max).toBeChecked();
    await expect(maxHero).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(`${todayURL}&member=ada`);
    await expect(ada).toBeChecked();
    await expect(adaHero).toBeVisible();
    await expect(maxSlot).toHaveCount(0);
    await page.goForward();
    await expect(max).toBeChecked();
    await expect(maxHero).toBeVisible();
    await everyone.tap();
    await expect(page).toHaveURL(todayURL);
    await expect(chores.getByRole("status")).toHaveText("0 of 3 done");
    await page.goto(`${todayURL}&member=unknown`);
    await expect(everyone).toBeChecked();
    await expect(page).toHaveURL(todayURL);
    await max.tap();
    await expect(max).toBeChecked();
    await expect(maxHero).toBeVisible();

    const remove = async (path: string) => {
      const resource = await request.get(`${api}/${path}`);
      expect(resource.ok()).toBe(true);
      const { version } = await resource.json();
      const removed = await request.delete(`${api}/${path}`, { params: { version } });
      expect(removed.status()).toBe(204);
    };

    await remove("calendars/max");
    await expect(maxHero).toHaveCount(0);
    await expect(max).toBeChecked();
    await remove("members/max");

    await expect(everyone).toBeChecked();
    await expect(max).toHaveCount(0);
    await expect(maxHero).toHaveCount(0);
    await expect(adaHero).toBeVisible();
    await expect(adaSlot).toBeVisible();
    await expect(maxSlot).toHaveCount(0);
    await expect(chores.getByRole("status")).toHaveText("0 of 2 done");
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(nav.getByRole("link", { name: "Tasks" })).toHaveAttribute(
      "href",
      `/tasks${search}`,
    );
    await expect(nav.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      `/settings${search}`,
    );
    await expect(page).toHaveURL(`${emptyHousehold}/today${search}`);
  });
});

test("sets up a household, assigns the first task, completes it and undoes it", async ({
  page,
  emptyHousehold,
}, testInfo) => {
  const density = testInfo.project.name.includes("wall") ? "&density=wall" : "";
  await page.goto(`${emptyHousehold}/?view=by-person${density}`);
  await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Who lives here?" })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Tasks" })).toHaveCount(0);
  await expectNoPageOverflow(page);

  await page.getByRole("link", { name: "Add household members" }).tap();
  await expect(
    page.getByRole("navigation").getByRole("link", { name: "Settings" }),
  ).toHaveAttribute("aria-current", "page");
  await addMember(page, "Robin", "Forest");
  await addMember(page, "Kit", "Clay");
  await expectNoPageOverflow(page);

  await page.getByRole("navigation").getByRole("link", { name: "Tasks" }).tap();
  await expect(page).toHaveURL(`${emptyHousehold}/tasks?view=by-person${density}`);
  await expect(page.getByText("Add your first task", { exact: true })).toBeVisible();
  const first = page.getByRole("button", { name: "Add first task", exact: true });
  const add = page.getByRole("button", { name: "Add task", exact: true });

  await expect(add).toHaveCount(0);
  await first.tap();
  const drawer = page.getByRole("dialog", { name: "Add task" });
  await settledSheet(drawer);
  await drawer.getByRole("textbox", { name: "Title" }).fill("Feed the cat");
  const robin = drawer.getByRole("checkbox", { name: "Robin", exact: true });
  await robin.tap();
  await expect(robin).toBeChecked();
  await expectNoPageOverflow(page);
  await drawer.getByRole("button", { name: "Save task" }).tap();
  await expect(drawer).toHaveCount(0);

  await expect(add).toBeEnabled();
  await expect(first).toHaveCount(0);

  const done = page.getByRole("checkbox", { name: "Mark Feed the cat done for Robin" });
  const undo = page.getByRole("checkbox", { name: "Undo Feed the cat for Robin" });
  await done.tap();
  await expect(undo).toBeChecked();
  await settledBoard(page);
  await undo.tap();
  await expect(done).not.toBeChecked();
  await settledBoard(page);
  await expectNoPageOverflow(page);
});

test("switching custom colors keeps member and calendar actions in place @fixed-app", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    await request.post(`${emptyHousehold}/api/members`, {
      data: { id: "ada", name: "Ada", colour: "#ab407d" },
    }),
  ).toBeOK();

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const custom = page.getByRole("radio", { name: "Custom color" });
  const teal = page.getByRole("radio", { name: "Teal" });

  const chooseCustom = async () => {
    await page.locator('input[type="color"]').evaluate((input: HTMLInputElement) => {
      input.value = "#ab407d";
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect(custom).toBeChecked();
  };

  for (const member of [true, false]) {
    await page.goto(`${emptyHousehold}/settings`);
    await button(member ? "Edit Ada" : "Add calendar").tap();

    if (member) await expect(custom).toBeChecked();
    else await expect(teal).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const controls = [
      button("Choose another color"),
      button(member ? "Save member" : "Create calendar"),
    ];

    if (!member)
      controls.push(
        page
          .getByRole("region", { name: "Calendars" })
          .getByRole("combobox", { name: "Time zone" }),
      );

    const positions = () =>
      Promise.all(
        controls.map((control) =>
          control.evaluate((el) => el.getBoundingClientRect().top + scrollY),
        ),
      );

    const start = await positions();

    if (!member) {
      await chooseCustom();
      expect(await positions()).toEqual(start);
    }

    await teal.tap();
    await expect(teal).toBeChecked();
    expect(await positions()).toEqual(start);
    await chooseCustom();
    expect(await positions()).toEqual(start);
    await expectNoPageOverflow(page);
  }
});

test("renames, recolours and removes a household member", async ({ page, emptyHousehold }) => {
  await page.goto(`${emptyHousehold}/settings`);
  await addMember(page, "Kit", "Clay");
  const edit = page.getByRole("button", { name: "Edit Kit" });
  const add = page.getByRole("button", { name: "Add member" });
  const addBottom = await add.evaluate((button) => button.getBoundingClientRect().bottom);
  const editTop = await edit.evaluate((button) => button.getBoundingClientRect().top);
  expect(editTop - addBottom).toBeGreaterThanOrEqual(8);
  await edit.tap();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Katherine");
  await page.getByRole("radio", { name: "Mint", exact: true }).tap();
  await page.getByRole("button", { name: "Save member" }).tap();
  await page.getByRole("button", { name: "Edit Katherine" }).tap();
  await expect(page.getByRole("radio", { name: "Mint", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Remove member" }).tap();
  const confirmation = page.getByRole("alertdialog", { name: "Remove Katherine?" });
  await expect(confirmation.getByText(/no remaining assignees move to Up for Grabs/)).toBeVisible();
  await confirmation.getByRole("button", { name: "Confirm removal" }).tap();
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByText("Your household has no members yet.")).toBeVisible();
  await expectNoPageOverflow(page);
});

test("refreshes remote members and recovers from stale edits and removals", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await page.goto(`${emptyHousehold}/settings`);
  await expect(page.getByText("Your household has no members yet.")).toBeVisible();

  const membersUrl = `${emptyHousehold}/api/members`;
  const id = crypto.randomUUID();
  const path = `${membersUrl}/${id}`;

  const created = await request.post(membersUrl, {
    data: { id, name: "Ada", colour: "#27634c" },
  });

  expect(created.status()).toBe(201);
  const member = await created.json();

  await page.getByRole("button", { name: "Edit Ada" }).tap();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Local edit");
  const renamed = await request.put(path, { data: { ...member, name: "Adeline" } });
  expect(renamed.ok()).toBe(true);
  const updated = await renamed.json();
  await expect(page.getByRole("button", { name: "Edit Adeline" })).toBeVisible();

  await page.getByRole("button", { name: "Save member" }).tap();

  const conflict = page
    .getByRole("alert")
    .filter({ hasText: "This member changed on another device." });

  await expect(conflict).toBeVisible();
  await page.getByRole("button", { name: "Edit Adeline" }).tap();
  await page.getByRole("button", { name: "Remove member" }).tap();
  const confirmation = page.getByRole("alertdialog", { name: "Remove Adeline?" });
  await expect(confirmation).toBeVisible();

  const renamedAgain = await request.put(path, { data: { ...updated, name: "Ada L." } });
  expect(renamedAgain.ok()).toBe(true);
  const latest = await renamedAgain.json();
  await confirmation.getByRole("button", { name: "Confirm removal" }).tap();
  await expect(confirmation).toHaveCount(0);
  await expect(conflict).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit Ada L." })).toBeEnabled();

  const removed = await request.delete(path, { params: { version: latest.version } });
  expect(removed.status()).toBe(204);
  await expect(page.getByText("Your household has no members yet.")).toBeVisible();
});

test.describe("Calendar Agenda route", () => {
  test.use({ timezoneId: "America/Los_Angeles", locale: "en-US" });

  test("shares dates and people, restores browser history and refreshes real events @fixed-app", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.clock.setFixedTime(new Date("2026-03-07T21:00:00Z"));
    const api = `${emptyHousehold}/api`;
    const timeZone = "America/Los_Angeles";

    for (const member of [
      { id: "ada", name: "Ada", colour: "#27634c" },
      { id: "max", name: "Max", colour: "#6961bd" },
    ]) {
      expect((await request.post(`${api}/members`, { data: member })).status()).toBe(201);
      const { id, name, colour } = member;
      expect(
        (
          await request.post(`${api}/calendars`, {
            data: {
              value: { id, name: `${name}’s plans`, colour, timeZone },
              ownerId: id,
              source: "local",
            },
          })
        ).status(),
      ).toBe(201);
    }

    const robin = await request.post(`${api}/members`, {
      data: { id: "robin", name: "Robin", colour: "#b77d50" },
    });

    expect(robin.status()).toBe(201);

    const sleepover = await request.post(`${api}/calendars/ada/events`, {
      data: {
        event: {
          uid: "sleepover",
          calendarId: "ada",
          title: "Cousins' sleepover",
          start: DateValue.make({ value: "2026-03-07" }),
          end: DateValue.make({ value: "2026-03-09" }),
        },
        overrides: [],
      },
    });

    expect(sleepover.status()).toBe(201);

    const overnight = await request.post(`${api}/calendars/ada/events`, {
      data: {
        event: {
          uid: "overnight",
          calendarId: "ada",
          title: "Overnight train",
          start: UtcValue.make({ value: "2026-03-08T07:00:00Z" }),
          end: UtcValue.make({ value: "2026-03-08T10:30:00Z" }),
          location: "Central Station",
        },
        overrides: [],
      },
    });

    expect(overnight.status()).toBe(201);

    const calendarUrl = `${emptyHousehold}/calendar?view=by-person&density=wall`;

    const agendaUrl = (date: string, member: string) =>
      `${calendarUrl}&date=${date}&calendarView=agenda&member=${member}`;

    await page.goto(`${emptyHousehold}/calendar?calendarView=month`);
    const jump = page.getByRole("button", { name: "Jump to date" });
    const today = page.getByRole("button", { name: "Today", exact: true });
    const period = page.getByRole("heading", { name: "March 2026" });
    const nextMonth = page.getByRole("button", { name: "Next month" });

    await expect(period).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const titleBox = (await period.boundingBox())!;
    const arrowBox = (await nextMonth.boundingBox())!;
    const todayBox = (await today.boundingBox())!;
    const jumpBox = (await jump.boundingBox())!;

    expect(arrowBox.y + arrowBox.height).toBeLessThanOrEqual(titleBox.y);
    expect(todayBox.y).toBe(arrowBox.y);
    expect(jumpBox.y).toBe(arrowBox.y);
    await jump.press("Enter");
    await expect(page.getByRole("dialog", { name: "Jump to date" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(jump).toBeFocused();

    await page.goto(`${emptyHousehold}/calendar?view=by-person`);
    const navigation = page.getByRole("navigation", { name: "Main navigation" });
    const calendarLink = navigation.getByRole("link", { name: "Calendar" });
    await expect(calendarLink).toHaveAttribute("aria-current", "page");
    await expectCompactNavigation(navigation);

    const filters = page.getByRole("radiogroup", { name: "Filter by person" }).getByRole("radio");

    await expect(filters).toHaveCount(4);

    const [everyoneTop, adaTop, maxTop, robinTop] = await filters.evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().top),
    );

    expect(adaTop).toBe(everyoneTop);
    expect(maxTop).toBe(everyoneTop);
    expect(robinTop).toBeGreaterThan(everyoneTop!);

    await expectNoPageOverflow(page);

    await page.goto(`${emptyHousehold}/?view=by-person&density=wall`);
    await expect(page).toHaveURL(`${emptyHousehold}/tasks?view=by-person&density=wall`);
    await calendarLink.click();
    await expect(page).toHaveURL(calendarUrl);
    await expect(calendarLink).toHaveAttribute("aria-current", "page");
    await expect(navigation.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings?view=by-person&density=wall",
    );
    await expect(navigation.getByRole("link", { name: "Tasks" })).toHaveAttribute(
      "href",
      "/tasks?view=by-person&density=wall",
    );
    await expectNoPageOverflow(page);

    await page.goto(agendaUrl("2026-03-07", "ada"));
    const agenda = page.getByRole("region", { name: "Agenda" });
    const ada = page.getByRole("radio", { name: "Ada" });
    const max = page.getByRole("radio", { name: "Max" });
    const train = agenda.getByRole("button", { name: /Overnight train/ });
    const next = page.getByRole("button", { name: "Next day" });

    await expect(ada).toHaveAttribute("aria-checked", "true");
    await expect(train).toBeVisible();
    await next.press("Enter");
    await expect(page).toHaveURL(agendaUrl("2026-03-08", "ada"));
    await expect(next).toBeFocused();
    await expect(train).toHaveAttribute("data-continues-before", "");
    const sleepoverRow = agenda.getByRole("button", { name: /All day.*Continues.*sleepover/ });
    await expect(sleepoverRow).toBeVisible();

    await train.press("Enter");
    const details = page.getByRole("dialog", { name: "Overnight train" });
    await expect(details.getByText("Central Station")).toBeVisible();
    await expect(details.getByText("Ada", { exact: true })).toBeVisible();
    await expect(details.getByText("Ada’s plans", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(details).toHaveCount(0);
    await expect(train).toBeFocused();

    await next.focus();
    await expect(next).toBeFocused();
    await sleepoverRow.tap();
    const sleepoverDetails = page.getByRole("dialog", { name: "Cousins' sleepover" });
    const close = sleepoverDetails.getByRole("button", { name: "Close" });
    await expect(
      sleepoverDetails.getByRole("heading", { name: "Cousins' sleepover" }),
    ).toBeFocused();
    await close.tap();
    await expect(sleepoverDetails).toHaveCount(0);
    await expect(sleepoverRow).toBeFocused();

    await max.press("Enter");
    await expect(ada).toBeChecked();
    await max.press("Space");
    await expect(page).toHaveURL(agendaUrl("2026-03-08", "max"));
    await expect(max).toHaveAttribute("aria-checked", "true");
    await expect(max).toBeFocused();
    await expect(agenda.getByText("No events scheduled.")).toBeVisible();

    const swim = await request.post(`${api}/calendars/max/events`, {
      data: {
        event: {
          uid: "swim",
          calendarId: "max",
          title: "Swim lesson",
          start: UtcValue.make({ value: "2026-03-08T17:00:00Z" }),
        },
        overrides: [],
      },
    });

    expect(swim.status()).toBe(201);
    await expect(agenda.getByRole("button", { name: /Swim lesson/ })).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(agendaUrl("2026-03-08", "ada"));
    await expect(ada).toHaveAttribute("aria-checked", "true");
    await expect(train).toHaveAttribute("data-continues-before", "");
    await page.goBack();
    await expect(page).toHaveURL(agendaUrl("2026-03-07", "ada"));
    await expect(train).toHaveAttribute("data-continues-after", "");
    await page.goForward();
    await expect(page).toHaveURL(agendaUrl("2026-03-08", "ada"));
    await expect(train).toHaveAttribute("data-continues-before", "");

    await navigation.getByRole("link", { name: "Today" }).tap();
    await expect(page).toHaveURL(`${emptyHousehold}/today?view=by-person&density=wall&member=ada`);
    await expect(ada).toBeChecked();
    await calendarLink.tap();
    await expect(page).toHaveURL(`${calendarUrl}&member=ada`);
    await expect(ada).toBeChecked();
    await page.reload();
    await expect(ada).toBeChecked();
    await page.goto(agendaUrl("2026-03-08", "unknown"));
    await expect(page.getByText(/This person is no longer in the household/)).toBeVisible();
    await page.getByRole("radio", { name: "Everyone" }).tap();
    await expect(page).toHaveURL(`${calendarUrl}&date=2026-03-08&calendarView=agenda`);
    await expect(train).toBeVisible();
  });

  test("jumps to a leap day and keeps the date filters on a narrow wall display @fixed-app", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.clock.setFixedTime(new Date("2027-12-29T20:00:00Z"));
    const ada = { id: "ada", name: "Ada", colour: "#27634c" };
    const member = await request.post(`${emptyHousehold}/api/members`, { data: ada });
    expect(member.status()).toBe(201);

    const calendarUrl = (date: string) =>
      `${emptyHousehold}/calendar?view=by-person&density=wall&date=${date}&calendarView=agenda&member=ada`;

    const firstUrl = calendarUrl("2027-12-29");
    await page.goto(firstUrl);

    const jump = page.getByRole("button", { name: "Jump to date" });
    const picker = page.getByRole("dialog", { name: "Jump to date" });
    const selectedDay = picker.getByRole("button", { name: "Wednesday, December 29, 2027" });
    const leapDay = picker.getByRole("button", { name: "Tuesday, February 29, 2028" });

    await expect(jump).toBeEnabled();
    await jump.press("Enter");
    await expect(selectedDay).toBeFocused();
    const month = picker.getByRole("grid", { name: "December 2027" });
    await expect(month).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("PageDown");
    await expect(picker.getByRole("grid", { name: "January 2028" })).toBeVisible();
    await expect(page).toHaveURL(firstUrl);
    await page.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    await expect(jump).toBeFocused();

    await jump.tap();
    await expect(picker.getByRole("grid", { name: "December 2027" })).toBeVisible();
    await picker.getByRole("button", { name: "Next month" }).tap();
    await picker.getByRole("button", { name: "Next month" }).tap();
    await expect(page).toHaveURL(firstUrl);
    await expectNoPageOverflow(page);
    await leapDay.tap();

    await expect(page).toHaveURL(calendarUrl("2028-02-29"));
    await expect(page.getByRole("heading", { name: "Tuesday, February 29, 2028" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Ada" })).toHaveAttribute("aria-checked", "true");
    await expect(picker).toHaveCount(0);
    await expect(jump).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(firstUrl);
  });
});

test.describe("Calendar time views", () => {
  test.use({ timezoneId: "America/Los_Angeles", locale: "en-US" });

  async function addOvernightEvent(
    request: APIRequestContext,
    origin: string,
    timeZone: string,
    start: string,
    end: string,
  ) {
    const api = `${origin}/api`;
    const member = { id: "ada", name: "Ada", colour: "#27634c" };

    expect((await request.post(`${api}/members`, { data: member })).status()).toBe(201);
    expect(
      (
        await request.post(`${api}/calendars`, {
          data: {
            value: { id: "family", name: "Family", colour: member.colour, timeZone },
            ownerId: member.id,
            source: "local",
          },
        })
      ).status(),
    ).toBe(201);
    expect(
      (
        await request.post(`${api}/calendars/family/events`, {
          data: {
            event: {
              uid: "train",
              calendarId: "family",
              title: "Overnight train",
              start: UtcValue.make({ value: start }),
              end: UtcValue.make({ value: end }),
            },
            overrides: [],
          },
        })
      ).status(),
    ).toBe(201);
  }

  test("keeps a pinned Week slot and scroll position through local midnight @fixed-app", async ({
    page,
    emptyHousehold,
  }) => {
    await page.setViewportSize({ width: 1000, height: 900 });
    const midnight = Date.parse("2026-12-28T08:00:00Z");
    await page.clock.install({ time: midnight - 5_000 });
    await page.clock.pauseAt(midnight - 1_000);
    const url = `${emptyHousehold}/calendar?date=2026-12-28&calendarView=week`;
    await page.goto(url);

    const grid = page.getByRole("region", { name: "Week calendar" });
    const schedule = grid.getByRole("region", { name: "Calendar schedule" });
    const header = grid.getByRole("button", { name: "Monday, December 28, 2026", exact: true });
    const slot = schedule.getByRole("button", { name: "3:00 PM, Monday, December 28, 2026" });
    const line = schedule.locator('[data-part="now-line"]');

    await expect(header).not.toHaveAttribute("aria-current", "date");
    await expect
      .poll(() =>
        schedule.getByText("7:00 AM", { exact: true }).evaluate((hour) => {
          const scroller = hour.closest('[data-part="scroller"]')!;
          const offset = hour.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

          return Math.abs(offset - scroller.clientHeight / 4);
        }),
      )
      .toBeLessThanOrEqual(1);
    await slot.focus();
    await expect(slot).toHaveAttribute("tabindex", "0");
    await expect(slot).toBeInViewport({ ratio: 1 });
    const scroll = await schedule.evaluate((element) => element.scrollTop);
    expect(scroll).toBeGreaterThan(0);

    await page.clock.runFor(1_000);
    await expect(header).toHaveAttribute("aria-current", "date");
    await expect(line).toHaveCSS("--fd-calendar-minute", "0");
    await expect(slot).toBeFocused();
    await expect(slot).toHaveAttribute("tabindex", "0");
    await expect(schedule).toHaveJSProperty("scrollTop", scroll);
    await expect(page).toHaveURL(url);
  });

  test("keeps early focus in view when the Day clock starts @fixed-app", async ({
    page,
    emptyHousehold,
  }) => {
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.clock.setFixedTime(new Date("2026-12-28T15:00:00Z"));
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        const slot = document.querySelector<HTMLButtonElement>(
          '[data-part="time-slot"][aria-label="3:00 PM, Monday, December 28, 2026"]',
        );

        if (!slot || slot.closest("[inert], [aria-hidden=true]")) return;

        observer.disconnect();
        slot.scrollIntoView({ block: "center", inline: "nearest" });
        slot.focus();
      });

      observer.observe(document, { childList: true, subtree: true });
    });
    await page.goto(`${emptyHousehold}/calendar?date=2026-12-28&calendarView=day`);

    const grid = page.getByRole("region", { name: "Day calendar" });
    const schedule = grid.getByRole("region", { name: "Calendar schedule" });
    const line = schedule.locator('[data-part="now-line"]');
    const slot = schedule.getByRole("button", { name: "3:00 PM, Monday, December 28, 2026" });
    const next = schedule.getByRole("button", { name: "3:30 PM, Monday, December 28, 2026" });

    await expect(line).toHaveCSS("--fd-calendar-minute", "420");
    await expect(slot).toBeFocused();
    await expect(slot).toHaveAttribute("tabindex", "0");
    await expect(slot).toBeInViewport({ ratio: 1 });

    await page.keyboard.press("ArrowDown");
    await expect(next).toBeFocused();
    await expect(next).toBeInViewport({ ratio: 1 });

    await grid.getByRole("button", { name: "Scroll to now" }).press("Enter");
    await expect(line).toBeInViewport();
  });

  test("keeps all 24 hours and weekday headings readable on a narrow calendar @fixed-app", async ({
    page,
    emptyHousehold,
  }) => {
    await page.setViewportSize({ width: 320, height: 700 });

    for (const density of ["", "&density=wall"]) {
      for (const view of ["Day", "Week"]) {
        await page.goto(
          `${emptyHousehold}/calendar?date=2026-12-12&calendarView=${view.toLowerCase()}${density}`,
        );
        const grid = page.getByRole("region", { name: `${view} calendar` });
        const headers = grid.locator('[data-part="day-header"]');
        const hours = grid.locator('[data-part="hour-label"]');

        await expect(headers).toHaveCount(view === "Week" ? 3 : 1);
        await expect(hours).toHaveCount(24);
        await page.evaluate(() => document.fonts.ready);

        const clippedHours = await hours.evaluateAll((labels) =>
          labels.flatMap((label, index) => {
            const bottom =
              labels[index + 1]?.getBoundingClientRect().top ??
              label.parentElement!.getBoundingClientRect().bottom;

            const time = document.createRange();
            time.setStart(label.firstChild!, 0);
            time.setEnd(label.firstChild!, label.textContent.split(/\s/)[0]!.length);

            return time.getClientRects().length !== 1 ||
              label.scrollWidth > label.clientWidth ||
              label.scrollHeight > label.clientHeight ||
              label.getBoundingClientRect().bottom > bottom
              ? [label.textContent]
              : [];
          }),
        );

        expect(clippedHours).toEqual([]);

        const target = density ? 56 : 44;

        for (const header of await headers.all()) {
          const bounds = await header.boundingBox();

          expect(bounds?.width).toBeGreaterThanOrEqual(target);
          expect(bounds?.height).toBeGreaterThanOrEqual(target);
          expect(
            await header.evaluate(
              (node) =>
                node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight,
            ),
          ).toBe(true);
        }

        await expectNoPageOverflow(page);
      }
    }
  });

  test("pages three consecutive dates on touch phones and scrolls the schedule vertically @fixed-app", async ({
    page,
    browserName,
    emptyHousehold,
  }) => {
    test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");

    await page.setViewportSize({ width: 390, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.clock.setFixedTime(new Date("2026-12-01T18:00:00Z"));

    const weekUrl = (date: string) =>
      `${emptyHousehold}/calendar?view=by-person&density=wall&date=${date}&calendarView=week`;

    await page.goto(weekUrl("2026-12-28"));
    const week = page.getByRole("region", { name: "Week calendar" });
    const schedule = week.getByRole("region", { name: "Calendar schedule" });

    await expect(schedule.getByRole("group")).toHaveCount(3);
    await expect(
      week.getByRole("button", { name: "Monday, December 28, 2026", exact: true }),
    ).toBeVisible();
    await expect(
      week.getByRole("button", { name: "Wednesday, December 30, 2026", exact: true }),
    ).toBeVisible();
    await expectNoPageOverflow(page);

    await schedule.scrollIntoViewIfNeeded();
    const initialScroll = await schedule.evaluate((element) => element.scrollTop);

    await drag(page, schedule, "touch", -0.35, false, "vertical");
    await expect
      .poll(() => schedule.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(initialScroll);
    await expect(page).toHaveURL(weekUrl("2026-12-28"));

    await drag(page, schedule, "touch", -0.41);
    await expect(page).toHaveURL(weekUrl("2026-12-31"));
    await expect(schedule.getByRole("group")).toHaveCount(3);
    await expect(
      week.getByRole("button", { name: "Thursday, December 31, 2026", exact: true }),
    ).toBeVisible();
    await expect(
      week.getByRole("button", { name: "Saturday, January 2, 2027", exact: true }),
    ).toBeVisible();
    await expectNoPageOverflow(page);

    await page.goBack();
    await expect(
      week.getByRole("button", { name: "Monday, December 28, 2026", exact: true }),
    ).toBeVisible();
  });

  test.describe("a skipped date", () => {
    test.use({ timezoneId: "Pacific/Apia" });

    test("returns keyboard focus to the later bar and pages from a week slot @fixed-app", async ({
      page,
      request,
      emptyHousehold,
    }) => {
      await page.setViewportSize({ width: 1000, height: 900 });
      await page.clock.setFixedTime(new Date("2011-12-01T18:00:00Z"));
      await addOvernightEvent(
        request,
        emptyHousehold,
        "Pacific/Apia",
        "2011-12-29T20:00:00Z",
        "2011-12-31T00:00:00Z",
      );

      const calendarUrl = (date: string, view: string) =>
        `${emptyHousehold}/calendar?view=by-person&density=wall&date=${date}&calendarView=${view}&member=ada`;

      await page.goto(calendarUrl("2011-12-26", "week"));
      const week = page.getByRole("region", { name: "Week calendar" });
      const schedule = week.getByRole("region", { name: "Calendar schedule" });
      const segments = week.getByRole("button", { name: /, Overnight train$/u });
      const earlier = segments.first();
      const later = segments.last();

      await expect(schedule.getByRole("group")).toHaveCount(7);
      await expect(page.getByRole("radio", { name: "Week" })).toBeChecked();
      await expect(page.getByRole("radio", { name: "Month" })).toHaveAttribute(
        "aria-checked",
        "false",
      );

      await expect(segments).toHaveCount(2);
      await expect(earlier).toHaveAttribute("data-continues-after", "");
      await expect(later).toHaveAttribute("data-continues-before", "");
      await expect(earlier).toHaveAttribute("id", /\S/u);
      await expect(later).toHaveAttribute("id", /\S/u);
      expect(await later.getAttribute("id")).not.toBe(await earlier.getAttribute("id"));
      await later.press("Enter");
      const details = page.getByRole("dialog", { name: "Overnight train" });
      await expect(details.getByText("Ada", { exact: true })).toBeVisible();
      await expect(details.getByText("Calendar: Family")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(later).toBeFocused();
      await expect(later).toHaveAttribute("tabindex", "0");

      await week
        .getByRole("button", { name: "9:00 AM, Monday, December 26, 2011" })
        .press("PageDown");
      await expect(page).toHaveURL(calendarUrl("2012-01-02", "week"));
      await expect(
        week.getByRole("button", { name: "9:00 AM, Monday, January 2, 2012" }),
      ).toBeFocused();

      await page.getByRole("radio", { name: "Day" }).press("Space");
      await expect(page).toHaveURL(calendarUrl("2012-01-02", "day"));
      await expect(
        page.getByRole("region", { name: "Calendar schedule" }).getByRole("group"),
      ).toHaveCount(1);
      const dayPager = page.getByRole("region", { name: "Browse days" });

      await dayPager.press("PageDown");
      await expect(page).toHaveURL(calendarUrl("2012-01-03", "day"));
      await expect(dayPager).toBeFocused();
      await page.goBack();
      await page.goBack();
      await expect(schedule.getByRole("group")).toHaveCount(7);
    });
  });

  test.describe("a midnight fold", () => {
    test.use({ timezoneId: "America/St_Johns" });

    test("returns focus to the tapped later segment on the same day", async ({
      page,
      request,
      emptyHousehold,
    }) => {
      await page.clock.setFixedTime(new Date("2009-10-30T12:00:00Z"));
      await addOvernightEvent(
        request,
        emptyHousehold,
        "America/St_Johns",
        "2009-11-01T02:30:00Z",
        "2009-11-01T03:31:00Z",
      );
      await page.goto(`${emptyHousehold}/calendar?date=2009-11-01&calendarView=day`);

      const day = page.getByRole("region", { name: "Day calendar" });
      const segments = day.getByRole("button", { name: /, Overnight train$/u });
      const earlier = segments.first();
      const later = segments.last();

      await expect(segments).toHaveCount(2);
      await expect(earlier).toHaveAttribute("data-continues-after", "");
      await expect(later).not.toHaveAttribute("data-continues-after");
      await expect(earlier).toHaveAttribute("id", /\S/u);
      await expect(later).toHaveAttribute("id", /\S/u);
      expect(await later.getAttribute("id")).not.toBe(await earlier.getAttribute("id"));

      await later.tap();
      const details = page.getByRole("dialog", { name: "Overnight train" });
      await details.getByRole("button", { name: "Close" }).tap();
      await expect(details).toBeHidden();
      await expect(later).toBeFocused();
    });
  });
});

test.describe("Calendar month view", () => {
  test.use({ timezoneId: "America/Los_Angeles", locale: "en-US" });

  const calendarUrl = (origin: string, date: string, view = "month") =>
    `${origin}/calendar?view=by-person&density=wall&date=${date}&calendarView=${view}&member=ada`;

  test.beforeEach(async ({ page, request, emptyHousehold }) => {
    await page.clock.setFixedTime(new Date("2026-12-15T18:00:00Z"));
    const api = `${emptyHousehold}/api`;
    const ada = { id: "ada", name: "Ada", colour: "#27634c" };

    expect((await request.post(`${api}/members`, { data: ada })).status()).toBe(201);

    const calendar = await request.post(`${api}/calendars`, {
      data: {
        value: {
          id: "family",
          name: "Family",
          colour: ada.colour,
          timeZone: "America/Los_Angeles",
        },
        ownerId: ada.id,
        source: "local",
      },
    });

    expect(calendar.status()).toBe(201);

    for (const [uid, title, start, end] of [
      ["market", "November market", "2026-11-30", "2026-12-01"],
      ["breakfast", "Breakfast", "2026-12-17", "2026-12-18"],
      ["dog-walk", "Dog walk", "2026-12-17", "2026-12-18"],
      ["groceries", "Grocery pickup", "2026-12-17", "2026-12-18"],
      ["brunch", "New Year brunch", "2027-01-01", "2027-01-02"],
    ] as const) {
      const response = await request.post(`${api}/calendars/family/events`, {
        data: {
          event: {
            uid,
            calendarId: "family",
            title,
            start: DateValue.make({ value: start }),
            end: DateValue.make({ value: end }),
          },
          overrides: [],
        },
      });

      expect(response.status()).toBe(201);
    }
  });

  test("shows adjacent dates, restores event and keyboard focus, and opens Agenda through history @fixed-app", async ({
    page,
    emptyHousehold,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const decemberUrl = calendarUrl(emptyHousehold, "2026-12-31");
    await page.goto(decemberUrl);

    const month = page.getByRole("region", { name: "Month calendar" });
    const december = month.getByRole("grid", { name: "December 2026" });
    const january = month.getByRole("grid", { name: "January 2027" });
    const brunch = december.getByRole("button", { name: /^New Year brunch,/ });
    const brunchDate = december.getByRole("button", { name: "Friday, January 1, 2027, 1 event" });

    const busyDateName = "Thursday, December 17, 2026, 3 events";
    const busyDate = december.getByRole("button", { name: busyDateName });

    const overflow = december.getByRole("button", {
      name: "+1 more event, Thursday, December 17, 2026",
    });

    const monthRadio = page.getByRole("radio", { name: "Month", exact: true });
    const views = page.getByRole("radiogroup", { name: "Calendar view" }).getByRole("radio");

    await expect(monthRadio).toBeChecked();
    await expect(brunchDate).toBeVisible();
    await expect(month.getByText("Events per day", { exact: true })).toBeVisible();
    await expect(busyDate.getByText("3", { exact: true })).toBeVisible();
    await expect(brunch).toBeHidden();
    await expect(overflow).toBeHidden();
    await expectNoPageOverflow(page);
    await expect(views).toHaveText(["Agenda", "Day", "Week", "Month", "People"]);
    await page.evaluate(() => document.fonts.ready);

    const narrowViews = await views.evaluateAll((radios) =>
      radios.map((radio) => {
        const { top, left, width, height } = radio.getBoundingClientRect();

        return { top, left, width, height };
      }),
    );

    expect(new Set(narrowViews.map(({ top }) => top)).size).toBe(2);
    expect(narrowViews[0]?.top).toBe(narrowViews[1]?.top);
    expect(narrowViews[0]?.top).toBe(narrowViews[2]?.top);
    expect(narrowViews[3]?.top).toBe(narrowViews[4]?.top);

    for (const { width, height } of narrowViews) {
      expect(width).toBeGreaterThanOrEqual(56);
      expect(height).toBeGreaterThanOrEqual(56);
    }

    const dates = await december
      .getByRole("row")
      .filter({ has: page.getByRole("button", { name: busyDateName }) })
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const { top, left, right, width, height } = button.getBoundingClientRect();

          return { top, left, right, width, height };
        }),
      );

    expect(dates).toHaveLength(7);
    expect(new Set(dates.slice(0, 4).map(({ top }) => top)).size).toBe(1);
    expect(new Set(dates.slice(4).map(({ top }) => top)).size).toBe(1);
    expect(dates[4]?.top).toBeGreaterThan(dates[0]?.top ?? 0);
    expect(dates[4]?.left).toBe(dates[0]?.left);
    expect(dates[6]?.right).toBe(dates[3]?.right);

    for (const [index, { width, height }] of dates.entries()) {
      expect(width).toBeGreaterThanOrEqual(56);
      expect(height).toBeGreaterThanOrEqual(56);
      expect(width).toBeCloseTo(dates[index < 4 ? 0 : 4]?.width ?? 0, 0);
    }

    const [busyNumber, emptyNumber, monthBox, gridBox] = await Promise.all([
      busyDate.getByText("17", { exact: true }).boundingBox(),
      december
        .getByRole("button", { name: "Friday, December 18, 2026", exact: true })
        .getByText("18", { exact: true })
        .boundingBox(),
      month.boundingBox(),
      december.boundingBox(),
    ]);

    expect(busyNumber!.y).toBeCloseTo(emptyNumber!.y, 0);
    expect(monthBox!.y + monthBox!.height - (gridBox!.y + gridBox!.height)).toBeCloseTo(1, 0);

    await december.getByRole("button", { name: "Thursday, December 31, 2026" }).press("ArrowRight");
    await expect(brunchDate).toBeFocused();
    await brunchDate.press("Enter");
    await expect(page).toHaveURL(calendarUrl(emptyHousehold, "2027-01-01", "agenda"));
    await expect(page.getByRole("button", { name: /New Year brunch/ })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(decemberUrl);

    await page.setViewportSize({ width: 1600, height: 900 });

    const wideViewRows = await views.evaluateAll((radios) =>
      radios.map((radio) => radio.getBoundingClientRect().top),
    );

    expect(new Set(wideViewRows).size).toBe(1);

    await expect(month.getByText("Events per day", { exact: true })).toBeHidden();
    await expect(december.getByRole("button", { name: /^November market,/ })).toBeVisible();
    await expect(brunch).toBeVisible();

    await brunch.press("Enter");
    const details = page.getByRole("dialog", { name: "New Year brunch" });
    await expect(details.getByText("Ada", { exact: true })).toBeVisible();
    await expect(details.getByText("Calendar: Family")).toBeVisible();
    await expect(details.getByRole("heading", { name: "New Year brunch" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(brunch).toBeFocused();

    await december.getByRole("button", { name: "Thursday, December 31, 2026" }).press("PageDown");
    await expect(page).toHaveURL(calendarUrl(emptyHousehold, "2027-01-31"));
    await expect(january.getByRole("button", { name: "Sunday, January 31, 2027" })).toBeFocused();

    await page.goBack();
    await expect(page).toHaveURL(decemberUrl);
    await overflow.click();
    const overflowUrl = calendarUrl(emptyHousehold, "2026-12-17", "agenda");
    await expect(page).toHaveURL(overflowUrl);
    await expect(page.getByRole("button", { name: /Grocery pickup/ })).toBeVisible();

    await page.goBack();
    await expect(monthRadio).toBeChecked();
    await page.goForward();
    await expect(page).toHaveURL(overflowUrl);
    await expect(page.getByRole("radio", { name: "Agenda" })).toBeChecked();
    await page.goBack();

    await brunchDate.click();
    await expect(page).toHaveURL(calendarUrl(emptyHousehold, "2027-01-01", "agenda"));
    await expect(page.getByRole("button", { name: /New Year brunch/ })).toBeVisible();
  });

  test("swipes between real calendar months on a phone @fixed-app", async ({
    page,
    browserName,
    emptyHousehold,
  }) => {
    test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");

    await page.setViewportSize({ width: 390, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const decemberUrl = calendarUrl(emptyHousehold, "2026-12-31");
    await page.goto(decemberUrl);
    const month = page.getByRole("region", { name: "Month calendar" });
    const december = month.getByRole("grid", { name: "December 2026" });
    const january = month.getByRole("grid", { name: "January 2027" });

    await expect(
      december.getByRole("button", { name: "Friday, January 1, 2027, 1 event" }),
    ).toBeVisible();
    await expect(
      december
        .getByRole("button", { name: "Thursday, December 17, 2026, 3 events" })
        .getByText("3", { exact: true }),
    ).toBeVisible();
    await december.scrollIntoViewIfNeeded();
    await expectNoPageOverflow(page);
    await drag(page, december, "touch", -0.41);

    await expect(page).toHaveURL(calendarUrl(emptyHousehold, "2027-01-31"));
    await expect(
      january.getByRole("button", { name: "Friday, January 1, 2027, 1 event" }),
    ).toBeVisible();
    await expect(page.getByRole("radio", { name: "Ada" })).toBeChecked();
    await expectNoPageOverflow(page);

    await page.goBack();
    await expect(page).toHaveURL(decemberUrl);
    await expect(december).toBeVisible();
  });
});

const idleMs = 120_000;

async function trackIdleDeadlines(page: Page) {
  await page.addInitScript((idleMs) => {
    document.addEventListener(
      "readystatechange",
      () => {
        const browser: Window = window;
        const schedule = browser.setTimeout.bind(browser);
        let idleDeadlines = 0;

        browser.setTimeout = (callback, delay, ...args) => {
          const timer = schedule(callback, delay, ...args);

          if (delay !== undefined && delay > idleMs - 1_000 && delay <= idleMs)
            document.documentElement.dataset["e2eIdleDeadlines"] = String(++idleDeadlines);

          return timer;
        };
      },
      { once: true },
    );
  }, idleMs);
}

const readIdleDeadlines = async (page: Page) =>
  Number(await page.locator("html").getAttribute("data-e2e-idle-deadlines"));

test.describe("Wall idle return", () => {
  const timezoneId = "America/Los_Angeles";

  test.use({ timezoneId });

  const search = "?view=by-person&density=wall";

  const preference = (page: Page) =>
    page.getByRole("switch", { name: "Return to Today when idle" });

  const openPage = (page: Page, name: "Tasks" | "Settings") =>
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name })
      .press("Enter");

  async function enable(page: Page, origin: string) {
    await page.goto(`${origin}/settings${search}`);
    await expect(preference(page)).toBeEnabled();
    await preference(page).press("Space");
    await expect(preference(page)).toHaveAttribute("aria-checked", "true");
    await expect(preference(page)).toBeEnabled();
  }

  test.beforeEach(async ({ page, request, emptyHousehold }) => {
    const day = Temporal.Now.plainDateISO(timezoneId);

    const time = day.toZonedDateTime({
      timeZone: timezoneId,
      plainTime: "10:00",
    }).epochMilliseconds;

    await page.clock.install({ time });
    await page.clock.pauseAt(time + 1_000);
    await page.emulateMedia({ reducedMotion: "reduce" });

    const member = await request.post(`${emptyHousehold}/api/members`, {
      data: { id: "ada", name: "Ada", colour: "#27634c" },
    });

    expect(member.status()).toBe(201);

    const task = await request.post(`${emptyHousehold}/api/tasks`, {
      data: {
        id: "plants",
        title: "Water the plants",
        completion: "each",
        assignees: ["ada"],
        schedule: OnceSchedule.make({ due: DateValue.make({ value: day.toString() }) }),
        partsOfDay: [],
        position: 0,
      },
    });

    expect(task.status()).toBe(201);
  });

  test("defaults to off, persists per browser and only returns from wall pages", async ({
    page,
    emptyHousehold,
  }) => {
    const advance = settledClock(page);
    const tasks = `${emptyHousehold}/tasks${search}`;
    const settings = `${emptyHousehold}/settings${search}`;
    const normal = `${emptyHousehold}/tasks?view=by-person`;
    await page.goto(`${emptyHousehold}/${search}`);
    await expect(page).toHaveURL(tasks);
    await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
    await advance(idleMs + 1_000);
    await expect(page).toHaveURL(tasks);

    await openPage(page, "Settings");
    await expect(preference(page)).toBeEnabled();
    await expect(preference(page)).toHaveAttribute("aria-checked", "false");
    await preference(page).press("Enter");
    await expect(preference(page)).toHaveAttribute("aria-checked", "true");
    await expect(preference(page)).toBeEnabled();
    await page.reload();
    await expect(preference(page)).toHaveAttribute("aria-checked", "true");
    await advance(idleMs + 1_000);
    await expect(page).toHaveURL(settings);

    await page.goto(normal);
    await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
    await advance(idleMs + 1_000);
    await expect(page).toHaveURL(normal);

    await trackIdleDeadlines(page);
    await page.goto(tasks);
    await expect(page.getByRole("button", { name: "Water the plants", exact: true })).toBeVisible();
    await test.step("Wait for the wall Tasks idle deadline", async () => {
      await expect(page.locator("[data-idle-zone]")).toBeVisible();
      await expect.poll(() => readIdleDeadlines(page)).toBeGreaterThan(0);
    });
    await page.clock.runFor(500);
    await advance(idleMs + 1_000);
    await expect(page).toHaveURL(`${emptyHousehold}/today${search}`);
    await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();

    await openPage(page, "Settings");
    await expect(preference(page)).toHaveAttribute("aria-checked", "true");
    await preference(page).press("Enter");
    await expect(preference(page)).toHaveAttribute("aria-checked", "false");
    await expect(preference(page)).toBeEnabled();
    await openPage(page, "Tasks");
    await expect(page).toHaveURL(tasks);
    await advance(idleMs + 1_000);
    await expect(page).toHaveURL(tasks);
  });

  test("waits for the Calendar date picker and gives subsequent activity a full interval @landscape", async ({
    page,
    emptyHousehold,
  }) => {
    const advance = settledClock(page);
    await enable(page, emptyHousehold);
    const calendar = `${emptyHousehold}/calendar${search}&date=2026-12-04&calendarView=week&member=ada`;
    await page.addInitScript(() => {
      document.addEventListener(
        "scroll",
        ({ target }) => {
          if (target instanceof Element && target.matches('[data-part="scroller"]')) {
            target.setAttribute("data-e2e-initial-scroll", "");
          }
        },
        { capture: true },
      );
    });
    await page.goto(calendar);

    await test.step("Wait for the browser to deliver the initial Week scrolls", async () => {
      const compact = await page.evaluate(() => window.matchMedia("(width < 720px)").matches);
      const week = page.getByRole("region", { name: "Week calendar" });
      await expect(week.locator('[data-part="day-header"]')).toHaveCount(compact ? 3 : 7);

      const schedules = page.getByRole("region", {
        name: "Calendar schedule",
        includeHidden: true,
      });

      await expect(schedules.and(page.locator("[data-e2e-initial-scroll]"))).toHaveCount(3);
    });

    const jump = page.getByRole("button", { name: "Jump to date" });
    await expect(jump).toBeEnabled();
    await jump.press("Enter");

    const picker = page.getByRole("dialog", { name: "Jump to date" });
    await expect(picker).toBeVisible();
    await advance(idleMs + 1_000);
    await expect(page).toHaveURL(calendar);
    await expect(picker).toBeVisible();

    await picker.getByRole("button", { name: "Cancel" }).press("Enter");
    await page.clock.runFor(500);
    await expect(picker).toHaveCount(0);
    await advance(idleMs - 1_000);
    await expect(page).toHaveURL(calendar);

    await expect(jump).toBeFocused();
    await page.keyboard.press("Shift");
    await page.clock.runFor(500);
    await advance(idleMs - 1_500);
    await expect(page).toHaveURL(calendar);
    await page.clock.runFor(2_000);
    await expect(page).toHaveURL(`${emptyHousehold}/today${search}`);
    await expect(page.getByRole("radio", { name: "Everyone" })).toBeChecked();
  });

  test("holds only the current wall page across weeks and rearms on release @phone @wall", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const advance = settledClock(page);
    await trackIdleDeadlines(page);
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    const hold = nav.getByRole("button", { name: "Hold this page" });
    const release = nav.getByRole("button", { name: "Release page hold" });
    await expect(
      await request.post(`${emptyHousehold}/api/meals`, {
        data: { id: "soup", name: "Soup", ingredients: ["Water"] },
      }),
    ).toBeOK();
    await enable(page, emptyHousehold);
    await expect(hold).toHaveCount(0);
    await nav.getByRole("link", { name: "Meals" }).press("Enter");
    await expect(hold).toBeVisible();
    const size = await hold.boundingBox();
    expect(size?.width).toBeGreaterThanOrEqual(56);
    expect(size?.height).toBeGreaterThanOrEqual(56);
    await hold.press("Space");
    await expect(release).toBeFocused();
    const first = page.url();
    await page.getByRole("button", { name: "Next week" }).press("Enter");
    await expect(page).not.toHaveURL(first);
    await expect(release).toBeVisible();
    const next = page.url();
    await advance(idleMs * 2);
    await expect(page).toHaveURL(next);
    const beforeRelease = await readIdleDeadlines(page);
    await release.tap();
    await expect.poll(() => readIdleDeadlines(page)).toBeGreaterThan(beforeRelease);
    await expect(page.locator(".app :active")).toHaveCount(0);
    await page.clock.runFor(500);
    await advance(idleMs - 1000);
    await expect(page).toHaveURL(next);
    await page.clock.runFor(2000);
    await expect(page).toHaveURL(`${emptyHousehold}/today${search}`);
    await expect(hold).toHaveCount(0);
    await openPage(page, "Tasks");
    await hold.press("Enter");
    await expect(release).toBeVisible();
    await nav.getByRole("link", { name: "Meals" }).press("Enter");
    await expect(hold).toBeVisible();
    await hold.tap();
    await expect(release).toBeVisible();
    await page.reload();
    await expect(hold).toBeVisible();

    await hold.press("Enter");
    await page.getByRole("link", { name: "View recipe for Soup" }).press("Enter");
    await hold.press("Enter");
    await page.getByRole("button", { name: "Edit meal", exact: true }).press("Enter");
    const editor = page.getByRole("dialog", { name: "Edit meal" });
    await editor.getByRole("textbox", { name: "Meal name" }).fill("Red lentil soup");
    await editor.getByRole("button", { name: "Save meal" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Red lentil soup", level: 1 })).toBeVisible();
    await expect(nav.getByRole("button", { name: "Release page hold" })).toBeVisible();
    await page.getByRole("main").getByRole("link", { name: "Meals", exact: true }).press("Enter");
    await expect(hold).toBeVisible();
  });

  test("holds Meals drafts and restarts the wall idle interval after dismissal", async ({
    page,
    emptyHousehold,
  }) => {
    const advance = settledClock(page);
    await trackIdleDeadlines(page);
    await enable(page, emptyHousehold);
    const url = `${emptyHousehold}/meals${search}&date=2026-12-10`;
    await page.goto(url);
    const add = page.getByRole("button", { name: "Add dinner for Thursday, December 10, 2026" });
    await add.press("Enter");
    const draft = page.getByRole("textbox", { name: "Dinner name" });
    await draft.fill("Leftovers");
    await expect(page.locator("[data-idle-zone]")).toHaveCount(0);
    await advance(idleMs + 1_000);
    await expect(page).toHaveURL(url);
    await expect(draft).toHaveValue("Leftovers");
    const deadlinesWhileOpen = await readIdleDeadlines(page);
    await draft.press("Escape");
    const question = page.getByRole("alertdialog", { name: "Discard your changes?" });
    await expect(question).toBeVisible();
    await page.clock.runFor(500);
    expect(await readIdleDeadlines(page)).toBe(deadlinesWhileOpen);
    await question.getByRole("button", { name: "Discard", exact: true }).press("Enter");
    await expect.poll(() => readIdleDeadlines(page)).toBeGreaterThan(deadlinesWhileOpen);
    await page.clock.runFor(500);
    await expect(add).toBeFocused();
    await advance(idleMs - 1_000);
    await expect(page).toHaveURL(url);
    await page.clock.runFor(2_000);
    await expect(page).toHaveURL(`${emptyHousehold}/today${search}`);
  });

  test("holds Lists drafts and restarts the wall idle interval after discarding an uncertain add", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const advance = settledClock(page);
    const listsUrl = `${emptyHousehold}/api/lists`;

    for (const [id, name] of [
      ["groceries", "Groceries"],
      ["errands", "Errands"],
    ]) {
      const created = await request.post(listsUrl, { data: { id, name } });

      expect(created.status()).toBe(201);
    }

    await enable(page, emptyHousehold);
    const reads = new Set<import("@playwright/test").Request>();
    const readPaths = /\/api\/(?:lists|displays)(?:[/?]|$)/u;

    page.on("request", (read) => {
      if (read.method() === "GET" && readPaths.test(read.url())) reads.add(read);
    });
    page.on("requestfinished", (read) => reads.delete(read));
    page.on("requestfailed", (read) => reads.delete(read));

    await page.goto(`${emptyHousehold}/lists${search}&list=groceries`);
    await expect(page.getByRole("heading", { name: "Groceries" })).toBeVisible();
    await page.getByRole("button", { name: "New list" }).press("Enter");
    const name = page.getByRole("textbox", { name: "List name" });

    await name.fill("Camping");
    await advance(idleMs + 1_000);
    await expect(name).toHaveValue("Camping");
    await page.getByRole("button", { name: "Cancel", exact: true }).press("Enter");

    const items = page.getByRole("textbox", { name: "Add items" });
    const switcher = page.getByRole("tablist", { name: "Household lists" });
    const pasted = "Pears\nOats";

    await items.fill(pasted);
    await switcher.getByRole("tab", { name: "Errands" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Errands" })).toBeVisible();
    await advance(idleMs + 1_000);
    await expect(page.getByRole("heading", { name: "Errands" })).toBeVisible();
    await switcher.getByRole("tab", { name: "Groceries" }).press("Enter");
    await expect(items).toHaveValue(pasted);

    let requests = 0;

    await page.route("**/api/lists/groceries/items/batch", async (route) => {
      requests += 1;
      const response = await route.fetch();

      expect(response.ok()).toBe(true);
      await route.abort("connectionreset");
    });

    const refresh = Promise.withResolvers<void>();
    const discard = page.getByRole("button", { name: "Discard draft" });

    await page.route(readPaths, async (route) => {
      if (requests > 0 && route.request().method() === "GET") await refresh.promise;
      await route.fallback();
    });

    try {
      await page.getByRole("button", { name: "Add items" }).press("Enter");
      await expect(discard).toHaveAccessibleDescription(/items may already be on the list/);
      await expect(items).toHaveValue(pasted);
      await expect
        .poll(() => [...reads].some((read) => read.url() === listsUrl + "/groceries"))
        .toBe(true);
    } finally {
      refresh.resolve();
    }

    await expect(page.getByRole("checkbox", { name: "Pears" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Oats" })).toBeVisible();
    await expect(items).toHaveValue(pasted);
    await expect(discard).toBeVisible();
    await expect(discard).toHaveAccessibleDescription(/items may already be on the list/);
    await advance(idleMs + 1_000);
    await expect(items).toHaveValue(pasted);
    await expect(discard).toHaveAccessibleDescription(/items may already be on the list/);
    await discard.press("Enter");
    await expect(items).toHaveValue("");
    await expect(items).toBeFocused();
    await expect(page.getByRole("checkbox", { name: "Pears" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Oats" })).toBeVisible();
    expect(requests).toBe(1);

    await expect(page.locator("[data-idle-zone]")).toBeVisible();
    await page.clock.runFor(500);
    await advance(idleMs - 1_000);
    await expect(page.getByRole("heading", { name: "Groceries" })).toBeVisible();
    await page.clock.runFor(2_000);
    await expect(page).toHaveURL(`${emptyHousehold}/today${search}`);
  });

  test("waits while a Tasks menu, draft, confirmation or save is open @tablet @landscape", async ({
    page,
    emptyHousehold,
  }) => {
    const advance = settledClock(page);
    await trackIdleDeadlines(page);
    await enable(page, emptyHousehold);
    const tasks = `${emptyHousehold}/tasks${search}`;
    await openPage(page, "Tasks");
    await expect(page).toHaveURL(tasks);

    const plants = page.getByRole("button", { name: "Water the plants", exact: true });
    await expect(plants).toBeEnabled();

    const views = page.getByRole("button", { name: /^Board view:/ });
    await expect(views).toBeEnabled();
    await views.press("Enter");
    const menu = page.getByRole("menu", { name: "Board view" });
    await expect(menu).toBeVisible();
    await advance(idleMs + 1_000);
    await expect(page).toHaveURL(tasks);
    await expect(menu).toBeVisible();
    await menu.press("Escape");
    await page.clock.runFor(500);
    await expect(menu).toHaveCount(0);

    await plants.press("Enter");
    const drawer = page.getByRole("dialog", { name: "Edit task" });
    const title = drawer.getByRole("textbox", { name: "Title" });
    await title.fill("Water the basil");
    await advance(idleMs + 1_000);
    await expect(page).toHaveURL(tasks);
    await expect(title).toHaveValue("Water the basil");

    await drawer.getByRole("button", { name: "Delete task" }).press("Enter");
    const confirmation = page.getByRole("alertdialog", { name: "Delete task?" });
    await expect(confirmation).toBeVisible();
    await advance(idleMs + 1_000);
    await expect(page).toHaveURL(tasks);
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole("button", { name: "Cancel" }).press("Enter");
    await page.clock.runFor(500);

    const heldSave = Promise.withResolvers<void>();
    await page.route("**/api/tasks/plants", async (route) => {
      if (route.request().method() === "PUT") await heldSave.promise;
      await route.continue();
    });

    let deadlinesWhileHeld: number;

    try {
      await drawer.getByRole("button", { name: "Save task" }).press("Enter");
      await expect(drawer.getByRole("button", { name: "Save task" })).toBeDisabled();
      await expect(drawer.getByRole("status").filter({ hasText: "Saving…" })).toBeVisible();
      await expect(page.locator("[data-idle-zone]")).toHaveCount(0);
      await advance(idleMs + 1_000);
      await expect(page).toHaveURL(tasks);
      await expect(title).toHaveValue("Water the basil");
      deadlinesWhileHeld = await readIdleDeadlines(page);
    } finally {
      heldSave.resolve();
    }

    const basil = page.getByRole("button", { name: "Water the basil", exact: true });

    await expect(basil).toBeVisible();
    await expect
      .poll(async () => {
        await page.clock.runFor(100);

        return drawer.count();
      })
      .toBe(0);
    await page.clock.runFor(500);
    await expect(basil).toBeFocused();
    await expect.poll(() => readIdleDeadlines(page)).toBeGreaterThan(deadlinesWhileHeld);
    await advance(idleMs - 1_000);
    await expect(page).toHaveURL(tasks);
    await page.clock.runFor(2_000);
    await expect(page).toHaveURL(`${emptyHousehold}/today${search}`);
  });

  test("returns to Today from a routine picker and rearms after a routine write", async ({
    page,
    emptyHousehold,
  }) => {
    const advance = settledClock(page);
    await trackIdleDeadlines(page);
    await enable(page, emptyHousehold);
    const tasks = `${emptyHousehold}/tasks${search}`;
    const today = `${emptyHousehold}/today${search}`;
    const routineTab = page.getByRole("tab", { name: "My routine" });
    const routine = page.getByRole("tabpanel", { name: "My routine" });
    const idleZone = page.locator("[data-idle-zone]");

    await openPage(page, "Tasks");
    await routineTab.press("Enter");
    await expect(routine.getByRole("heading", { name: "Whose routine?" })).toBeVisible();
    await expect(idleZone).toBeVisible();
    await expect.poll(() => readIdleDeadlines(page)).toBeGreaterThan(0);
    await advance(idleMs + 1_000);
    await expect(page).toHaveURL(today);

    await openPage(page, "Tasks");
    await routineTab.press("Enter");
    await routine.getByRole("button", { name: "Ada", exact: true }).press("Enter");
    const mark = routine.getByRole("button", { name: "Mark done: Water the plants", exact: true });
    await expect(mark).toBeEnabled();

    const heldCompletion = Promise.withResolvers<void>();
    const completionUrl = /\/api\/task-completions(?:\?|$)/u;
    await page.route(completionUrl, async (route) => {
      await heldCompletion.promise;
      await route.continue();
    });

    let deadlinesWhileHeld: number;

    try {
      await Promise.all([page.waitForRequest(completionUrl), mark.press("Enter")]);
      await expect(routine.getByText("Saving your step…")).toBeVisible();
      await expect(page.locator('[data-task-board][aria-busy="true"]')).toBeVisible();
      await expect(idleZone).toHaveCount(0);
      await page.clock.runFor(1_000);
      await expect(page).toHaveURL(tasks);
      await expect(routine.getByText("Saving your step…")).toBeVisible();
      deadlinesWhileHeld = await readIdleDeadlines(page);
    } finally {
      heldCompletion.resolve();
    }

    await expect(
      routine.getByRole("button", { name: "Undo Water the plants (Anytime)" }),
    ).toBeEnabled();
    await expect(idleZone).toBeVisible();
    await expect.poll(() => readIdleDeadlines(page)).toBeGreaterThan(deadlinesWhileHeld);
    await advance(idleMs - 1_000);
    await expect(page).toHaveURL(tasks);
    await page.clock.runFor(2_000);
    await expect(page).toHaveURL(today);
  });

  test("waits for a completion write after the task menu closes @tablet", async ({
    page,
    emptyHousehold,
  }) => {
    const advance = settledClock(page);
    await trackIdleDeadlines(page);
    await enable(page, emptyHousehold);
    const tasks = `${emptyHousehold}/tasks${search}`;
    await openPage(page, "Tasks");
    await expect(page).toHaveURL(tasks);

    const heldCompletion = Promise.withResolvers<void>();
    await page.route(/\/api\/task-completions(?:\?|$)/u, async (route) => {
      await heldCompletion.promise;
      await route.continue();
    });

    const actions = page.getByRole("button", { name: "Actions for Water the plants for Ada" });
    const idleZone = page.locator("[data-idle-zone]");

    let deadlinesWhileHeld: number;

    try {
      await actions.press("Enter");
      await page.getByRole("menuitem", { name: "Skip" }).press("Enter");
      const toggle = page.getByRole("checkbox", { name: "Mark Water the plants done for Ada" });
      await expect(toggle).toBeDisabled();
      await page.clock.runFor(500);
      await expect(page.getByRole("menuitem", { name: "Skip" })).toHaveCount(0);
      await advance(3_000);
      await expect(page).toHaveURL(tasks);
      await expect(idleZone).toHaveCount(0);
      deadlinesWhileHeld = await readIdleDeadlines(page);
    } finally {
      heldCompletion.resolve();
    }

    await expect(actions).toBeEnabled();
    await expect(page.getByText("Skipped", { exact: true })).toBeVisible();
    await test.step("Wait for the restarted idle deadline", async () => {
      await expect(idleZone).toBeVisible();
      await expect.poll(() => readIdleDeadlines(page)).toBeGreaterThan(deadlinesWhileHeld);
    });
    await advance(idleMs - 1_000);
    await expect(page).toHaveURL(tasks);
    await page.clock.runFor(2_000);
    await expect(page).toHaveURL(`${emptyHousehold}/today${search}`);
  });
});

test.describe("Calendar settings", () => {
  test("sets up a provisioned ICS feed and retries with the same choices @fixed-app", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });

    const robin = { id: "robin", name: "Robin", colour: "#27634c" };
    expect((await request.post(`${emptyHousehold}/api/members`, { data: robin })).status()).toBe(
      201,
    );

    const alias = { id: "a8a8ebc0-9c9f-46c4-8ca4-c2a3c834023a", label: "School timetable" };
    const aliasUrl = `${emptyHousehold}/api/ics-feed-aliases`;
    let catalog: Array<typeof alias> = [];
    const payload = { ownerId: robin.id, timeZone: "Europe/Paris" };

    const calendar: typeof StoredCalendar.Type = {
      value: {
        id: "school",
        name: "School timetable",
        colour: "#808080",
        timeZone: payload.timeZone,
      },
      source: "ics",
      ownerId: payload.ownerId,
      version: "1",
      sync: {
        enabled: true,
        pollIntervalSeconds: 300,
        lastSyncAt: null,
        lastError: null,
        nextAttemptAt: null,
      },
    };

    let submitted = 0;
    await page.route(aliasUrl, (route) => route.fulfill({ json: catalog }));
    await page.route(`${aliasUrl}/${alias.id}/subscription`, async (route) => {
      expect(route.request().method()).toBe("PUT");
      expect(route.request().postDataJSON()).toEqual(payload);
      submitted += 1;

      if (submitted === 1) {
        await route.abort();
      } else {
        await route.fulfill({ json: calendar });
      }
    });
    await page.route(`${emptyHousehold}/api/calendars`, (route) =>
      route.fulfill({ json: submitted < 2 ? [] : [calendar] }),
    );

    const loadedEmpty = page.waitForResponse(aliasUrl);
    await page.goto(`${emptyHousehold}/settings`);
    await loadedEmpty;
    const calendars = page.getByRole("region", { name: "Calendars" });
    const add = calendars.getByRole("button", { name: "Add ICS subscription" });
    await expect(add).toHaveCount(0);

    catalog = [alias];
    await page.reload();
    await expect(add).toBeEnabled();
    await add.press("Enter");
    const setup = calendars.getByRole("form", { name: "Add ICS subscription" });
    const feed = setup.getByRole("combobox", { name: "Feed" });
    const owner = setup.getByRole("combobox", { name: "Owner" });
    const zone = setup.getByRole("combobox", { name: "Time zone" });
    const subscribe = setup.getByRole("button", { name: "Subscribe", exact: true });
    await expect(feed).toBeFocused();
    await expect(setup.getByRole("textbox")).toHaveCount(0);
    await expect(zone).toHaveText(
      await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone),
    );
    await expect(subscribe).toBeDisabled();
    await pick(feed, alias.label);
    await expect(subscribe).toBeDisabled();
    await pick(owner, robin.name);
    await pick(zone, payload.timeZone);
    expect((await subscribe.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expectNoPageOverflow(page);

    await subscribe.tap();
    await expect(setup.getByRole("alert")).toContainText("Couldn’t confirm the subscription.");
    await expect(feed).toHaveText(alias.label);
    await expect(owner).toBeDisabled();
    await expect(zone).toHaveText(payload.timeZone);
    await setup.getByRole("button", { name: "Retry subscription" }).press("Enter");

    const feedback = calendars.getByText("Subscription added.");
    await expect(feedback).toBeFocused();
    await expect(calendars.getByText("Europe/Paris · Robin")).toBeVisible();
    await expect(
      calendars.getByRole("button", { name: "Refresh now for School timetable" }),
    ).toBeEnabled();
    await expect(
      calendars.getByRole("button", { name: "Change owner for School timetable" }),
    ).toBeEnabled();
    expect(submitted).toBe(2);
    await expectNoPageOverflow(page);
  });

  test("creates a calendar and changes or removes its owner", async ({
    page,
    request,
    emptyHousehold,
  }, testInfo) => {
    const density = testInfo.project.name.includes("wall") ? "?density=wall" : "";
    await page.goto(`${emptyHousehold}/settings${density}`);
    await addMember(page, "Robin", "Forest");
    await addMember(page, "Kit", "Clay");

    const calendars = page.getByRole("region", { name: "Calendars" });
    const add = calendars.getByRole("button", { name: "Add calendar" });
    await expect(add).toBeEnabled();
    await add.press("Enter");
    const name = calendars.getByRole("textbox", { name: "Calendar name" });
    const zone = calendars.getByRole("combobox", { name: "Time zone" });
    const owner = calendars.getByRole("combobox", { name: "Owner" });
    await expect(name).toBeFocused();
    await expect(zone).toHaveText(
      await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone),
    );
    await expect(owner).toHaveText("No owner");
    await name.fill("Family plans");
    await calendars.getByRole("radio", { name: "Ocean" }).tap();
    await pick(zone, "Europe/Paris");
    await pick(owner, "Robin");

    const create = calendars.getByRole("button", { name: "Create calendar" });
    const bounds = await create.boundingBox();
    expect(bounds?.height).toBeGreaterThanOrEqual(density ? 56 : 44);
    await expectNoPageOverflow(page);

    const created = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/calendars") && response.request().method() === "POST",
    );

    await create.tap();
    const response = await created;
    expect(response.status()).toBe(201);

    const calendar = await response.json();
    expect(calendar).toMatchObject({
      source: "local",
      value: { name: "Family plans", colour: "#3979a8", timeZone: "Europe/Paris" },
    });
    expect(calendar.ownerId).not.toBeNull();

    const edit = calendars.getByRole("button", { name: "Change owner for Family plans" });
    const save = calendars.getByRole("button", { name: "Save owner" });
    const row = calendars.getByRole("listitem").filter({ hasText: "Family plans" });
    await expect(row.getByText("Europe/Paris · Robin")).toBeVisible();
    await edit.tap();
    await expect(owner).toBeFocused();
    await pick(owner, "Kit");
    await save.press("Enter");
    await expect(row.getByText("Europe/Paris · Kit")).toBeVisible();
    await expect(edit).toBeFocused();
    await edit.tap();
    await pick(owner, "No owner");
    await save.tap();
    await expect(row.getByText("Europe/Paris · No owner")).toBeVisible();

    const saved = await request.get(`${emptyHousehold}/api/calendars/${calendar.value.id}`);
    expect(saved.ok()).toBe(true);
    expect(await saved.json()).toMatchObject({ value: calendar.value, ownerId: null });
    await expectNoPageOverflow(page);
  });

  test("keeps the draft after a version conflict and reviews the current owner", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const membersUrl = `${emptyHousehold}/api/members`;
    const robin = { id: "robin", name: "Robin", colour: "#27634c" };
    const kit = { id: "kit", name: "Kit", colour: "#ba5c46" };

    for (const data of [robin, kit]) {
      expect((await request.post(membersUrl, { data })).status()).toBe(201);
    }

    const calendarsUrl = `${emptyHousehold}/api/calendars`;
    const calendarUrl = `${calendarsUrl}/family`;
    const value = { id: "family", name: "Family plans", colour: "#27634c", timeZone: "UTC" };
    const data = { value, source: "local", ownerId: null };
    const created = await request.post(calendarsUrl, { data });
    expect(created.status()).toBe(201);

    const original = await created.json();
    await page.goto(`${emptyHousehold}/settings`);
    const calendars = page.getByRole("region", { name: "Calendars" });
    await calendars.getByRole("button", { name: "Change owner for Family plans" }).tap();
    const owner = calendars.getByRole("combobox", { name: "Owner" });
    const save = calendars.getByRole("button", { name: "Save owner" });
    await pick(owner, "Robin");

    const renamed = { ...value, name: "Shared plans", colour: "#3979a8", timeZone: "Europe/Paris" };
    await page.route(
      calendarUrl,
      async (route) => {
        const changed = await request.put(calendarUrl, {
          data: { ...data, value: renamed, ownerId: kit.id, version: original.version },
        });

        expect(changed.ok()).toBe(true);
        await route.continue();
      },
      { times: 1 },
    );

    const conflicted = page.waitForResponse(
      (response) => response.url() === calendarUrl && response.request().method() === "PUT",
    );

    await save.tap();
    expect((await conflicted).status()).toBe(409);
    await expect(
      calendars.getByRole("alert").filter({ hasText: "Current owner: Kit" }),
    ).toBeVisible();
    await expect(owner).toHaveText("Robin");
    await expect(save).toBeDisabled();
    await calendars.getByRole("button", { name: "Keep my selection on this version" }).tap();
    await expect(owner).toHaveText("Robin");
    await save.tap();
    await expect(calendars.getByText("Europe/Paris · Robin")).toBeVisible();

    const saved = await request.get(calendarUrl);
    expect(saved.ok()).toBe(true);
    expect(await saved.json()).toMatchObject({ value: renamed, ownerId: robin.id });
  });

  test("retries an unconfirmed creation without creating a duplicate", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const calendarsUrl = `${emptyHousehold}/api/calendars`;
    await page.goto(`${emptyHousehold}/settings`);
    const calendars = page.getByRole("region", { name: "Calendars" });
    await expect(calendars.getByText("Your household has no calendars yet.")).toBeVisible();
    await calendars.getByRole("button", { name: "Add calendar" }).tap();

    const name = calendars.getByRole("textbox", { name: "Calendar name" });
    const create = calendars.getByRole("button", { name: "Create calendar" });
    await name.fill("Holidays");
    await pick(calendars.getByRole("combobox", { name: "Time zone" }), "UTC");

    let dropped = false;

    await page.route(calendarsUrl, async (route) => {
      if (route.request().method() !== "POST" || dropped) {
        await route.continue();

        return;
      }

      dropped = true;

      const saved = await route.fetch();
      expect(saved.status()).toBe(201);
      await route.abort();
    });
    await create.tap();
    await expect(
      calendars.getByRole("alert").filter({ hasText: "Couldn’t confirm the save." }),
    ).toBeVisible();
    await expect(name).toHaveValue("Holidays");
    await expect(calendars.getByRole("combobox", { name: "Time zone" })).toHaveText("UTC");
    await create.tap();
    await expect(calendars.getByText("Calendar created.")).toBeVisible();

    const saved = await request.get(calendarsUrl);
    expect(saved.ok()).toBe(true);
    expect(await saved.json()).toMatchObject([
      { value: { name: "Holidays", timeZone: "UTC" }, source: "local", ownerId: null },
    ]);
  });
});

test.describe("ICS calendar settings", () => {
  test.use({ allowLocalCalendarFeed: true });

  test("recovers a subscribed calendar and reviews its latest version before saving the owner", async ({
    page,
    context,
    request,
    emptyHousehold,
  }) => {
    const path = "/synthetic-feed-token/feed.ics";
    let snapshot = { etag: '"first"', title: "School assembly" };
    let failing = false;
    let fetches = 0;

    const feed = createHttpServer((incoming, response) => {
      if (incoming.url !== path) {
        response.writeHead(404).end();

        return;
      }

      fetches++;

      if (failing) {
        response.writeHead(503).end(`Synthetic diagnostic from ${path}`);

        return;
      }

      if (incoming.headers["if-none-match"] === snapshot.etag) {
        response.writeHead(304).end();

        return;
      }

      response
        .writeHead(200, { "Content-Type": "text/calendar", Etag: snapshot.etag })
        .end(ics(vevent("assembly", snapshot.title)));
    }).listen(0, "127.0.0.1");

    await once(feed, "listening");
    const address = feed.address();

    if (address === null || Predicate.isString(address)) throw new Error("Expected a TCP address");

    const other = await context.newPage();

    try {
      const api = `${emptyHousehold}/api`;
      const calendarUrl = `${api}/calendars/school`;

      const getCalendar = async () =>
        Schema.decodeUnknownSync(StoredCalendar)(await (await request.get(calendarUrl)).json());

      const member = { id: "ada", name: "Ada", colour: "#27634c" };
      expect((await request.post(`${api}/members`, { data: member })).status()).toBe(201);

      const created = await request.post(`${api}/calendars`, {
        data: {
          source: "ics",
          value: { id: "school", name: "School", timeZone: "UTC", colour: "#27634c" },
          ownerId: null,
          url: `http://127.0.0.1:${address.port}${path}`,
          enabled: false,
          pollIntervalSeconds: 600,
        },
      });

      expect(created.status()).toBe(201);
      expect(await created.text()).not.toContain(path);
      const events = `${calendarUrl}/events`;
      const original = await (await request.get(events)).json();

      const viewport = page.viewportSize();

      if (viewport !== null && viewport.width < 500)
        await page.setViewportSize({ ...viewport, width: 320 });
      const settings = `${emptyHousehold}/settings`;

      const live = (view: Page) =>
        view.waitForResponse((response) => response.url() === `${api}/changes` && response.ok());

      await Promise.all([live(page), live(other), page.goto(settings), other.goto(settings)]);
      const calendars = page.getByRole("region", { name: "Calendars" });
      const observed = other.getByRole("region", { name: "Calendars" });
      const refresh = calendars.getByRole("button", { name: "Refresh now for School" });
      const edit = calendars.getByRole("button", { name: "Change owner for School" });
      const owner = calendars.getByRole("combobox", { name: "Owner" });
      const save = calendars.getByRole("button", { name: "Save owner" });
      await expect(observed.getByText("Last successful sync")).toBeVisible();
      await expect(calendars.getByText("Sync paused")).toBeVisible();
      await expect(calendars.getByText("Read-only events")).toBeVisible();

      for (const control of [refresh, edit]) {
        expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }

      await expectNoPageOverflow(page);

      failing = true;
      await refresh.press("Enter");
      await expect(
        calendars.getByRole("status").filter({ hasText: "Saved events are still available" }),
      ).toBeVisible();
      await expect(refresh).toBeFocused();
      await expect(observed.getByText("Sync needs attention")).toBeVisible();
      expect(await (await request.get(events)).json()).toEqual(original);

      failing = false;
      await refresh.tap();
      await expect(calendars.getByText("Refresh complete.")).toBeVisible();
      await expect(observed.getByText("Sync needs attention")).toHaveCount(0);
      expect(await (await request.get(events)).json()).toEqual(original);

      await edit.tap();
      await expect(owner).toBeFocused();
      await pick(owner, "Ada");

      snapshot = { etag: '"updated"', title: "Updated school assembly" };
      await observed.getByRole("button", { name: "Refresh now for School" }).tap();
      await expect(
        calendars.getByRole("alert").filter({ hasText: "This calendar changed" }),
      ).toBeVisible();
      await expect(owner).toHaveText("Ada");
      await expect(save).toBeDisabled();
      await calendars
        .getByRole("button", { name: "Keep my selection on this version" })
        .press("Enter");
      await expect(owner).toBeFocused();
      const beforeOwner = fetches;

      const saving = page.waitForRequest(
        (request) => request.url() === calendarUrl && request.method() === "PUT",
      );

      await save.press("Enter");
      expect((await saving).postDataJSON()).toEqual({
        value: { id: "school", name: "School", timeZone: "UTC", colour: "#27634c" },
        source: "ics",
        ownerId: "ada",
        version: expect.any(String),
      });
      await expect(observed.getByText("UTC · Ada")).toBeVisible();
      await expect(edit).toBeFocused();
      expect(fetches).toBe(beforeOwner);
      expect(await getCalendar()).toMatchObject({
        ownerId: "ada",
        source: "ics",
        sync: { enabled: false, pollIntervalSeconds: 600, nextAttemptAt: null, lastError: null },
      });
      expect(await (await request.get(events)).json()).toMatchObject([
        { value: { event: { title: "Updated school assembly" } } },
      ]);
      await expect(calendars).not.toContainText("synthetic-feed-token");
      await expect(page).toHaveURL(settings);
      await expectNoPageOverflow(page);
    } finally {
      await other.close();
      await new Promise<void>((resolve) => feed.close(() => resolve()));
    }
  });
});

test.describe("Local event editor", () => {
  test.use({ timezoneId: "America/Los_Angeles", locale: "en-US" });

  const timeZone = "America/Los_Angeles";
  const date = "2026-12-12";

  const url = (origin: string, view = "agenda") =>
    `${origin}/calendar?date=${date}&calendarView=${view}`;

  const eventPath = (origin: string) => `${origin}/api/calendars/family/events`;

  async function localCalendar(request: APIRequestContext, origin: string) {
    const calendar = await request.post(`${origin}/api/calendars`, {
      data: {
        source: "local",
        ownerId: null,
        value: { id: "family", name: "Family", colour: "#27634c", timeZone },
      },
    });

    expect(calendar.status()).toBe(201);

    return Schema.decodeUnknownSync(StoredCalendar)(await calendar.json());
  }

  async function seedEvent(request: APIRequestContext, origin: string, series: typeof Series.Type) {
    const response = await request.post(eventPath(origin), { data: series });
    expect(response.status()).toBe(201);

    return Schema.decodeUnknownSync(StoredEvent)(await response.json());
  }

  const occurrence = (page: Page, title: string) =>
    page.getByRole("button", { name: new RegExp(`(?:^|, )${title}(?:, |$)`, "u") });

  async function openEdit(page: Page, title: string) {
    await occurrence(page, title).click();
    const details = page.getByRole("dialog", { name: title, exact: true });
    await details.getByRole("button", { name: "Edit event" }).click();

    const editor = page.getByRole("dialog", { name: "Edit event" });
    await expect(editor).toBeVisible();
    await settledSheet(editor);
    await expect(details).toHaveCount(0);

    return editor;
  }

  test("creates a timed event and edits it from the Calendar views @fixed-app", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await localCalendar(request, emptyHousehold);
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto(url(emptyHousehold));
    const add = page.getByRole("button", { name: "Add event" });
    await expect(add).toBeEnabled();
    await add.press("Enter");

    const editor = page.getByRole("dialog", { name: "Add event" });
    await settledSheet(editor);
    await expect(editor.getByRole("combobox", { name: "Calendar" })).toHaveText("Family");
    await expect(editor.getByRole("textbox", { name: "Start date" })).toHaveValue(shown(date));
    await expect(editor.getByText(`Time zone: ${timeZone}`)).toBeVisible();
    await editor.getByRole("textbox", { name: "Title" }).fill("Pottery class");
    await pickTime(editor.getByRole("button", { name: /^Start time/u }), "10:00 AM");
    await pickTime(editor.getByRole("button", { name: /^End time/u }), "10:45 AM");
    await editor.getByRole("button", { name: "Save event" }).click();
    await expect(editor).toHaveCount(0);
    await expect(page).toHaveURL(url(emptyHousehold));
    await expect(page.getByRole("button", { name: /Pottery class/ })).toBeVisible();

    let title = "Pottery class";

    for (const [view, newTitle] of [
      ["Day", "Clay workshop"],
      ["Week", "Pottery workshop"],
      ["Month", "Family ceramics"],
    ] as const) {
      if (view === "Month") await page.setViewportSize({ width: 1440, height: 900 });
      const option = page.getByRole("radio", { name: view, exact: true });
      await option.click();
      await expect(option).toBeChecked();
      const edit = await openEdit(page, title);
      await expect(edit.getByRole("button", { name: /^Start time/u })).toHaveText("10:00 AM");
      await edit.getByRole("textbox", { name: "Title" }).fill(newTitle);
      await edit.getByRole("button", { name: "Save event" }).click();
      await expect(edit).toHaveCount(0);
      await expect(occurrence(page, newTitle)).toBeVisible();
      title = newTitle;
    }

    const response = await request.get(eventPath(emptyHousehold));
    expect(response.ok()).toBe(true);
    const items = Schema.decodeUnknownSync(Schema.Array(StoredEvent))(await response.json());
    expect(items).toHaveLength(1);
    expect(items[0]?.value).toMatchObject({
      event: {
        title,
        start: ZonedValue.make({ value: `${date}T10:00:00`, timeZone }),
        end: ZonedValue.make({ value: `${date}T10:45:00`, timeZone }),
      },
      overrides: [],
    });
  });

  async function refreshWhileEditing(
    page: Page,
    request: APIRequestContext,
    emptyHousehold: string,
    uid: string,
    title: string,
  ) {
    const edit = page.getByRole("button", { name: "Edit event" });
    await expect(edit).toBeEnabled();
    await edit.focus();
    const held = Promise.withResolvers<void>();
    await page.route(`${eventPath(emptyHousehold)}/${uid}`, async (route) => {
      await held.promise;
      await route.continue();
    });

    try {
      await seedEvent(request, emptyHousehold, {
        event: {
          uid: "outing",
          calendarId: "family",
          title: "Outing",
          start: DateValue.make({ value: date }),
        },
        overrides: [],
      });
      await expect(edit).toBeDisabled();
      await expect(edit).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog", { name: title })).toBeVisible();
    } finally {
      held.resolve();
    }

    await expect(edit).toBeEnabled();
    await expect(edit).toBeFocused();

    return edit;
  }

  test("keeps Edit focused while refreshing the stored event", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await localCalendar(request, emptyHousehold);
    const start = DateValue.make({ value: date });
    await seedEvent(request, emptyHousehold, {
      event: { uid: "market", calendarId: "family", title: "Market", start },
      overrides: [],
    });
    await page.goto(url(emptyHousehold));
    await page.getByRole("button", { name: /Market/ }).click();
    await refreshWhileEditing(page, request, emptyHousehold, "market", "Market");
  });

  test("returns focus to Add event when a saved edit moves out of Week", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await localCalendar(request, emptyHousehold);
    await seedEvent(request, emptyHousehold, {
      event: {
        uid: "lunch",
        calendarId: "family",
        title: "Lunch",
        start: ZonedValue.make({ value: `${date}T12:00:00`, timeZone }),
        end: ZonedValue.make({ value: `${date}T13:00:00`, timeZone }),
      },
      overrides: [],
    });
    await page.goto(url(emptyHousehold, "week"));
    const editor = await openEdit(page, "Lunch");
    await editor.getByRole("textbox", { name: "End date" }).fill(shown("2026-12-19"));
    await editor.getByRole("textbox", { name: "Start date" }).fill(shown("2026-12-19"));
    await editor.getByRole("button", { name: "Save event" }).press("Enter");
    await expect(editor).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Lunch/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add event" })).toBeFocused();
  });

  test("creates and updates all-day events using inclusive dates in the drawer @fixed-app", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await localCalendar(request, emptyHousehold);
    await page.setViewportSize({ width: 375, height: 720 });
    await page.goto(url(emptyHousehold));
    const add = page.getByRole("button", { name: "Add event" });
    await expect(add).toBeEnabled();
    await add.press("Enter");
    const editor = page.getByRole("dialog", { name: "Add event" });
    await settledSheet(editor);
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(add).toBeFocused();

    await add.tap();
    await settledSheet(editor);
    await editor.getByRole("textbox", { name: "Title" }).fill("School break");
    await editor.getByRole("checkbox", { name: "All day" }).check();
    await editor.getByRole("textbox", { name: "Last day" }).fill("12/11/2026");
    await editor.getByRole("button", { name: "Save event" }).click();
    await expect(editor.getByRole("alert")).toHaveText(
      "The last day must be on or after the start date.",
    );
    await editor.getByRole("textbox", { name: "Last day" }).fill(shown(date));
    await editor.getByRole("button", { name: "Save event" }).click();
    await expect(editor).toHaveCount(0);

    const edit = await openEdit(page, "School break");
    await expect(edit.getByRole("checkbox", { name: "All day" })).toBeChecked();
    await expect(edit.getByRole("textbox", { name: "Last day" })).toHaveValue(shown(date));
    await edit.getByRole("textbox", { name: "Last day" }).fill("12/13/2026");
    await edit.getByRole("button", { name: "Save event" }).click();
    await expect(edit).toHaveCount(0);

    const response = await request.get(eventPath(emptyHousehold));
    expect(response.ok()).toBe(true);
    const items = Schema.decodeUnknownSync(Schema.Array(StoredEvent))(await response.json());
    expect(items).toHaveLength(1);
    expect(items[0]?.value.event).toMatchObject({
      start: DateValue.make({ value: date }),
      end: DateValue.make({ value: "2026-12-14" }),
    });
    await page.goto(url(emptyHousehold).replace(date, "2026-12-14"));
    await expect(page.getByText("No events scheduled.")).toBeVisible();
  });

  test("creates one weekly series with the same local start time across daylight saving", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await localCalendar(request, emptyHousehold);
    const calendarPage = url(emptyHousehold).replace(date, "2026-03-01");
    await page.goto(calendarPage);
    await page.getByRole("button", { name: "Add event" }).click();

    const editor = page.getByRole("dialog", { name: "Add event" });
    await settledSheet(editor);
    await editor.getByRole("textbox", { name: "Title" }).fill("Swimming lesson");
    await pick(editor.getByRole("combobox", { name: "Repeat", exact: true }), "Weekly on Sunday");
    await editor.getByRole("button", { name: "Save event" }).click();
    await expect(editor).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Swimming lesson/ })).toBeVisible();

    const events = await request.get(eventPath(emptyHousehold));
    expect(events.ok()).toBe(true);
    const items = Schema.decodeUnknownSync(Schema.Array(StoredEvent))(await events.json());
    expect(items.map(({ value }) => value)).toEqual([
      {
        event: {
          uid: expect.stringMatching(/^fridgedoor-/u),
          calendarId: "family",
          title: "Swimming lesson",
          start: ZonedValue.make({ value: "2026-03-01T09:00:00", timeZone }),
          end: ZonedValue.make({ value: "2026-03-01T10:00:00", timeZone }),
          rrule: { freq: "WEEKLY" },
        },
        overrides: [],
      },
    ]);

    const occurrences = await request.get(`${emptyHousehold}/api/occurrences`, {
      params: { from: "2026-03-01T00:00:00Z", to: "2026-03-09T00:00:00Z", timeZone },
    });

    expect(occurrences.ok()).toBe(true);
    expect(
      Schema.decodeUnknownSync(Schema.Array(Occurrence))(await occurrences.json()),
    ).toMatchObject([
      { startInstant: "2026-03-01T17:00:00Z" },
      { startInstant: "2026-03-08T16:00:00Z" },
    ]);
    await page.goto(calendarPage.replace("2026-03-01", "2026-03-08"));
    await expect(page.getByRole("button", { name: /Swimming lesson/ })).toBeVisible();
  });

  test("keeps a draft open when another device moves the event out of the current view", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await localCalendar(request, emptyHousehold);

    const original = await seedEvent(request, emptyHousehold, {
      event: {
        uid: "supper",
        calendarId: "family",
        title: "Soup night",
        start: DateValue.make({ value: date }),
        description: "Bring a bowl",
      },
      overrides: [],
    });

    await page.goto(url(emptyHousehold));
    const editor = await openEdit(page, "Soup night");
    const title = editor.getByRole("textbox", { name: "Title" });
    await title.fill("My unsaved plan");

    const refreshed = page.waitForResponse(
      (response) => response.url().includes("/api/occurrences?") && response.ok(),
    );

    const eventUrl = `${eventPath(emptyHousehold)}/supper`;

    const remote = {
      ...original.value.event,
      title: "Remote plan",
      start: DateValue.make({ value: "2026-12-13" }),
    };

    const update = await request.put(eventUrl, {
      data: { ...original, value: { ...original.value, event: remote } },
    });

    expect(update.ok()).toBe(true);
    await refreshed;

    await expect(title).toHaveValue("My unsaved plan");
    await editor.getByRole("button", { name: "Save event" }).click();
    await expect(editor.getByRole("alert")).toContainText("This event changed on another device.");
    await expect(title).toHaveValue("My unsaved plan");
    await expect(editor.getByRole("button", { name: "Save event" })).toBeDisabled();
    const current = await request.get(eventUrl);
    expect(Schema.decodeUnknownSync(StoredEvent)(await current.json()).value.event).toEqual(remote);
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(editor).toHaveCount(0);
    await expect(page.getByText("No events scheduled.")).toBeVisible();
  });

  test("edits a previously moved occurrence in place by its original recurrence ID", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await localCalendar(request, emptyHousehold);
    const uid = "fridgedoor-11112222-1234-4abc-9abc-123456789abc";
    const at = (value: string) => ZonedValue.make({ value, timeZone });

    const original = await seedEvent(request, emptyHousehold, {
      event: {
        uid,
        calendarId: "family",
        title: "Weekly lesson",
        start: at("2026-12-04T09:00:00"),
        end: at("2026-12-04T10:00:00"),
        rrule: { freq: "WEEKLY" },
      },
      overrides: [],
    });

    const recurrenceId = at("2026-12-11T09:00:00");
    const editUrl = `${eventPath(emptyHousehold)}/${uid}/edit`;
    const movedStart = at("2026-12-12T11:00:00");

    const moved = await request.post(editUrl, {
      data: {
        version: original.version,
        timeZone,
        edit: { scope: "this", recurrenceId, patch: { title: "Makeup lesson", start: movedStart } },
      },
    });

    expect(moved.ok()).toBe(true);
    const [versioned] = Schema.decodeUnknownSync(Schema.Array(StoredEvent))(await moved.json());
    expect(versioned).toBeDefined();

    await page.goto(url(emptyHousehold));
    const editor = await openEdit(page, "Makeup lesson");
    const scope = editor.getByRole("combobox", { name: "Apply changes to", exact: true });
    const save = editor.getByRole("button", { name: "Save event" });
    await expect(scope).toHaveText("Choose which events to edit");
    await expect(save).toBeDisabled();
    await pick(scope, "This event");
    await expect(editor.getByRole("textbox", { name: "Start date" })).toHaveValue(shown(date));
    await expect(editor.getByRole("button", { name: /^Start time/u })).toHaveText("11:00 AM");
    await expect(editor.getByRole("combobox", { name: "Repeat", exact: true })).toHaveCount(0);
    await editor.getByRole("textbox", { name: "Title" }).fill("Rescheduled lesson");

    const saved = page.waitForResponse(
      (response) => response.url() === editUrl && response.request().method() === "POST",
    );

    await save.click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).toEqual({
      version: versioned?.version,
      timeZone,
      edit: { scope: "this", recurrenceId, patch: { title: "Rescheduled lesson" } },
    });
    expect(await response.json()).toMatchObject([
      {
        value: {
          event: original.value.event,
          overrides: [
            {
              recurrenceId,
              cancelled: false,
              patch: { title: "Rescheduled lesson", start: movedStart },
            },
          ],
        },
      },
    ]);
    await expect(editor).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Rescheduled lesson/ })).toBeVisible();
  });

  test("keeps series edits guarded during refresh and restores focus after a title-only split", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await localCalendar(request, emptyHousehold);
    const uid = "fridgedoor-77774444-1234-4abc-9abc-123456789abc";
    const first = "2026-12-05";
    await seedEvent(request, emptyHousehold, {
      event: {
        uid,
        calendarId: "family",
        title: "Concert",
        start: DateValue.make({ value: first }),
        rrule: { freq: "WEEKLY" },
      },
      overrides: [],
    });
    await page.goto(url(emptyHousehold));
    await page.getByRole("button", { name: /Concert/ }).click();
    const edit = await refreshWhileEditing(page, request, emptyHousehold, uid, "Concert");
    await edit.press("Enter");
    const editor = page.getByRole("dialog", { name: "Edit event" });
    await settledSheet(editor);
    await pick(editor.getByRole("combobox", { name: "Apply changes to" }), "This and following");
    await expect(editor.getByText(/Earlier occurrences become read-only/)).toBeVisible();
    await editor.getByRole("textbox", { name: "Title" }).fill("Jazz concert");
    await editor.getByRole("button", { name: "Save event" }).press("Enter");
    await expect(editor).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Jazz concert/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add event" })).toBeFocused();
    const next = await openEdit(page, "Jazz concert");
    await pick(next.getByRole("combobox", { name: "Apply changes to" }), "This and following");
    await expect(next.getByText(/Earlier occurrences become read-only/)).toHaveCount(0);
    await next.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.goto(url(emptyHousehold).replace(date, first));
    const readEarlier = page.waitForResponse(`${eventPath(emptyHousehold)}/${uid}`);
    await page.getByRole("button", { name: /Concert/ }).click();
    expect((await readEarlier).ok()).toBe(true);
    const earlier = page.getByRole("dialog", { name: "Concert" });
    await expect(earlier).toBeVisible();
    await expect(earlier.getByRole("button", { name: "Edit event" })).toHaveCount(0);
  });

  test("splits at the original slot and keeps earlier, moved and cancelled exceptions", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await localCalendar(request, emptyHousehold);
    const uid = "fridgedoor-33334444-1234-4abc-9abc-123456789abc";
    const day = (value: string) => DateValue.make({ value });
    const first = day("2026-12-05");
    const split = day(date);
    const prior = { recurrenceId: first, cancelled: false, patch: { start: day("2026-12-15") } };

    const moved = {
      recurrenceId: split,
      cancelled: false,
      patch: { title: "Moved gathering", start: day("2026-12-13") },
    };

    const cancelled = { recurrenceId: day("2026-12-19"), cancelled: true };

    const original = await seedEvent(request, emptyHousehold, {
      event: {
        uid,
        calendarId: "family",
        title: "Neighborhood gathering",
        start: first,
        rrule: { freq: "WEEKLY" },
      },
      overrides: [prior, moved, cancelled],
    });

    const editUrl = `${eventPath(emptyHousehold)}/${uid}/edit`;

    await page.goto(url(emptyHousehold).replace(date, "2026-12-13"));
    const editor = await openEdit(page, "Moved gathering");
    const scope = editor.getByRole("combobox", { name: "Apply changes to", exact: true });
    await pick(scope, "This and following");
    await expect(editor.getByRole("textbox", { name: "Start date" })).toHaveValue(shown(date));
    await expect(editor.getByRole("textbox", { name: "Title" })).toHaveValue(
      "Neighborhood gathering",
    );
    await editor.getByRole("textbox", { name: "Title" }).fill("Winter gathering");

    const saved = page.waitForResponse(
      (response) => response.url() === editUrl && response.request().method() === "POST",
    );

    await editor.getByRole("button", { name: "Save event" }).click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    const splitPayload = response.request().postDataJSON();

    const {
      edit: { newUid },
    } = Schema.decodeUnknownSync(Schema.Struct({ edit: Schema.Struct({ newUid: Schema.String }) }))(
      splitPayload,
    );

    expect(splitPayload).toEqual({
      version: original.version,
      timeZone,
      edit: {
        scope: "following",
        recurrenceId: split,
        patch: { title: "Winter gathering" },
        newUid: expect.stringMatching(/^fridgedoor-/u),
      },
    });
    expect(newUid).not.toBe(uid);
    expect(await response.json()).toMatchObject([
      {
        value: {
          event: { uid, start: first, rrule: { freq: "WEEKLY", until: day("2026-12-11") } },
          overrides: [prior],
        },
      },
      {
        value: {
          event: {
            uid: newUid,
            start: split,
            title: "Winter gathering",
            rrule: { freq: "WEEKLY" },
          },
          overrides: [moved, cancelled],
        },
      },
    ]);
    await expect(editor).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Moved gathering/ })).toBeVisible();
    await page.goto(url(emptyHousehold).replace(date, "2026-12-19"));
    await expect(page.getByText("No events scheduled.")).toBeVisible();
    await page.goto(url(emptyHousehold).replace(date, "2026-12-26"));
    await expect(page.getByRole("button", { name: /Winter gathering/ })).toBeVisible();
  });

  test("edits all occurrences from the master and refetches when a preset changes", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await localCalendar(request, emptyHousehold);
    const uid = "fridgedoor-55556666-1234-4abc-9abc-123456789abc";
    const start = DateValue.make({ value: "2026-12-05" });

    const original = await seedEvent(request, emptyHousehold, {
      event: {
        uid,
        calendarId: "family",
        title: "Market weekend",
        start,
        end: DateValue.make({ value: "2026-12-07" }),
        rrule: { freq: "WEEKLY" },
      },
      overrides: [],
    });

    await page.goto(url(emptyHousehold));
    const editor = await openEdit(page, "Market weekend");
    await pick(
      editor.getByRole("combobox", { name: "Apply changes to", exact: true }),
      "All events",
    );
    await expect(editor.getByRole("textbox", { name: "Start date" })).toHaveValue("12/05/2026");
    await expect(editor.getByRole("textbox", { name: "Last day" })).toHaveValue("12/06/2026");
    await editor.getByRole("textbox", { name: "Last day" }).fill("12/07/2026");
    await pick(editor.getByRole("combobox", { name: "Repeat", exact: true }), "Monthly on day 5");
    await editor.getByRole("textbox", { name: "Title" }).fill("Monthly market");
    const editUrl = `${eventPath(emptyHousehold)}/${uid}/edit`;

    const saved = page.waitForResponse(
      (response) => response.url() === editUrl && response.request().method() === "POST",
    );

    await editor.getByRole("button", { name: "Save event" }).click();
    const response = await saved;
    expect(response.ok()).toBe(true);

    const change = {
      title: "Monthly market",
      end: DateValue.make({ value: "2026-12-08" }),
      rrule: { freq: "MONTHLY" },
    };

    expect(response.request().postDataJSON()).toEqual({
      version: original.version,
      timeZone,
      edit: { scope: "all", patch: change },
    });
    expect(await response.json()).toMatchObject([
      {
        value: { event: { ...original.value.event, ...change }, overrides: [] },
      },
    ]);
    await expect(editor).toHaveCount(0);
    await expect(page.getByText("No events scheduled.")).toBeVisible();
    await page.goto(url(emptyHousehold).replace(date, "2026-12-05"));
    await expect(page.getByRole("button", { name: /Monthly market/ })).toBeVisible();
  });

  test("keeps imported and unsupported series read-only in Calendar and leaves Today read-only", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    await localCalendar(request, emptyHousehold);
    const start = DateValue.make({ value: date });
    const importedSeriesUid = "fridgedoor-abcd1234-1234-4abc-9abc-123456789abc";
    const detachedSeriesUid = "fridgedoor-abcd5678-1234-4abc-9abc-123456789abc";
    const advancedUid = "fridgedoor-abcd0000-1234-4abc-9abc-123456789abc";
    await seedEvent(request, emptyHousehold, {
      event: {
        uid: "repeats",
        calendarId: "family",
        title: "Repeating swim",
        start,
        rrule: { freq: "WEEKLY" },
      },
      overrides: [],
    });
    await seedEvent(request, emptyHousehold, {
      event: {
        uid: advancedUid,
        calendarId: "family",
        title: "Counted series",
        start,
        rrule: { freq: "DAILY", count: 3 },
      },
      overrides: [],
    });
    await seedEvent(request, emptyHousehold, {
      event: {
        uid: detachedSeriesUid,
        calendarId: "family",
        title: "Local series with an imported exception",
        start,
        rrule: { freq: "WEEKLY" },
      },
      overrides: [],
    });
    await seedEvent(request, emptyHousehold, {
      event: {
        uid: "exclusions",
        calendarId: "family",
        title: "Event with exclusions",
        start,
        exdates: [DateValue.make({ value: "2026-12-19" })],
      },
      overrides: [],
    });
    await seedEvent(request, emptyHousehold, {
      event: { uid: "local", calendarId: "family", title: "Local book club", start },
      overrides: [],
    });
    const calendarUrl = `${emptyHousehold}/api/calendars/family`;

    const calendar = Schema.decodeUnknownSync(StoredCalendar)(
      await (await request.get(calendarUrl)).json(),
    );

    const imported = await request.post(`${calendarUrl}/import?version=${calendar.version}`, {
      headers: { "content-type": "text/calendar" },
      data: [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Test//EN",
        "BEGIN:VEVENT",
        "UID:imported",
        "DTSTART;VALUE=DATE:20261212",
        "SUMMARY:Imported fair",
        "END:VEVENT",
        "BEGIN:VEVENT",
        `UID:${importedSeriesUid}`,
        "DTSTAMP:20261211T090000Z",
        "DTSTART;VALUE=DATE:20261212",
        "RRULE:FREQ=WEEKLY",
        "SUMMARY:Imported repeating market",
        "END:VEVENT",
        "BEGIN:VEVENT",
        `UID:${detachedSeriesUid}`,
        "RECURRENCE-ID;VALUE=DATE:20261219",
        "DTSTART;VALUE=DATE:20261220",
        "SUMMARY:Imported exception",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:detached",
        "RECURRENCE-ID;VALUE=DATE:20261212",
        "DTSTART;VALUE=DATE:20261212",
        "SUMMARY:Detached instance",
        "END:VEVENT",
        "END:VCALENDAR",
        "",
      ].join("\r\n"),
    });

    expect(imported.ok()).toBe(true);

    await page.goto(url(emptyHousehold));
    await expect(page.getByRole("button", { name: "Add event" })).toBeEnabled();

    for (const [title, uid] of [
      ["Repeating swim", "repeats"],
      ["Counted series", advancedUid],
      ["Local series with an imported exception", detachedSeriesUid],
      ["Event with exclusions", "exclusions"],
      ["Imported fair", "imported"],
      ["Imported repeating market", importedSeriesUid],
      ["Detached instance", "detached"],
    ] as const) {
      const fetched = page.waitForResponse(
        (response) => response.url() === `${eventPath(emptyHousehold)}/${uid}` && response.ok(),
      );

      await page.getByRole("button", { name: new RegExp(title, "u") }).click();
      const details = page.getByRole("dialog", { name: title });
      await expect(details).toBeVisible();
      await fetched;
      await expect(details.getByRole("button", { name: "Edit event" })).toHaveCount(0);
      await details.getByRole("button", { name: "Close" }).click();
    }

    await page.clock.setFixedTime(new Date("2026-12-12T18:00:00Z"));
    await page.goto(`${emptyHousehold}/today`);
    await expect(page.getByRole("button", { name: "Add event" })).toHaveCount(0);
    await page.getByRole("button", { name: /Local book club/ }).click();
    const details = page.getByRole("dialog", { name: "Local book club" });
    await expect(details).toBeVisible();
    await expect(details.getByRole("button", { name: "Edit event" })).toHaveCount(0);
  });

  test("protects a wall draft and restarts the idle interval after dismissal", async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const advance = settledClock(page);
    const time = Date.parse("2026-12-12T18:00:00Z");
    await page.clock.install({ time });
    await page.clock.pauseAt(time + 1_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await trackIdleDeadlines(page);
    await localCalendar(request, emptyHousehold);
    await page.goto(`${emptyHousehold}/settings?density=wall`);
    const preference = page.getByRole("switch", { name: "Return to Today when idle" });
    await expect(preference).toBeEnabled();
    await preference.press("Space");
    await expect(preference).toHaveAttribute("aria-checked", "true");
    await expect(preference).toBeEnabled();

    const calendar = `${url(emptyHousehold)}&density=wall`;
    await page.goto(calendar);
    const add = page.getByRole("button", { name: "Add event" });
    await expect(add).toBeEnabled();
    await add.press("Enter");
    const editor = page.getByRole("dialog", { name: "Add event" });
    const title = editor.getByRole("textbox", { name: "Title" });
    await title.fill("Pottery class");
    await expect(page.locator("[data-idle-zone]")).toHaveCount(0);
    await advance(121_000);
    await expect(page).toHaveURL(calendar);
    await expect(editor).toBeVisible();
    await expect(title).toHaveValue("Pottery class");

    const deadlinesWhileOpen = await readIdleDeadlines(page);
    await editor.getByRole("button", { name: "Cancel", exact: true }).press("Enter");
    await page.clock.runFor(500);
    await expect(editor).toHaveCount(0);
    await expect(add).toBeFocused();
    await expect.poll(() => readIdleDeadlines(page)).toBeGreaterThan(deadlinesWhileOpen);
    await advance(119_000);
    await expect(page).toHaveURL(calendar);
    await page.clock.runFor(2_000);
    await expect(page).toHaveURL(`${emptyHousehold}/today?density=wall`);
  });
});
