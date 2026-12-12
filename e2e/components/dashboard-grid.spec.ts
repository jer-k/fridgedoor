import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../playwright.config.ts";

test("fits a changing container and lays out widgets in reading order", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 850 });
  await page.goto(`${workbenchURL}DashboardGridExample/responsive?bare`);

  const grid = page.getByRole("region", { name: "Workspace dashboard" });
  const cards = grid.getByRole("article");
  const overview = grid.getByRole("article", { name: "Overview" });
  const activity = grid.getByRole("article", { name: "Activity" });

  await expect(grid).toHaveAttribute("data-columns", "4");
  await expect(cards.getByRole("heading")).toHaveText(["Overview", "Notes", "Activity", "Links"]);

  const positions = await cards.evaluateAll((elements) =>
    elements.map((element) => {
      const { left, top, right } = element.getBoundingClientRect();

      return { left, top, right };
    }),
  );

  const [first, second, third, fourth] = positions;
  expect(first?.top).toBe(second?.top);
  expect(second?.left).toBeGreaterThan(first?.right ?? 0);
  expect(third?.top).toBeGreaterThan(first?.top ?? 0);
  expect(fourth?.top).toBe(third?.top);

  await page.setViewportSize({ width: 320, height: 850 });
  await expect(grid).toHaveAttribute("data-columns", "1");
  await expect(activity).toHaveAttribute("data-span", "1");
  await expect(overview.getByRole("button", { name: "Widen Overview" })).toBeDisabled();

  const narrowPositions = await cards.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().top),
  );

  expect(narrowPositions).toEqual([...new Set(narrowPositions)].sort((a, b) => a - b));

  await page.setViewportSize({ width: 1000, height: 850 });
  await expect(grid).toHaveAttribute("data-columns", "4");
  await expect(activity).toHaveAttribute("data-span", "3");

  await page.goto(`${workbenchURL}DashboardGridExample/narrow?bare`);
  await expect(grid).toHaveAttribute("data-columns", "1");
});

test("resizes with touch and keyboard and reorders with a DragArea handle", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 850 });
  await page.goto(`${workbenchURL}DashboardGridExample/responsive?bare`);

  const grid = page.getByRole("region", { name: "Workspace dashboard" });
  const overview = grid.getByRole("article", { name: "Overview" });
  const widen = overview.getByRole("button", { name: "Widen Overview" });
  const narrow = overview.getByRole("button", { name: "Narrow Overview" });
  const move = overview.getByRole("button", { name: "Move Overview" });
  const notes = grid.getByRole("textbox", { name: "Scratch note" });

  await expect(grid).toHaveAttribute("data-columns", "4");
  await widen.tap();
  await expect(overview.getByRole("status")).toHaveText("3 columns");
  await expect(widen).toBeDisabled();
  await narrow.press("Space");
  await expect(overview.getByRole("status")).toHaveText("2 columns");
  await narrow.press("Enter");
  await expect(overview.getByRole("status")).toHaveText("1 column");
  await expect(narrow).toBeDisabled();
  await expect(narrow).toBeFocused();

  await notes.fill("Sketch a new idea");
  await move.press("Space");
  await move.press("ArrowRight");
  await move.press("Enter");
  await expect(grid.getByRole("heading")).toHaveText(["Notes", "Overview", "Activity", "Links"]);
  await expect(notes).toHaveValue("Sketch a new idea");
  await expect(move).toBeFocused();
  await expect(overview.getByRole("status")).toHaveText("1 column");
});
