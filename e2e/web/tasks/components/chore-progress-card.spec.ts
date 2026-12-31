import { expect, test } from "../../../support/browser-test.ts";
import { workbenchURL } from "../../../../playwright.config.ts";

const caseUrl = `${workbenchURL}ChoreProgressCardExample/`;

test("updates the shared slot by touch, then undoes it by keyboard at phone width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${caseUrl}mixed?bare`);

  const chores = page.getByRole("region", { name: "Chores" });
  const shared = chores.getByRole("checkbox", { name: "Set the table, Ada, Max" });
  const progress = chores.getByRole("progressbar", { includeHidden: true });
  await expect(chores.getByRole("progressbar")).toHaveCount(0);
  const count = chores.getByRole("status");
  await expect(count).toHaveText("1 of 4 done");
  await expect(progress).toHaveAttribute("aria-valuetext", "1 of 4 done");
  const labelId = await progress.getAttribute("aria-labelledby");

  if (!labelId) throw new Error("Missing chore progress label reference");
  await expect(progress.getByText("Chore progress", { exact: true })).toHaveAttribute(
    "id",
    labelId,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const target = await shared.boundingBox();
  expect(target?.width).toBeGreaterThanOrEqual(44);
  expect(target?.height).toBeGreaterThanOrEqual(44);
  const tapped = await shared.elementHandle();
  await expect(shared).toHaveCSS(
    "width",
    await chores
      .getByRole("listitem")
      .first()
      .evaluate((row) => getComputedStyle(row).width),
  );
  await shared.tap();
  await expect(shared).toBeChecked();
  await expect(progress).toHaveAttribute("aria-valuetext", "2 of 4 done");
  await expect(count).toHaveText("2 of 4 done");

  await expect
    .poll(
      () =>
        shared.evaluate(
          (button, original) =>
            button === original && button.isConnected && !button.matches(":active"),
          tapped,
        ),
      { message: "The tapped checkbox should finish touch activation before Space" },
    )
    .toBe(true);
  await shared.focus();
  await page.keyboard.press("Space");
  await expect(shared).toBeFocused();
  await expect(shared).not.toBeChecked();
  await expect(progress).toHaveAttribute("aria-valuetext", "1 of 4 done");
  await chores.getByText("Late", { exact: true }).tap();
  const recycling = chores.getByRole("checkbox", { name: "Take out recycling" });
  await expect(recycling).toBeChecked();
  await shared.tap();
  await chores.getByRole("checkbox", { name: "Pack swim bag, Max · Morning" }).tap();
  await expect(count).toHaveText("4 done · 1 skipped · 1 missed");
  await expect(progress).toHaveAttribute("aria-valuenow", "4");
  await expect(progress).toHaveAttribute("aria-valuemax", "4");
  await recycling.press("Space");
  await expect(count).toHaveText("3 of 4 done");
  await expect(chores.getByRole("link", { name: "Open task board" })).toHaveAttribute(
    "href",
    "/tasks",
  );
});

test("sizes wall targets and distinguishes completed, skipped and missed slots", async ({
  page,
}) => {
  await page.goto(`${caseUrl}wall?bare`);
  const chores = page.getByRole("region", { name: "Chores" });

  const done = chores.getByRole("checkbox", { name: "Pack swim bag, Ada · Morning" });
  const rows = chores.getByRole("checkbox");
  await expect(rows.nth(0)).toHaveAccessibleName("Set the table, Ada, Max");
  await expect(rows.nth(1)).toHaveAccessibleName("Pack swim bag, Ada · Morning");
  await expect(rows.nth(2)).toHaveAccessibleName("Pack swim bag, Max · Morning");
  await expect(rows.nth(5)).toHaveAccessibleName("Take out recycling");
  await expect(rows.nth(5)).toHaveAccessibleDescription("Late");
  await expect(done).toBeChecked();
  expect((await done.boundingBox())?.height).toBeGreaterThanOrEqual(56);

  const skipped = chores.getByRole("checkbox", { name: "Water the herbs" });
  const missed = chores.getByRole("checkbox", { name: "Hang up the towels" });
  await expect(skipped).toBeDisabled();
  await expect(skipped).toHaveAccessibleDescription("Skipped");
  await expect(missed).toBeDisabled();
  await expect(missed).toHaveAccessibleDescription("Missed");

  await page.evaluate(() => document.fonts.ready);

  const positions = () =>
    rows.evaluateAll((buttons) =>
      buttons.map((button) => {
        const { top, height } = button.getBoundingClientRect();

        return [top + window.scrollY, height];
      }),
    );

  await done.focus();
  const initial = await positions();
  await page.keyboard.press("Space");
  await expect(done).not.toBeChecked();
  await expect(done).toBeFocused();
  expect(await positions()).toEqual(initial);
  await expect(rows.nth(1)).toHaveAccessibleName("Pack swim bag, Ada · Morning");
  await page.keyboard.press("Space");
  await expect(done).toBeChecked();
  await expect(done).toBeFocused();
  expect(await positions()).toEqual(initial);
});
