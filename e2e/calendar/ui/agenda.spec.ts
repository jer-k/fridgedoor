import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";
import { loadWorkbenchTheme } from "../../support/workbench-theme.ts";

test("registers all Agenda cases and renders the wall theme without overflow", async ({ page }) => {
  await page.goto(`${workbenchURL}?bare`);

  for (const name of [
    "empty",
    "dense-day",
    "multi-day",
    "dst-day",
    "all-day-only",
    "wall-density",
  ]) {
    await expect(
      page.getByRole("link", { name: `AgendaExample/${name}`, exact: true }),
    ).toBeVisible({
      timeout: 20_000,
    });
  }

  await page.getByRole("link", { name: "AgendaExample/wall-density", exact: true }).click();
  await loadWorkbenchTheme(page, "calendar");

  const agenda = page.getByRole("region", { name: "Agenda" });
  const event = agenda.getByRole("button", { name: /Library volunteer shift/ });

  await expect(event).toBeVisible();
  await expect(agenda).toHaveCSS("font-size", "22px");
  await expect(event).toHaveCSS("min-height", "56px");
  expect(await agenda.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
    await agenda.evaluate((element) => element.clientWidth),
  );

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(agenda).toHaveCSS("color-scheme", "dark");
});

test("uses native Enter, Space and touch with roving focus", async ({ page }) => {
  await page.goto(`${workbenchURL}AgendaExample/multi-day?bare`);

  const agenda = page.getByRole("region", { name: "Agenda" });
  const sunday = agenda.getByRole("button", { name: "Sunday, November 1, 2026" });
  const monday = agenda.getByRole("button", { name: "Monday, November 2, 2026" });
  const status = page.getByRole("status");

  await expect(sunday).toHaveCSS("min-height", "44px");
  await sunday.focus();
  await page.keyboard.press("ArrowDown");
  await expect(
    agenda.getByRole("button", { name: "All day, Grandparents visiting" }).first(),
  ).toBeFocused();

  await page.keyboard.press("ArrowRight");
  await expect(monday).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("2026-11-02");

  await page.keyboard.press("End");
  await expect(agenda.getByRole("button", { name: /Overnight train/ }).last()).toBeFocused();
  await page.keyboard.press("Space");
  await expect(status).toHaveText("Overnight train · 2026-11-02");

  await page.keyboard.press("Home");
  await expect(sunday).toBeFocused();
  await agenda.getByRole("button", { name: /Maya’s birthday/ }).tap();
  await expect(status).toHaveText("Maya’s birthday · 2026-11-01");
});

test("exposes selected days and occurrences as pressed buttons", async ({ page }) => {
  await page.goto(`${workbenchURL}AgendaExample/multi-day?bare`);

  const agenda = page.getByRole("region", { name: "Agenda" });

  await expect(
    agenda.getByRole("button", { name: "Monday, November 2, 2026", pressed: true }),
  ).toBeVisible();
  await expect(
    agenda.getByRole("button", { name: "Sunday, November 1, 2026", pressed: false }),
  ).toHaveAttribute("aria-current", "date");
  await expect(
    agenda.getByRole("button", { name: /Maya’s birthday/, pressed: true }),
  ).toBeVisible();
  await expect(
    agenda.getByRole("button", { name: /Library volunteer shift/, pressed: false }),
  ).toBeVisible();
});
