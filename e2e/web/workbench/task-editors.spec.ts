import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test("edits a task in a scrollable phone drawer and cancels deletion", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto(`${workbenchURL}TaskEditor/custom-schedule?bare`);

  const drawer = page.getByRole("dialog", { name: "Edit task" });
  await expect(drawer.getByText(/Custom schedule/)).toBeVisible();
  const size = await drawer.boundingBox();
  expect(size?.height).toBeLessThanOrEqual(640);
  expect(size?.width).toBeLessThanOrEqual(390);

  await drawer.getByRole("button", { name: "Replace schedule" }).tap();
  const repeat = drawer.getByRole("combobox", { name: "Repeat" });
  await repeat.tap();
  await page.getByRole("option", { name: "Every N days after it’s done" }).tap();
  await drawer.getByRole("textbox", { name: "Days after completion" }).fill("");
  await drawer.getByRole("button", { name: "Save task" }).tap();
  await expect(drawer.getByRole("alert")).toHaveText("Enter a whole number of days from 1 to 365.");

  await repeat.tap();
  await page.getByRole("option", { name: "Weekly", exact: true }).tap();
  const friday = drawer.getByRole("checkbox", { name: "Friday" });
  await friday.tap();
  await expect(friday).toBeChecked();
  expect((await friday.boundingBox())?.height).toBeGreaterThanOrEqual(44);

  await drawer.getByRole("button", { name: "Delete task" }).tap();
  const confirm = page.getByRole("alertdialog", { name: "Delete task?" });
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(drawer).toBeVisible();
  await expect(friday).toBeChecked();
});

test("changes view filters and keeps the draft after a failed save", async ({ page }) => {
  await page.goto(`${workbenchURL}TaskViewEditor/edit-view?bare`);

  const view = page.getByRole("dialog", { name: "Edit view" });
  await view.getByRole("checkbox", { name: "Only selected members" }).check();
  const ada = view.getByRole("button", { name: "Ada" });
  await ada.tap();
  await view.getByRole("button", { name: "Save view" }).tap();

  await expect(view.getByRole("alert")).toHaveText("Couldn’t save this view.");
  await expect(ada).toHaveAttribute("aria-pressed", "true");
});

test("keeps the task draft and blocks save until a conflict refreshes the version", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}TaskEditor/conflict?bare`);

  const editor = page.getByRole("dialog", { name: "Edit task" });
  const title = editor.getByRole("textbox", { name: "Title" });
  const save = editor.getByRole("button", { name: "Save task" });

  await title.fill("Replace both filters");
  await save.tap();
  await expect(editor.getByRole("alert")).toHaveText(
    "This task changed on another device. Save again to replace it with your changes, or Cancel to keep theirs.",
  );
  await expect(title).toHaveValue("Replace both filters");
  await expect(save).toBeDisabled();
  await expect(editor.getByRole("button", { name: "Cancel" })).toBeEnabled();
});

test("toggles the member filter from the edges of its label row", async ({ page }) => {
  await page.goto(`${workbenchURL}TaskViewEditor/add-view?bare`);

  const filter = page.getByRole("checkbox", { name: "Only selected members" });
  await expect(filter).toBeVisible();
  const editor = page.getByRole("dialog");
  await expect(editor).not.toHaveAttribute("data-starting-style");
  await editor.evaluate((node) =>
    Promise.all(node.getAnimations().map((animation) => animation.finished)),
  );
  const row = filter.locator("../..");
  const size = (await row.boundingBox())!;
  expect(size.width).toBeGreaterThanOrEqual(44);
  expect(size.height).toBeGreaterThanOrEqual(44);

  await row.tap({ position: { x: 2, y: 2 } });
  await expect(filter).toBeChecked();
  await row.tap({ position: { x: size.width - 2, y: size.height - 2 } });
  await expect(filter).not.toBeChecked();
});
