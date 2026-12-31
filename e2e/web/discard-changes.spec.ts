import { OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { asked, captureBack, measure, swipe, ways } from "../support/discard-question.ts";
import { devices, expect, type APIRequestContext, type Page } from "@playwright/test";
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

  const sheet = await openTask(page, title);
  await ways.Escape(page);
  await expect(sheet).toHaveCount(0);
  await expect(question).toHaveCount(0);

  await openTask(page, title);
  const field = sheet.getByRole("textbox", { name: "Title" });
  await field.fill(`${title} and herbs`);
  const lower = sheet.getByRole("combobox", { name: "Time of day" });

  for (const [way, close] of Object.entries(ways)) {
    await test.step(way, async () => {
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
    });
  }

  await ways.Escape(page);
  await discard.tap();
  await expect(sheet).toHaveCount(0);
  await expect(card).toBeVisible();

  await openTask(page, title);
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

  const x = sheet.getByRole("button", { name: "Close", exact: true });
  await expect(x).toHaveAttribute("aria-disabled", "true");
  const target = await measure(x);
  await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2);
  await expect(question).toHaveCount(0);
  const { "the X": _, ...otherWays } = ways;

  for (const close of Object.values(otherWays)) {
    await close(page, sheet, browserName);
    await settledSheet(sheet);
    await expect(question).toHaveCount(0);
  }

  held.resolve();
  await expect(save).toBeEnabled();
  await expect(x).toBeEnabled();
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

  await open();
  await closings.Escape();
  await expect(dialog).toHaveCount(0);
  await expect(question).toHaveCount(0);

  await open();
  const name = dialog.getByRole("textbox", { name: "View name" });
  await name.fill("Mine");
  const skipped = dialog.getByRole("checkbox", { name: "Show skipped tasks" });
  await skipped.focus();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  const before = await measure(skipped);

  for (const [way, close] of Object.entries(closings)) {
    await test.step(way, async () => {
      await close();
      await expect(keep).toBeFocused();
      await keep.tap();
      await expect(question).toHaveCount(0);
      await expect(skipped).toBeFocused();
      await expect(name).toHaveValue("Mine");
      await expect.poll(() => measure(skipped)).toEqual(before);
    });
  }

  await closings["a tap outside"]();
  await discard.tap();
  await expect(dialog).toHaveCount(0);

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

    const back = await captureBack(page);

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

test("a raw optional date asks on close and only a true clear can save an undated task", async ({
  page,
  request,
  emptyHousehold,
}, testInfo) => {
  const { title, id } = await addTask(request, emptyHousehold);
  await openBoard(page, emptyHousehold, testInfo.project.name);
  const { keep, question, discard } = asked(page);
  const sheet = await openTask(page, title);
  const due = sheet.getByRole("textbox", { name: "Due date (optional)" });
  const writes: Array<string | null> = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/api/tasks/" + id) && req.method() === "PUT")
      writes.push(req.postData());
  });
  await due.fill("08/1");
  await due.press("ArrowLeft");
  await due.press("Escape");
  await expect(keep).toBeFocused();
  await settledSheet(question);
  await keep.tap();
  await expect(due).toBeFocused();
  await expect(due).toHaveValue("08/1");
  await expect.poll(() => due.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(3);
  const save = sheet.getByRole("button", { name: "Save task" });
  await save.tap();
  await expect(due).toHaveAccessibleDescription(/valid date.*MM\/DD\/YYYY/u);
  await expect(due).toHaveAttribute("aria-invalid", "true");
  await due.fill("02/30/2027");
  await due.press("Enter");
  await expect(due).toHaveValue("02/30/2027");
  await expect(due).toHaveAttribute("aria-invalid", "true");
  await sheet.getByRole("button", { name: "Close", exact: true }).tap();
  await settledSheet(question);
  await discard.tap();
  await expect(sheet).toHaveCount(0);
  await openTask(page, title);
  await expect(due).toHaveValue("");
  await due.fill("08/1");
  await due.clear();
  await due.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(question).toHaveCount(0);
  expect(writes).toEqual([]);
  await openTask(page, title);
  await due.fill("2027-08-15");
  await due.press("Tab");
  await due.clear();
  await sheet.getByRole("textbox", { name: "Title" }).fill("Undated");
  await save.tap();
  await expect(sheet).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(JSON.parse(writes[0] ?? "{}").schedule).toEqual(OnceSchedule.make({}));
});
