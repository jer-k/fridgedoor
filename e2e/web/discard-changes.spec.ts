import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { devices, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { test } from "../support/isolated-household.ts";
import { settledSheet } from "../support/settled-sheet.ts";

async function addTask(request: APIRequestContext, origin: string) {
  const id = randomUUID();
  const title = `Water plants ${id.slice(0, 8)}`;

  const response = await request.post(`${origin}/api/tasks`, {
    data: {
      id,
      title,
      // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Send the public API wire format.
      schedule: { _tag: "Once" },
      assignees: [],
      completion: "any",
      partsOfDay: [],
      position: 0,
    },
  });

  expect(response.ok()).toBe(true);

  return { id, title };
}

async function openBoard(page: Page, origin: string, project: string) {
  const density = project.includes("wall") ? "&density=wall" : "";

  await page.goto(`${origin}/tasks?view=by-person${density}`);
}

async function openTask(page: Page, title: string) {
  await page.getByRole("button", { name: title, exact: true }).tap();
  const sheet = page.getByRole("dialog", { name: "Edit task" });
  await settledSheet(sheet);
  await expect(sheet.getByRole("textbox", { name: "Title" })).toBeFocused();

  return sheet;
}

function asked(page: Page) {
  const question = page.getByRole("alertdialog", { name: "Discard your changes?" });

  return {
    question,
    keep: question.getByRole("button", { name: "Keep editing" }),
    discard: question.getByRole("button", { name: "Discard" }),
  };
}

async function measure(target: Locator) {
  const box = await target.boundingBox();

  if (box === null) throw new Error("The element isn't drawn");

  return box;
}

/** Whether the sheet sits beside the page, so it is swiped to the right and not down. */
async function beside(page: Page, sheet: Locator) {
  return (await measure(sheet)).width < (page.viewportSize()?.width ?? 0) - 1;
}

/**
 * Drags the sheet toward its edge, from its padding above the heading or from a
 * point in its content. Chromium drags a finger and WebKit a mouse.
 */
async function swipe(page: Page, sheet: Locator, browserName: string, from?: Locator) {
  const box = await measure(sheet);
  const side = await beside(page, sheet);
  const content = from === undefined ? undefined : await measure(from);

  const start =
    content === undefined
      ? { x: box.x + 8, y: box.y + 8 }
      : { x: content.x + content.width + 20, y: content.y + content.height / 2 };

  const distance = (side ? box.width : box.height) * 0.6;

  const point = (step: number) => ({
    x: start.x + (side ? (distance * step) / 10 : 0),
    y: start.y + (side ? 0 : (distance * step) / 10),
  });

  if (browserName === "webkit") {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();

    for (let step = 1; step <= 10; step++) await page.mouse.move(point(step).x, point(step).y);
    await page.mouse.up();

    return;
  }

  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(0)] });

  for (let step = 1; step <= 10; step++) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [point(step)],
    });
  }

  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
}

async function tapOutside(page: Page, sheet: Locator) {
  const viewport = page.viewportSize() ?? { width: 0, height: 0 };

  if (await beside(page, sheet)) await page.touchscreen.tap(20, viewport.height / 2);
  else await page.touchscreen.tap(viewport.width / 2, 20);
}

const ways = {
  Escape: (page: Page) => page.keyboard.press("Escape"),
  "the X": (_: Page, sheet: Locator) =>
    sheet.getByRole("button", { name: "Close", exact: true }).tap(),
  "a tap outside": tapOutside,
  "a swipe": swipe,
};

test("a task asks before losing a change, however it closes, and Cancel never asks @phone @tablet @landscape", async ({
  page,
  request,
  browserName,
  emptyHousehold,
}, testInfo) => {
  const { title } = await addTask(request, emptyHousehold);
  const { question, keep, discard } = asked(page);
  await openBoard(page, emptyHousehold, testInfo.project.name);
  const card = page.getByRole("button", { name: title, exact: true });

  for (const [way, close] of Object.entries(ways)) {
    await test.step(way, async () => {
      let sheet = await openTask(page, title);
      await close(page, sheet, browserName);
      await expect(sheet).toHaveCount(0);
      await expect(question).toHaveCount(0);

      sheet = await openTask(page, title);
      const field = sheet.getByRole("textbox", { name: "Title" });
      await field.fill(`${title} and herbs`);
      const lower = sheet.getByRole("combobox", { name: "Time of day" });
      await lower.focus();
      await settledSheet(sheet);
      const before = await measure(lower);

      await close(page, sheet, browserName);
      await expect(keep).toBeFocused();
      await keep.tap();
      await expect(question).toHaveCount(0);
      await expect(lower).toBeFocused();
      await expect(field).toHaveValue(`${title} and herbs`);
      await expect.poll(() => measure(lower)).toEqual(before);

      await close(page, sheet, browserName);
      await discard.tap();
      await expect(sheet).toHaveCount(0);
      await expect(card).toBeVisible();
    });
  }

  const sheet = await openTask(page, title);
  await sheet.getByRole("textbox", { name: "Title" }).fill("Another title");
  await sheet.getByRole("button", { name: "Cancel" }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(card).toBeVisible();
});

test("the question stays over the task while everything under it holds still", async ({
  page,
  request,
  browserName,
  emptyHousehold,
}, testInfo) => {
  const { title } = await addTask(request, emptyHousehold);
  const { question, keep } = asked(page);
  await openBoard(page, emptyHousehold, testInfo.project.name);
  const sheet = await openTask(page, title);
  const field = sheet.getByRole("textbox", { name: "Title" });
  await field.fill(`${title} and herbs`);
  const before = await measure(field);
  const starts = [undefined, sheet.getByText("Icon", { exact: true })];

  for (const from of browserName === "webkit" ? starts.slice(0, 1) : starts) {
    await swipe(page, sheet, browserName, from);
    await expect(question).toBeVisible();
    await expect.poll(() => measure(field)).toEqual(before);
    await keep.tap();
    await expect(question).toHaveCount(0);
    await expect(field).toBeFocused();
  }

  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  await settledSheet(question);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(`${title} and herbs`);
});

test("a task ignores closing while it saves, and asks again after a failed save", async ({
  page,
  request,
  browserName,
  emptyHousehold,
}, testInfo) => {
  const { id, title } = await addTask(request, emptyHousehold);
  const { question } = asked(page);
  const held = Promise.withResolvers<void>();

  await page.route(`**/api/tasks/${id}`, async (route) => {
    await held.promise;
    await route.fulfill({ status: 503 });
  });

  await openBoard(page, emptyHousehold, testInfo.project.name);
  const sheet = await openTask(page, title);
  await sheet.getByRole("textbox", { name: "Title" }).fill(`${title} and herbs`);
  const save = sheet.getByRole("button", { name: "Save task" });
  await save.tap();
  await expect(sheet.getByRole("button", { name: "Cancel" })).toBeDisabled();

  for (const close of Object.values(ways)) {
    await close(page, sheet, browserName);
    await settledSheet(sheet);
    await expect(question).toHaveCount(0);
  }

  held.resolve();
  await expect(save).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(question).toBeVisible();
});

test("a delete on another device leaves the question up, then shows what happened", async ({
  page,
  request,
  emptyHousehold,
}, testInfo) => {
  const { id, title } = await addTask(request, emptyHousehold);
  const { question, keep } = asked(page);
  await openBoard(page, emptyHousehold, testInfo.project.name);
  const sheet = await openTask(page, title);
  await sheet.getByRole("textbox", { name: "Title" }).fill(`${title} and herbs`);
  await page.keyboard.press("Escape");
  await expect(question).toBeVisible();

  const stored = await request.get(`${emptyHousehold}/api/tasks`);
  const [task]: Array<{ version: string }> = await stored.json();

  const removed = await request.delete(
    `${emptyHousehold}/api/tasks/${id}?version=${encodeURIComponent(task?.version ?? "")}`,
  );

  expect(removed.ok()).toBe(true);
  const gone = page.getByText("This task was deleted on another device.");
  await expect(gone).toBeAttached();
  await expect(question).toBeVisible();
  await keep.tap();
  await expect(gone).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(question).toHaveCount(0);
});

test("the view dialog asks before losing a change", async ({
  page,
  request,
  emptyHousehold,
}, testInfo) => {
  await addTask(request, emptyHousehold);
  const { question, keep, discard } = asked(page);
  await openBoard(page, emptyHousehold, testInfo.project.name);
  const dialog = page.getByRole("dialog", { name: "Add view" });

  const open = async () => {
    await page.getByRole("button", { name: /^Board view:/ }).tap();
    await page.getByRole("menuitem", { name: "Add view" }).tap();
    await settledSheet(dialog);
  };

  const closings = {
    Escape: () => page.keyboard.press("Escape"),
    "a tap outside": () => page.touchscreen.tap(6, 6),
  };

  for (const [way, close] of Object.entries(closings)) {
    await test.step(way, async () => {
      await open();
      await close();
      await expect(dialog).toHaveCount(0);

      await open();
      const name = dialog.getByRole("textbox", { name: "View name" });
      await name.fill("Mine");
      const skipped = dialog.getByRole("checkbox", { name: "Show skipped tasks" });
      await skipped.focus();
      const before = await measure(skipped);

      await close();
      await expect(keep).toBeFocused();
      await keep.tap();
      await expect(question).toHaveCount(0);
      await expect(skipped).toBeFocused();
      await expect(name).toHaveValue("Mine");
      await expect.poll(() => measure(skipped)).toEqual(before);

      await close();
      await discard.tap();
      await expect(dialog).toHaveCount(0);
    });
  }

  await open();
  await dialog.getByRole("textbox", { name: "View name" }).fill("Mine");
  await dialog.getByRole("button", { name: "Cancel" }).tap();
  await expect(dialog).toHaveCount(0);
  await expect(question).toHaveCount(0);
});

test.describe("on Android", () => {
  test.use({ userAgent: devices["Pixel 7"].userAgent });

  test("Back asks before losing a change, and Back again keeps editing", async ({
    page,
    request,
    browserName,
    emptyHousehold,
  }, testInfo) => {
    test.skip(browserName !== "chromium", "Android's Back reaches the page through CloseWatcher.");

    await page.addInitScript({
      content: `const watchers = [];
        window.CloseWatcher = class extends window.CloseWatcher {
          constructor() { super(); watchers.push(this); }
        };
        window.goBack = () => watchers.at(-1)?.requestClose();`,
    });

    const back = () => page.evaluate("window.goBack()");
    const { title } = await addTask(request, emptyHousehold);
    const { question } = asked(page);
    await openBoard(page, emptyHousehold, testInfo.project.name);
    let sheet = await openTask(page, title);
    await back();
    await expect(sheet).toHaveCount(0);

    sheet = await openTask(page, title);
    const field = sheet.getByRole("textbox", { name: "Title" });
    await field.fill(`${title} and herbs`);
    await back();
    await expect(question).toBeVisible();
    await back();
    await expect(question).toHaveCount(0);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(`${title} and herbs`);
  });
});
