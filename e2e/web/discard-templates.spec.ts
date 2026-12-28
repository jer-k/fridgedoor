import AxeBuilder from "@axe-core/playwright";
import { devices, expect, type Page } from "@playwright/test";
import { asked, captureBack, tapOutside } from "../support/discard-question.ts";
import { test } from "../support/isolated-household.ts";
import { settledSheet } from "../support/settled-sheet.ts";

const dialogNamed = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

/** Checks the whole page, or only the question while the dialog behind it is inert. */
async function axe(page: Page, only?: "question") {
  const builder = new AxeBuilder({ page });
  const results = await (only ? builder.include("[role=alertdialog]") : builder).analyze();

  expect(results.passes.length).toBeGreaterThan(0);
  expect(results.violations).toEqual([]);
}

async function open(page: Page, origin: string, project: string) {
  const density = project.includes("wall") ? "&density=wall" : "";

  await page.goto(`${origin}/lists?list=groceries${density}`);
  await page.getByRole("button", { name: "List actions", exact: true }).tap();
  await page.getByRole("menuitem", { name: "Templates" }).tap();
}

test.beforeEach(async ({ request, emptyHousehold }) => {
  await expect(
    await request.post(`${emptyHousehold}/api/lists`, {
      data: { id: "groceries", name: "Groceries" },
    }),
  ).toBeOK();
});

test("a template name is kept until someone agrees to discard it @phone", async ({
  page,
  emptyHousehold,
}, testInfo) => {
  const { question, keep, discard } = asked(page);
  const dialog = dialogNamed(page, "Save as template");
  const field = dialog.getByRole("textbox", { name: "Template name" });
  await open(page, emptyHousehold, testInfo.project.name);
  await page.getByRole("button", { name: "Save as template" }).tap();
  await field.fill("Sunday shop");

  await tapOutside(page, dialog);
  await expect(question).toHaveCount(0);
  await settledSheet(dialog);
  await axe(page);

  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  await settledSheet(question);
  await axe(page, "question");
  await keep.tap();
  await expect(question).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("Sunday shop");

  await page.keyboard.press("Escape");

  /** An emptied dialog would shrink and lose its title on the way out. */
  const changes = await dialog
    .getByRole("heading", { name: "Save as template" })
    .evaluateHandle((title) => {
      const seen = { count: 0 };

      new MutationObserver(() => (seen.count += 1)).observe(title, {
        characterData: true,
        childList: true,
        subtree: true,
      });

      return seen;
    });

  await discard.tap();
  await expect(dialog).toHaveCount(0);
  await expect(question).toHaveCount(0);
  expect(await changes.evaluate((seen) => seen.count)).toBe(0);
  await expect(page.getByRole("button", { name: "List actions", exact: true })).toBeFocused();
});

test("closing with a new list's name asks, and brings focus back to the name @phone", async ({
  page,
  request,
  emptyHousehold,
}, testInfo) => {
  await expect(
    await request.post(`${emptyHousehold}/api/list-templates`, {
      data: { id: "weekly", sourceListId: "groceries", name: "Weekly" },
    }),
  ).toBeOK();

  const { question, keep, discard } = asked(page);
  const dialog = dialogNamed(page, "List templates");
  const field = dialog.getByRole("textbox", { name: "New list name" });
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await open(page, emptyHousehold, testInfo.project.name);
  await dialog.getByRole("combobox", { name: "Template" }).tap();
  await page.getByRole("option", { name: "Weekly" }).tap();
  await field.fill("Camping");

  await close.tap();
  await expect(keep).toBeFocused();
  await keep.tap();
  await expect(question).toHaveCount(0);
  await expect(field).toBeFocused();

  await close.tap();
  await discard.tap();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "List actions", exact: true })).toBeFocused();
});

test.describe("on Android", () => {
  test.use({ userAgent: devices["Pixel 7"].userAgent });

  test("Back asks before it loses a template name", async ({
    page,
    browserName,
    emptyHousehold,
  }, testInfo) => {
    test.skip(browserName !== "chromium", "Only Chromium hands the page Android's Back");
    const goBack = await captureBack(page);
    const { keep } = asked(page);
    await open(page, emptyHousehold, testInfo.project.name);
    await page.getByRole("button", { name: "Save as template" }).tap();
    await page.getByRole("textbox", { name: "Template name" }).fill("Sunday shop");

    await goBack();
    await expect(keep).toBeFocused();
  });
});
