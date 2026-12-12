import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { contrast } from "../../support/contrast.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test("keeps status text readable in each theme and scales it in wall mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${workbenchURL}StatusBadge/connected?bare`);

  const label = page.getByText("Calendar connected", { exact: true });
  const badge = label.locator("..");
  await expect(label).toBeVisible();
  await expect(badge).toHaveCSS("font-size", "16px");
  await expect(page.getByRole("status")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);

  const lightInk = await label.evaluate((element) => getComputedStyle(element).color);

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });

    const audit = await new AxeBuilder({ page })
      .include(".fd-status-badge")
      .withRules("color-contrast")
      .analyze();

    expect(audit.violations).toEqual([]);
  }

  await expect(label).not.toHaveCSS("color", lightInk);

  await page.locator("html").evaluate((element) => {
    element.dataset.density = "wall";
  });
  await expect(badge).toHaveCSS("font-size", "22px");
});

test("each tone keeps readable contrast when the household overrides the system theme", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });

  for (const [preset, text] of [
    ["connected", "Calendar connected"],
    ["waiting", "Waiting to sync"],
    ["warning", "Sync needs attention"],
  ] as const) {
    await page.goto(`${workbenchURL}StatusBadge/${preset}?bare`);
    const badge = page.getByText(text, { exact: true }).locator("..");
    await expect(badge).toBeVisible();

    for (const scheme of ["dark", "light"] as const) {
      await page
        .locator("html")
        .evaluate((root, theme) => root.setAttribute("data-theme", theme), scheme);
      await expect(badge).toHaveCSS("color-scheme", scheme);
      expect((await contrast(badge)).ratio).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("wraps a long right-to-left label and puts the marker on the leading side", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`${workbenchURL}StatusBadge/long-rtl?bare`);

  const label = page.getByText(/تعذّرت مزامنة التقويم/);
  const badge = label.locator("..");
  await expect(label).toBeVisible();
  await expect(label).toHaveCSS("direction", "rtl");
  await expect(badge.locator('[aria-hidden="true"]')).toBeVisible();

  expect(
    await label.evaluate((element) => {
      const labelBox = element.getBoundingClientRect();
      const markerBox = element.previousElementSibling?.getBoundingClientRect();
      const badgeBox = element.parentElement?.getBoundingClientRect();

      return {
        markerLeads: markerBox !== undefined && markerBox.left >= labelBox.right,
        badgeFits: badgeBox !== undefined && badgeBox.left >= 0 && badgeBox.right <= innerWidth,
        labelWraps: labelBox.height > parseFloat(getComputedStyle(element).lineHeight),
        labelFits: element.scrollWidth <= element.clientWidth,
      };
    }),
  ).toEqual({ markerLeads: true, badgeFits: true, labelWraps: true, labelFits: true });
});
