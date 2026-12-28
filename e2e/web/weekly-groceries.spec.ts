import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { Schema } from "effect";
import { DinnerDay } from "../../packages/domain/src/dinners.ts";
import { SharedListDetail } from "../../packages/domain/src/lists.ts";
import { failReadsUntilNextClick } from "../support/failed-reads.ts";
import { test } from "../support/isolated-household.ts";

const monday = "2026-12-14";

const thursday = "2026-12-17";

const groceriesId = "groceries";

const readList = Schema.decodeUnknownSync(SharedListDetail);

const readDinner = Schema.decodeUnknownSync(DinnerDay);

const launch = (page: Page) =>
  page.getByRole("button", { name: "Groceries for this week", exact: true });

const dialog = (page: Page) => page.getByRole("dialog", { name: /weekly groceries/i });

/** The content under the dialog's title. The dialog's own box around it scrolls. */
const scroller = (page: Page) =>
  dialog(page).getByRole("region", { name: "Review details" }).locator("..");

/** A line's two boxes are named "Add" and "In pantry", inside a group named for the line. */
const lineBox = (review: Locator, choice: "Add" | "In pantry", line: RegExp) =>
  review.getByRole("group", { name: line }).getByRole("checkbox", { name: choice, exact: true });

async function chooseList(review: Locator, name: string) {
  const page = review.page();
  await review.getByRole("combobox", { name: "Destination list" }).click();
  const option = page.getByRole("option", { name });
  await expect(option).toBeVisible();
  const box = await option.boundingBox();

  if (box === null) throw new Error("The list option has no box");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test.use({ locale: "en-US", timezoneId: "America/Los_Angeles" });

async function pressEnabled(control: Locator) {
  await expect(control).toBeEnabled();
  await control.press("Enter");
}

async function expectNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  for (const area of [dialog(page), scroller(page)]) {
    expect(await area.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  }
}

async function seed(
  request: APIRequestContext,
  origin: string,
  extraIngredients: readonly string[] = [],
) {
  const listUrl = `${origin}/api/lists/${groceriesId}`;
  await expect(
    await request.post(`${origin}/api/lists`, { data: { id: groceriesId, name: "Groceries" } }),
  ).toBeOK();

  await expect(
    await request.post(`${origin}/api/meals`, {
      data: {
        id: "tacos",
        name: "Bean tacos",
        ingredients: ["2 limes", "2 limes", "1 can beans", ...extraIngredients],
      },
    }),
  ).toBeOK();

  for (const date of [monday, thursday]) {
    await expect(
      await request.put(`${origin}/api/dinners/${date}`, {
        data: { version: null, dinner: { kind: "meal", mealId: "tacos" } },
      }),
    ).toBeOK();
  }

  for (const id of ["active-a", "active-b"]) {
    await expect(
      await request.post(`${listUrl}/items`, { data: { id, text: "2 limes" } }),
    ).toBeOK();
  }

  return listUrl;
}

test("reviews repeated weekly lines at 320px and commits only approved sources", async ({
  browserName,
  page,
  request,
  emptyHousehold,
}) => {
  const listUrl = await seed(request, emptyHousehold);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1_000);
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto(`${emptyHousehold}/meals?date=${thursday}`);

  await pressEnabled(launch(page));
  const review = dialog(page);
  await expect(
    review.getByRole("heading", { name: "Weekly groceries", exact: true }),
  ).toBeFocused();
  await chooseList(review, "Groceries");
  const days = review.getByRole("region", { name: "Seven dinners" });

  await expect(days.getByRole("listitem")).toHaveCount(7);
  await expect(days.getByText("No dinner planned")).toHaveCount(5);
  await expect(review.getByText("4 lines · 2 on list")).toBeVisible();
  await lineBox(review, "In pantry", /^2 limes, .*December 14.*Line 1$/).press("Space");
  await lineBox(review, "Add", /^2 limes, .*December 14.*Line 2$/).press("Space");
  await lineBox(review, "Add", /^2 limes, .*December 17.*Line 1$/).press("Space");
  await expectNoHorizontalOverflow(page);
  const selection = review.getByRole("button", { name: "Review selection" });
  const add = review.getByRole("button", { name: "Add 2 items" });
  const release = Promise.withResolvers<void>();
  let commits = 0;

  page.on("request", (request) => {
    if (request.url().endsWith("/api/dinner-groceries/commit")) commits++;
  });
  await page.route("**/api/dinner-groceries/review", async (route) => {
    if (route.request().postDataJSON().pantryExcludedIds.length > 0) await release.promise;

    await route.continue();
  });

  await pressEnabled(selection);
  await expect(selection).toBeDisabled();
  await expect(selection).toBeFocused();
  const input = browserName === "chromium" ? await page.context().newCDPSession(page) : null;

  const point = await selection.evaluate((element) => {
    const bounds = element.getBoundingClientRect();

    return { x: bounds.right - 18, y: bounds.top + bounds.height / 2 };
  });

  try {
    if (input) {
      await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    } else {
      await page.keyboard.down("Space");
    }

    release.resolve();
    await expect(add).toBeFocused();
    await page.clock.fastForward(650);

    if (input) {
      expect(
        await add.evaluate(
          (element, { x, y }) => element.contains(document.elementFromPoint(x, y)),
          point,
        ),
      ).toBe(true);
      await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await page.keyboard.down("Space");
      await page.keyboard.up("Space");
    }
  } finally {
    release.resolve();
    await input?.detach();
  }

  await expect(review.getByRole("heading", { name: "Add to Groceries" })).toBeVisible();
  await expect(review.getByText("2 lines to add · 1 in pantry")).toBeVisible();
  expect(readList(await (await request.get(listUrl)).json()).items).toHaveLength(2);

  expect(commits).toBe(0);
  await pressEnabled(add);
  await expect(review.getByRole("status")).toHaveText("2 items added to Groceries.");
  expect(commits).toBe(1);
  await page.clock.resume();
  await pressEnabled(review.getByRole("button", { name: "Done" }));
  await expect(launch(page)).toBeFocused();
  expect(readList(await (await request.get(listUrl)).json()).items.map(({ text }) => text)).toEqual(
    ["2 limes", "2 limes", "2 limes", "2 limes"],
  );
});

test("keeps live recovery within reach partway down a short 320px review", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const listUrl = await seed(
    request,
    emptyHousehold,
    Array.from({ length: 16 }, (_, index) => `Ingredient ${index + 1}: ${"long".repeat(30)}`),
  );

  const marketUrl = `${emptyHousehold}/api/lists/market`;
  await expect(
    await request.post(`${emptyHousehold}/api/lists`, {
      data: { id: "market", name: "Saturday market and neighborhood produce cooperative" },
    }),
  ).toBeOK();

  const reviewUrl = `${emptyHousehold}/api/dinner-groceries/review`;
  let failRead = false;
  await page.route(reviewUrl, (route) =>
    failRead ? route.fulfill({ status: 503 }) : route.continue(),
  );
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`${emptyHousehold}/meals?date=${monday}&density=wall`);
  await pressEnabled(launch(page));

  const review = dialog(page);
  const body = scroller(page);
  const destination = review.getByRole("combobox", { name: "Destination list" });
  const submit = review.getByRole("button", { name: "Review selection" });
  const reason = review.getByRole("alert");
  const retry = review.getByRole("button", { name: "Try again to load weekly groceries" });
  const latest = review.getByRole("button", { name: "Load latest review" });
  const choose = review.getByRole("button", { name: "Choose another list" });
  const addLime = lineBox(review, "Add", /^2 limes, .*December 14.*Line 1$/);

  const pantry = lineBox(review, "In pantry", /^2 limes, .*December 14.*Line 2$/);

  const addBeans = lineBox(review, "Add", /^1 can beans, .*December 14/);

  await chooseList(review, "Groceries");
  await page.setViewportSize({ width: 320, height: 740 });
  const larger = await page.addStyleTag({ content: "html { font-size: 24px !important }" });

  await destination.click({ trial: true });
  await pressEnabled(review.getByRole("button", { name: "Add all without matches" }));
  await pressEnabled(submit);
  await expect(review.getByRole("button", { name: /^Add \d+ items$/ })).toBeFocused();
  await expect(review.getByRole("heading", { name: "Add to Groceries" })).toBeInViewport({
    ratio: 1,
  });
  await pressEnabled(review.getByRole("button", { name: "Back to ingredients" }));
  await pressEnabled(review.getByRole("button", { name: "Clear selection" }));
  await larger.evaluate((element) => {
    element.parentNode?.removeChild(element);
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await addLime.check();
  await pantry.check();
  await addBeans.check();
  await expect(submit).toBeEnabled();
  await body.evaluate((element) => element.scrollTo(0, 750));
  const offset = await body.evaluate((element) => element.scrollTop);
  expect(offset).toBeGreaterThan(0);

  const unrelatedRead = page.waitForResponse((response) => response.url() === reviewUrl);
  await expect(
    await request.post(`${marketUrl}/items`, { data: { id: "apples", text: "Apples" } }),
  ).toBeOK();
  await unrelatedRead;
  await expect(submit).toBeEnabled();
  expect(await body.evaluate((element) => element.scrollTop)).toBe(offset);

  failRead = true;
  await expect(
    await request.post(`${marketUrl}/items`, { data: { id: "pears", text: "Pears" } }),
  ).toBeOK();
  await expect(reason).toHaveText(/Couldn’t check/);
  await expect(reason).toBeInViewport({ ratio: 1 });
  await expect(retry).toBeInViewport({ ratio: 1 });
  await expect(retry).toHaveCSS("min-height", "56px");
  await expect(addLime).toBeChecked();
  await expect(pantry).toBeChecked();
  expect(await body.evaluate((element) => element.scrollTop)).toBe(offset);

  await failReadsUntilNextClick(page, "/api/dinner-groceries/review");
  failRead = false;
  await pressEnabled(retry);
  await expect(reason).toHaveCount(0);
  await expect(submit).toBeEnabled();
  await expect(submit).toBeFocused();

  await expect(
    await request.post(`${listUrl}/items`, { data: { id: "active-c", text: "2 limes" } }),
  ).toBeOK();
  await expect(reason).toHaveText(/destination changed/);
  await expect(reason).toBeInViewport({ ratio: 1 });
  await expect(latest).toBeInViewport({ ratio: 1 });
  await expectNoHorizontalOverflow(page);
  await expect(review.getByText("4 lines · 2 on list")).toBeAttached();

  failRead = true;
  await expect(
    await request.post(`${marketUrl}/items`, { data: { id: "plums", text: "Plums" } }),
  ).toBeOK();
  await expect(retry).toBeEnabled();
  await expect(reason).toHaveText(/destination changed/);
  await failReadsUntilNextClick(page, "/api/dinner-groceries/review");
  failRead = false;
  await pressEnabled(retry);
  await pressEnabled(latest);
  await expect(review.getByText("4 lines · 3 on list")).toBeAttached();
  await expect(addLime).not.toBeChecked();
  await expect(pantry).toBeChecked();
  await expect(addBeans).toBeChecked();

  await body.evaluate((element) => element.scrollTo(0, 750));
  const dinnerUrl = `${emptyHousehold}/api/dinners/${thursday}`;
  const dinner = readDinner(await (await request.get(dinnerUrl)).json());
  await expect(
    await request.put(dinnerUrl, { data: { version: dinner.version, dinner: null } }),
  ).toBeOK();
  await expect(reason).toHaveText(/dinner plan or destination changed/);
  await expect(reason).toBeInViewport({ ratio: 1 });
  await expect(latest).toBeInViewport({ ratio: 1 });
  await expect(review.getByText("4 lines · 3 on list")).toBeAttached();

  failRead = true;
  const { version, items } = readList(await (await request.get(listUrl)).json());

  for (const item of items) {
    await expect(
      await request.delete(`${listUrl}/items/${item.id}`, { params: { version: item.version } }),
    ).toBeOK();
  }

  await expect(await request.delete(listUrl, { params: { version } })).toBeOK();
  await expect(reason).toHaveText(/list is no longer available/);
  await expect(reason).toBeInViewport({ ratio: 1 });
  await expect(choose).toBeInViewport({ ratio: 1 });
  await expect(pantry).toBeChecked();
  await expect(destination).toHaveText("Groceries");
  await pressEnabled(choose);
  await expect(destination).toBeFocused();
  failRead = false;
  await chooseList(review, "Saturday market and neighborhood produce cooperative");
  await expect(
    review.getByRole("heading", { name: "2 limes", exact: true }).locator(".."),
  ).toContainText("2 lines · 0 on list");
  await expect(reason).toHaveCount(0);
  await expect(pantry).toBeChecked();
  await expect(addBeans).not.toBeChecked();
  await expect(submit).toBeDisabled();
  await expectNoHorizontalOverflow(page);
});

test("keeps keyboard focus and recovery in the footer when a selection check fails", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const listUrl = await seed(request, emptyHousehold);
  const preparing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let failPreparation = true;
  await page.route(`${emptyHousehold}/api/dinner-groceries/review`, async (route) => {
    const { pantryExcludedIds } = route.request().postDataJSON();

    if (failPreparation && pantryExcludedIds.length > 0) {
      preparing.resolve();
      await release.promise;
      await route.fulfill({ status: 503 });
    } else {
      await route.continue();
    }
  });

  await page.setViewportSize({ width: 320, height: 360 });
  await page.goto(`${emptyHousehold}/meals?date=${monday}&density=wall`);
  await pressEnabled(launch(page));

  const review = dialog(page);
  const close = review.getByRole("button", { name: "Close", exact: true });
  const selection = review.getByRole("button", { name: "Review selection" });
  const retry = review.getByRole("button", { name: "Try again to review the selection" });
  const add = lineBox(review, "Add", /^2 limes, .*December 14.*Line 1$/);

  const pantry = lineBox(review, "In pantry", /^2 limes, .*December 14.*Line 2$/);

  await chooseList(review, "Groceries");
  await add.press("Space");
  await pantry.press("Space");
  await page.keyboard.press("Escape");
  const question = page.getByRole("alertdialog", { name: "Discard your changes?" });
  await question.getByRole("button", { name: "Keep editing" }).press("Enter");
  await expect(pantry).toBeFocused();
  await expect(pantry).toBeChecked();
  await expect(add).toBeChecked();

  await pressEnabled(selection);
  await preparing.promise;

  try {
    await expect(selection).toBeDisabled();
    await expect(selection).toBeFocused();
    await expect(close).toBeDisabled();
    await page.keyboard.press("Shift+Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(review).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(selection).toBeFocused();
  } finally {
    release.resolve();
  }

  await expect(review.getByRole("alert")).toHaveText(/Couldn’t check your selection/);
  await expect(retry).toBeEnabled();
  await expect(retry).toBeFocused();
  await expect(retry).toBeInViewport({ ratio: 1 });
  await expectNoHorizontalOverflow(page);
  await expect(add).toBeChecked();
  await expect(pantry).toBeChecked();

  failPreparation = false;
  await pressEnabled(retry);
  await expect(review.getByRole("button", { name: "Add 1 item" })).toBeFocused();
  const back = review.getByRole("button", { name: "Back to ingredients" });
  await back.focus();
  await expect(
    await request.post(`${listUrl}/items`, { data: { id: "active-c", text: "2 limes" } }),
  ).toBeOK();
  await expect(review.getByRole("alert")).toHaveText(/destination changed/);
  await expect(back).toBeFocused();
  await expect(review.getByRole("button", { name: "Load latest review" })).toBeInViewport({
    ratio: 1,
  });
  await expectNoHorizontalOverflow(page);
});

test("rechecks a fresh press after the confirmation footer recovers or re-enables", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const listUrl = await seed(request, emptyHousehold);
  const reviewUrl = `${emptyHousehold}/api/dinner-groceries/review`;
  let commits = 0;

  page.on("request", (request) => {
    if (request.url().endsWith("/api/dinner-groceries/commit")) commits++;
  });

  const peerChange = async (id: string) => {
    await expect(
      await request.post(`${emptyHousehold}/api/lists`, { data: { id, name: id } }),
    ).toBeOK();
  };

  await page.emulateMedia({ reducedMotion: "reduce" });
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1_000);
  await page.setViewportSize({ width: 320, height: 420 });
  await page.goto(`${emptyHousehold}/meals?date=${monday}`);
  await pressEnabled(launch(page));
  const review = dialog(page);
  const add = review.getByRole("button", { name: "Add 2 items" });
  await chooseList(review, "Groceries");
  await pressEnabled(review.getByRole("button", { name: "Add all without matches" }));
  await pressEnabled(review.getByRole("button", { name: "Review selection" }));
  await expect(add).toBeFocused();

  const hold = async () => {
    const release = Promise.withResolvers<void>();
    await page.route(
      reviewUrl,
      async (route) => {
        await release.promise;
        await route.continue();
      },
      { times: 1 },
    );

    return release.resolve;
  };

  await page.clock.fastForward(650);
  const resume = await hold();
  await peerChange("other");

  try {
    await expect(add).toBeDisabled();
    await page.keyboard.down("Space");
  } finally {
    resume();
  }

  await expect(add).toBeEnabled();
  await page.keyboard.up("Space");
  await expect(add).toBeFocused();
  expect(commits).toBe(0);

  await page.route(reviewUrl, (route) => route.fulfill({ status: 503 }), { times: 1 });
  await peerChange("another");
  const reload = review.getByRole("button", { name: "Try again to load weekly groceries" });
  await expect(reload).toBeFocused();

  const point = await reload.evaluate((button) => {
    const box = button.getBoundingClientRect();

    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });

  await pressEnabled(reload);
  await expect(add).toBeFocused();
  expect(
    await add.evaluate(
      (button, { x, y }) => button.contains(document.elementFromPoint(x, y)),
      point,
    ),
  ).toBe(true);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.clock.fastForward(650);
  await page.mouse.up();
  await expect(review.getByText("Review the selected lines, then press Add again.")).toBeVisible();
  expect(commits).toBe(0);
  expect(readList(await (await request.get(listUrl)).json()).items).toHaveLength(2);
  await add.press("Space");
  await expect(review.getByRole("status")).toHaveText("2 items added to Groceries.");
  expect(commits).toBe(1);
});

test("retries the exact weekly request after a lost receipt and a peer plan change", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const listUrl = await seed(request, emptyHousehold);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1_000);
  await page.goto(`${emptyHousehold}/meals?date=${monday}&density=wall`);
  await launch(page).click();

  const review = dialog(page);
  await chooseList(review, "Groceries");
  await review.getByRole("button", { name: "Add all without matches" }).click();
  await review.getByRole("button", { name: "Review selection" }).click();

  const requests: (string | null)[] = [];
  await page.route(`**/api/dinner-groceries/commit`, async (route) => {
    requests.push(route.request().postData());

    if (requests.length > 2) {
      await route.continue();

      return;
    }

    if (requests.length === 1) await expect(await route.fetch()).toBeOK();
    await route.abort();
  });

  await pressEnabled(review.getByRole("button", { name: "Add 2 items" }));
  await expect(review.getByRole("alert")).toHaveText(/Couldn’t confirm/);
  expect(readList(await (await request.get(listUrl)).json()).items).toHaveLength(4);
  const retry = review.getByRole("button", { name: "Retry add" });
  await retry.click();
  await expect(review.getByRole("alert")).toHaveText(/No further action taken/);
  await review.getByRole("button", { name: "Close without confirming" }).click();
  await expect(retry).toBeVisible();
  expect(requests).toHaveLength(1);
  await page.keyboard.press("Escape");
  const question = page.getByRole("alertdialog", { name: "Discard your changes?" });
  await expect(question).toContainText("This may already be saved.");
  await question.getByRole("button", { name: "Keep editing" }).press("Enter");
  await page.clock.runFor(500);
  await expect(question).toBeHidden();
  await expect(review).toBeVisible();
  expect(requests).toHaveLength(1);

  const dinnerUrl = `${emptyHousehold}/api/dinners/${monday}`;
  const { version } = readDinner(await (await request.get(dinnerUrl)).json());
  await expect(await request.put(dinnerUrl, { data: { version, dinner: null } })).toBeOK();
  await pressEnabled(retry);
  await expect(review.getByRole("alert")).toHaveText(/Couldn’t confirm/);
  await retry.click();
  await expect(review.getByRole("alert")).toHaveText(/No further action taken/);
  expect(requests).toHaveLength(2);
  await pressEnabled(retry);
  await expect(review.getByRole("status")).toHaveText("2 items added to Groceries.");
  const done = review.getByRole("button", { name: "Done" });
  await done.click();
  await expect(review.getByRole("status")).toHaveText("2 items added to Groceries.");
  await page.clock.fastForward(650);
  await done.click();
  await page.clock.runFor(500);
  await expect(review).toBeHidden();
  expect(requests).toEqual([requests[0], requests[0], requests[0]]);
  expect(readList(await (await request.get(listUrl)).json()).items).toHaveLength(4);
});
