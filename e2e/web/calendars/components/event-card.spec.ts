import { expect, test } from "../../../support/browser-test.ts";
import { workbenchURL } from "../../../../playwright.config.ts";

const exampleURL = `${workbenchURL}EventCardExample/`;

test("wraps plain-text details on a narrow right-to-left display", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`${exampleURL}rtl?bare`);

  const card = page.getByRole("article");
  await expect(card).toHaveCSS("direction", "rtl");
  await expect(card.getByText("مكتبة الحي", { exact: true })).toBeVisible();
  await expect(card.getByText("نور حداد", { exact: true })).toBeVisible();
  await expect(card.locator('[aria-hidden="true"]')).toHaveText("نح");
  await expect(card.getByText("https://example.invalid/events/", { exact: false })).toHaveCSS(
    "white-space",
    "pre-wrap",
  );
  await expect(card.getByRole("link")).toHaveCount(0);
  expect(
    await card.evaluate(
      (element) =>
        element.scrollWidth <= element.clientWidth &&
        document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test("uses wall typography and displays imported markup literally", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${exampleURL}wall?bare`);

  const card = page.getByRole("article");
  const description = card.getByText('<img src="https://example.invalid/notice.png">');
  await expect(description).toBeVisible();
  await expect(description).toHaveCSS("font-size", "22px");
  await expect(card.getByRole("img", { includeHidden: true })).toHaveCount(0);
});

test("keeps each clock and each UTC offset intact as event times wrap", async ({ page }) => {
  for (const [example, offset, end] of [
    ["wall", "GMT-7", "6:45 PM"],
    ["fractional-offset", "GMT-2:30", "11:15 PM"],
  ] as const) {
    await page.goto(exampleURL + example + "?bare");
    const card = page.getByRole("article");
    await expect(card).toContainText(offset);
    await page.evaluate(() => document.fonts.ready);

    for (const [width, size] of [
      [320, 16],
      [320, 24],
      [820, 16],
    ] as const) {
      await page.setViewportSize({ width, height: 740 });
      await page.evaluate((px) => {
        document.documentElement.style.fontSize = px + "px";
      }, size);

      for (const part of [offset, end]) {
        const lines = await card.evaluate((node, label) => {
          const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);

          while (walker.nextNode()) {
            const text = walker.currentNode;
            const index = text.textContent?.replaceAll(/\s/gu, " ").indexOf(label) ?? -1;

            if (index < 0) continue;

            const range = document.createRange();
            range.setStart(text, index);
            range.setEnd(text, index + label.length);

            return new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size;
          }

          throw new Error("Missing time label " + label);
        }, part);

        expect(lines, part + " at " + width + "px and root " + size + "px").toBe(1);
      }

      expect(await card.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    }
  }

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(exampleURL + "overnight?bare");
  const overnight = page.getByRole("article");
  const start = overnight.locator('time[datetime="2026-12-31T23:00:00Z"]');
  const end = overnight.locator('time[datetime="2027-01-01T02:00:00Z"]');

  await expect(start).toContainText(/Dec 31, 2026.*11:00\s*PM/u);
  await expect(end).toContainText(/Jan 1, 2027.*2:00\s*AM.*GMT/u);
  await page.evaluate(() => document.fonts.ready);

  for (const size of ["100%", "200%"]) {
    await page.evaluate((value) => {
      document.documentElement.style.fontSize = value;
    }, size);

    const first = await start.boundingBox();
    const last = await end.boundingBox();

    expect(last!.y).toBeGreaterThanOrEqual(first!.y + first!.height);
    const startClock = await start.getByText(/11:00/u).boundingBox();
    const endClock = await end.getByText(/2:00/u).boundingBox();

    expect(endClock!.x).toBeCloseTo(startClock!.x);

    if (size === "100%") expect(startClock!.y).toBeCloseTo(first!.y);
    else expect(startClock!.y).toBeGreaterThan(first!.y);
    expect(await overnight.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
});
