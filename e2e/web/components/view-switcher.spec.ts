import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const exampleURL = `${workbenchURL}ViewSwitcherExample/`;

test("supports touch on a phone and uses larger Orchard controls on a wall display", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`${exampleURL}standard?bare`);
  const group = page.getByRole("radiogroup", { name: "Calendar view" });
  const radios = group.getByRole("radio");
  const week = group.getByRole("radio", { name: "Week" });
  const agenda = group.getByRole("radio", { name: "Agenda" });

  await expect(radios).toHaveText(["Agenda", "Day", "Week", "Month", "People"]);
  await expect(week).toBeChecked();
  await expect(agenda).toHaveCSS("height", "44px");
  await agenda.tap();
  await expect(agenda).toBeChecked();
  await expect(week).not.toBeChecked();
  await expect(radios.last()).toBeInViewport({ ratio: 1 });

  await page.goto(`${exampleURL}wall?bare`);
  const month = group.getByRole("radio", { name: "Month" });
  await expect(month).toBeChecked();
  await expect(month).toHaveCSS("height", "56px");
  await expect(month).toHaveCSS("font-size", "22px");
});

test("tabs to the selection and follows the visual order of an RTL group", async ({ page }) => {
  await page.goto(`${exampleURL}rtl?bare`);
  const group = page.getByRole("radiogroup", { name: "Calendar view" });
  const agenda = group.getByRole("radio", { name: "Agenda" });
  const day = group.getByRole("radio", { name: "Day" });
  const people = group.getByRole("radio", { name: "People" });

  await expect(group).toHaveCSS("direction", "rtl");
  await expect(agenda).toBeChecked();
  const agendaLeft = await agenda.evaluate((button) => button.getBoundingClientRect().left);
  const dayLeft = await day.evaluate((button) => button.getBoundingClientRect().left);
  expect(agendaLeft).toBeGreaterThan(dayLeft);

  await page.keyboard.press("Tab");
  await expect(agenda).toBeFocused();
  await expect(agenda).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("ArrowLeft");
  await expect(day).toBeFocused();
  await expect(day).toBeChecked();
  await page.keyboard.press("ArrowRight");
  await expect(agenda).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(people).toBeFocused();
  await expect(people).toBeChecked();
  await expect(group.getByRole("radio", { checked: true })).toHaveCount(1);
});
