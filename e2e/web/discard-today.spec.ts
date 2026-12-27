import AxeBuilder from "@axe-core/playwright";
import { devices, expect, type Page } from "@playwright/test";
import { Schema } from "effect";
import { Announcement } from "../../packages/domain/src/announcements.ts";
import { defaultTodayWidgets } from "../../packages/domain/src/displays.ts";
import { asked, captureBack, measure, tapOutside } from "../support/discard-question.ts";
import { test } from "../support/isolated-household.ts";
import { settledSheet } from "../support/settled-sheet.ts";

const note = "Bins go out tonight.";

async function openToday(page: Page, origin: string, project: string) {
  const density = project.includes("wall") ? "?density=wall" : "";

  await page.goto(`${origin}/today${density}`);
}

function announcements(page: Page) {
  const card = page.getByRole("region", { name: "Announcements" });
  const composer = page.getByRole("dialog", { name: "Post an announcement" });

  return {
    card,
    composer,
    post: card.getByRole("button", { name: "Post announcement" }),
    draft: composer.getByRole("textbox", { name: "Announcement" }),
    editor: page.getByRole("dialog", { name: "Edit announcement" }),
    list: page.getByRole("dialog", { name: "Announcements", exact: true }),
  };
}

function layout(page: Page) {
  const editor = page.getByRole("dialog", { name: "Customize Today" });

  return {
    editor,
    open: page.getByRole("button", { name: "Customize Today" }),
    agenda: editor.getByRole("checkbox", { name: "Show Agenda" }),
    save: editor.getByRole("button", { name: "Save layout" }),
    close: editor.getByRole("button", { name: "Close", exact: true }),
    discardAndClose: editor.getByRole("button", { name: "Discard and close" }),
  };
}

/** The browser's display ID, which the page has stored once Today's layout can be customized. */
const displayId = (page: Page) =>
  page.evaluate(() => window.localStorage.getItem("fridgedoor.display-id") ?? "");

/** Checks the whole page, or only the question while the editor behind it is inert. */
async function axe(page: Page, only?: "question") {
  const builder = new AxeBuilder({ page });
  const results = await (only ? builder.include("[role=alertdialog]") : builder).analyze();

  expect(results.passes.length).toBeGreaterThan(0);
  expect(results.violations).toEqual([]);
}

test("a new announcement asks before losing its text, and its buttons never ask @phone @tablet @landscape", async ({
  page,
  emptyHousehold,
}, testInfo) => {
  const { card, composer, post, draft } = announcements(page);
  const { question, keep, discard } = asked(page);
  await openToday(page, emptyHousehold, testInfo.project.name);

  await post.tap();
  await expect(draft).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(composer).toHaveCount(0);

  await post.tap();
  await draft.fill("Bins");
  await draft.fill("");
  await page.keyboard.press("Escape");
  await expect(composer).toHaveCount(0);
  await expect(question).toHaveCount(0);

  await post.tap();
  await draft.fill(note);
  await tapOutside(page, composer);
  await expect(question).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  await expect(question).toContainText("You’ll lose what you changed.");
  await expect(card).toHaveAttribute("data-prevent-idle", "");
  await settledSheet(question);
  await axe(page);
  await keep.tap();
  await expect(question).toHaveCount(0);
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue(note);

  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(draft).toHaveValue(note);

  await page.keyboard.press("Escape");
  await discard.tap();
  await expect(composer).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(post).toBeFocused();

  await post.tap();
  await expect(draft).toHaveValue("");
  await draft.fill(note);
  await composer.getByRole("button", { name: "Discard draft" }).tap();
  await expect(question).toHaveCount(0);
});

test("an announcement waits for its save, then asks about text the server refused or changed elsewhere @phone", async ({
  page,
  request,
  emptyHousehold,
}, testInfo) => {
  const { composer, post, draft, editor, list, card } = announcements(page);
  const { question, keep, discard } = asked(page);
  const collection = `${emptyHousehold}/api/announcements`;
  const release = Promise.withResolvers<void>();
  let writes = 0;
  await page.route(collection, async (route) => {
    if (route.request().method() !== "POST") return route.continue();

    writes += 1;
    await release.promise;
    await route.abort();
  });
  await openToday(page, emptyHousehold, testInfo.project.name);

  await post.tap();
  await draft.fill(note);
  await composer.getByRole("button", { name: "Post", exact: true }).tap();
  await expect(composer.getByRole("status")).toContainText("Saving");
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);

  release.resolve();
  await expect(composer.getByRole("button", { name: "Retry change" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(draft).toHaveValue(note);
  expect(writes).toBe(1);
  await composer.getByRole("button", { name: "Discard draft and stop retrying" }).tap();
  await list.getByRole("button", { name: "Close" }).tap();

  const created = await request.post(collection, {
    data: { id: "library", text: "Books go back." },
  });

  await expect(created).toBeOK();
  await card.getByRole("button", { name: "View all (1)" }).tap();
  await list.getByRole("button", { name: /^Edit / }).tap();
  const field = editor.getByRole("textbox", { name: "Announcement" });
  await expect(field).toHaveValue("Books go back.");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);

  await card.getByRole("button", { name: "View all (1)" }).tap();
  await list.getByRole("button", { name: /^Edit / }).tap();
  await field.fill("Books go back Friday.");
  await field.fill("Books go back.");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);

  await card.getByRole("button", { name: "View all (1)" }).tap();
  await list.getByRole("button", { name: /^Edit / }).tap();
  await field.fill("Books go back Friday.");
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  const { version } = Schema.decodeUnknownSync(Announcement)(await created.json());
  await expect(await request.delete(`${collection}/library`, { params: { version } })).toBeOK();
  await expect(editor).toContainText("removed elsewhere");
  await keep.tap();
  await expect(field).toHaveValue("Books go back Friday.");
  await expect(editor.getByRole("button", { name: "Keep draft as a new post" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await discard.tap();
  await expect(editor).toHaveCount(0);
});

test("Customize Today asks about each kind of change, and keeps your place @phone @tablet @landscape", async ({
  page,
  request,
  browserName,
  emptyHousehold,
}, testInfo) => {
  const { editor, open, agenda, save, close, discardAndClose } = layout(page);
  const { question, keep, discard } = asked(page);
  await openToday(page, emptyHousehold, testInfo.project.name);

  await open.tap();
  await expect(save).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);

  await open.tap();
  await agenda.uncheck();
  await agenda.check();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(question).toHaveCount(0);

  await open.tap();
  await expect(close).toBeVisible();
  await axe(page);
  await agenda.uncheck();

  for (const name of ["Move Chores up", "Move Chores down", "Drag Chores"]) {
    await test.step(name, async () => {
      const control = editor.getByRole("button", { name });

      if (name !== "Drag Chores") await control.press("Enter");

      await control.focus();
      const before = await measure(control);
      await page.keyboard.press("Escape");
      await expect(keep).toBeFocused();
      await keep.tap();
      await expect(question).toHaveCount(0);
      await expect(control).toBeFocused();
      expect(await measure(control)).toEqual(before);
    });
  }

  await tapOutside(page, editor);
  await expect(question).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(question).toContainText("You’ll lose what you changed.");
  await settledSheet(question);
  await axe(page, "question");

  if (browserName === "chromium") {
    await tapOutside(page, question);
    await expect(question).toBeVisible();
  }

  await discard.tap();
  await expect(editor).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(open).toBeFocused();

  await open.tap();
  await expect(save).toBeDisabled();
  await agenda.uncheck();
  await discardAndClose.tap();
  await expect(editor).toHaveCount(0);
  await expect(question).toHaveCount(0);

  await open.tap();
  await agenda.uncheck();
  await editor.getByRole("button", { name: "Restore defaults" }).tap();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);

  const endpoint = `${emptyHousehold}/api/displays/${await displayId(page)}/today-layout`;

  await expect(
    await request.put(endpoint, { data: { version: 0, widgets: defaultTodayWidgets } }),
  ).toBeOK();
  await open.tap();
  await editor.getByRole("button", { name: "Restore defaults" }).tap();
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
});

test("Customize Today waits for its save, asks after a failed one, and survives a save elsewhere @phone", async ({
  page,
  request,
  emptyHousehold,
}, testInfo) => {
  const { editor, open, agenda, save } = layout(page);
  const { question, keep, discard } = asked(page);
  await openToday(page, emptyHousehold, testInfo.project.name);
  await open.tap();
  await expect(agenda).toBeChecked();
  const id = await displayId(page);
  const endpoint = `${emptyHousehold}/api/displays/${id}/today-layout`;
  const release = Promise.withResolvers<void>();
  await page.route(endpoint, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();

    await release.promise;
    await route.abort();
  });

  await agenda.uncheck();
  await save.tap();
  await expect(editor.getByText("Saving layout…")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);

  release.resolve();
  await expect(editor.getByRole("alert")).toContainText("Couldn’t confirm the save");
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();

  const hidden = defaultTodayWidgets.map((widget) =>
    widget.id === "weather" ? { ...widget, visible: false } : widget,
  );

  await page.unroute(endpoint);
  await expect(await request.put(endpoint, { data: { version: 0, widgets: hidden } })).toBeOK();
  await expect(editor).toContainText("changed elsewhere");
  await keep.tap();
  await expect(question).toHaveCount(0);
  await expect(agenda).not.toBeChecked();
  await expect(editor.getByRole("button", { name: "Keep my edits" })).toBeEnabled();

  await page.keyboard.press("Escape");
  await discard.tap();
  await expect(editor).toHaveCount(0);
  await open.tap();
  await expect(editor.getByRole("checkbox", { name: "Show Weather" })).not.toBeChecked();
  await expect(agenda).toBeChecked();
});

test.describe("Android", () => {
  test.use({ userAgent: devices["Pixel 7"].userAgent });

  test("Back asks in both editors on Today, and Back again keeps editing @phone", async ({
    page,
    browserName,
    emptyHousehold,
  }, testInfo) => {
    test.skip(browserName !== "chromium", "Android's Back reaches the page through CloseWatcher.");
    const { composer, post, draft } = announcements(page);
    const { editor, open, agenda } = layout(page);
    const { question, keep } = asked(page);
    const back = await captureBack(page);
    await openToday(page, emptyHousehold, testInfo.project.name);

    await post.tap();
    await back();
    await expect(composer).toHaveCount(0);

    await post.tap();
    await draft.fill(note);
    await back();
    await expect(keep).toBeFocused();
    await back();
    await expect(question).toHaveCount(0);
    await expect(draft).toHaveValue(note);
    await back();
    await expect(keep).toBeFocused();
    await asked(page).discard.tap();
    await expect(composer).toHaveCount(0);

    await open.tap();
    await back();
    await expect(editor).toHaveCount(0);

    await open.tap();
    await agenda.uncheck();
    await back();
    await expect(keep).toBeFocused();
    await back();
    await expect(question).toHaveCount(0);
    await expect(agenda).not.toBeChecked();
  });
});
