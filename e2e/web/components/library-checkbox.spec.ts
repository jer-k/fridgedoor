import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

const tapHighlight = "-webkit-tap-highlight-color";

const clear = "rgba(0, 0, 0, 0)";

test("keeps the setting tap highlight clear and shows keyboard changes immediately", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`${workbenchURL}CheckboxExample/setting?bare`);
  const control = page.getByRole("checkbox");
  const labels = page.locator("label");

  await expect(control).toHaveCSS(tapHighlight, clear);
  await expect(labels).toHaveCount(2);
  await expect(labels.first()).toHaveCSS(tapHighlight, clear);
  await expect(labels.last()).toHaveCSS(tapHighlight, clear);

  const mark = control.locator(".fd-checkbox-mark");
  await expect(mark).toHaveCSS("opacity", "0");
  await expect(mark).toHaveCSS("scale", "0.7");
  await labels.last().tap();
  await expect(control).toBeChecked();
  await expect(mark).toHaveCSS("opacity", "1");
  await expect(mark).toHaveCSS("scale", "1");

  await control.press("Space");
  await expect(control).not.toBeChecked();
  await expect(control).toHaveCSS("transition-duration", "0s");
  await expect(mark).toHaveCSS("transition-duration", "0s");
  await expect(mark).toHaveCSS("opacity", "0");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(mark).toHaveCSS("scale", "none");
});

test("aligns each choice with its label and suppresses tap highlights", async ({ page }) => {
  await page.goto(`${workbenchURL}CheckboxExample/weekdays?bare`);
  const choices = page.locator("label").filter({ has: page.getByRole("checkbox") });

  await expect(choices).toHaveCount(7);

  for (const choice of await choices.all()) await expect(choice).toHaveCSS(tapHighlight, clear);

  const first = choices.first();
  const square = await first.getByRole("checkbox").boundingBox();
  const label = await first.getByText("Mon").boundingBox();

  if (square === null || label === null) throw new Error("Missing weekday choice");

  expect(Math.abs(square.y + square.height / 2 - (label.y + label.height / 2))).toBeLessThan(1);
});

test("wraps inline choices by available width and keeps stacked choices on separate lines", async ({
  page,
}) => {
  const choices = page.getByRole("checkbox");

  const rows = () =>
    choices.evaluateAll(
      (boxes) => new Set(boxes.map((box) => box.getBoundingClientRect().top)).size,
    );

  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto(`${workbenchURL}CheckboxExample/activitiesInline?bare`);
  await expect(choices).toHaveCount(3);
  await page.evaluate(() => document.fonts.ready);
  expect(await rows()).toBe(1);

  await page.setViewportSize({ width: 320, height: 800 });
  expect(await rows()).toBeGreaterThan(1);
  await page.getByText("Family game night").tap();
  await expect(page.getByRole("checkbox", { name: "Family game night" })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto(`${workbenchURL}CheckboxExample/activitiesStacked?bare`);
  await expect(choices).toHaveCount(3);
  expect(await rows()).toBe(3);
});
