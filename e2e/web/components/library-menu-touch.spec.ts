import { expect, test, type Locator, type Page } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test.use({ viewport: { width: 390, height: 844 } });

test.skip(({ browserName }) => browserName !== "chromium", "Only Chromium can hold a finger down");

type Point = { readonly x: number; readonly y: number };

/** A real finger, which stays down until it's lifted. */
async function finger(page: Page) {
  const session = await page.context().newCDPSession(page);

  const touch = async (type: "touchStart" | "touchMove" | "touchEnd", point?: Point) => {
    await session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: point === undefined ? [] : [point],
    });
  };

  return {
    down: (point: Point) => touch("touchStart", point),
    move: (point: Point) => touch("touchMove", point),
    lift: () => touch("touchEnd"),
  };
}

async function centre(target: Locator): Promise<Point> {
  const box = (await target.boundingBox())!;

  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

/** Waits for two frames, so that what has changed is drawn where it's going to be. */
async function drawn(page: Page) {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

/** Sends the case news from elsewhere and waits for it to be drawn. */
async function happens(page: Page, change: string) {
  await page.evaluate(
    (detail) => window.dispatchEvent(new CustomEvent("menu-case-change", { detail })),
    change,
  );
  await expect(page.locator("[data-changes]")).toHaveAttribute("data-changes", "1");
  await drawn(page);
}

async function openLiveMenu(page: Page) {
  await page.goto(`${workbenchURL}MenuExample/live?bare`);
  await page.getByRole("button", { name: "More for Feed the fish" }).tap();
  await expect(page.getByRole("menu")).toBeVisible();
  await drawn(page);
}

const sent = (page: Page) => page.getByRole("status");

const cases = [
  { name: "a row is added above", item: "Move to Kit", change: "above", picked: true },
  { name: "a row above is removed", item: "Move to Kit", change: "below", picked: true },
  { name: "Skip is replaced by Undo", item: "Skip", change: "done", picked: false },
  { name: "the menu's chore is deleted", item: "Skip", change: "gone", picked: false },
  { name: "the item leaves the menu", item: "Skip", change: "unskippable", picked: false },
  { name: "the item is turned off", item: "Skip", change: "disabled", picked: false },
];

for (const { name, item, change, picked } of cases) {
  test(`a lifted finger picks what it went down on when ${name}`, async ({ page }) => {
    await openLiveMenu(page);
    const press = await finger(page);
    await press.down(await centre(page.getByRole("menuitem", { name: item, exact: true })));
    await happens(page, change);
    await press.lift();
    await drawn(page);
    await expect(sent(page)).toHaveText(picked ? `Sent: ${item}, closed` : "Sent:");
    await expect(page.getByRole("menu")).toHaveCount(picked || change === "gone" ? 0 : 1);

    if (picked) {
      const trigger = page.getByRole("button", { name: "More for Feed the fish" });
      await expect(trigger).toBeFocused();
      expect(await trigger.evaluate((node) => node.matches(":focus-visible"))).toBe(false);
    }
  });
}

test("a lifted finger picks the choice it went down on after the menu moves", async ({ page }) => {
  await openLiveMenu(page);
  const press = await finger(page);
  await press.down(
    await centre(page.getByRole("menuitemradio", { name: "By time of day", exact: true })),
  );
  await happens(page, "above");
  await press.lift();
  await expect(sent(page)).toHaveText("Sent: By time of day, closed");
});

test("a finger that slides off its item picks nothing, menu moved", async ({ page }) => {
  await openLiveMenu(page);
  const press = await finger(page);
  const start = await centre(page.getByRole("menuitem", { name: "Move to Kit", exact: true }));
  await press.down(start);
  await happens(page, "above");

  for (let step = 1; step <= 6; step++) await press.move({ x: start.x, y: start.y + step * 10 });
  await press.lift();
  await drawn(page);
  await expect(sent(page)).toHaveText("Sent:");
  await expect(page.getByRole("menu")).toBeVisible();
});

test("a finger the browser has answered with a long press picks nothing after the menu moves", async ({
  page,
}) => {
  await openLiveMenu(page);
  const press = await finger(page);
  const item = page.getByRole("menuitem", { name: "Move to Kit", exact: true });
  const point = await centre(item);
  await press.down(point);
  await page.evaluate(
    ({ x, y }) =>
      document.elementFromPoint(x, y)?.dispatchEvent(new Event("contextmenu", { bubbles: true })),
    point,
  );
  await happens(page, "below");
  await press.lift();
  await drawn(page);
  await expect(sent(page)).not.toHaveText(/Move to Kit/u);
});

test("a finger that scrolls a long menu picks nothing, and its next tap picks", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 568 });
  await page.goto(`${workbenchURL}MenuExample/twenty?bare`);
  await page.getByRole("button", { name: "More for Calendar" }).tap();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await drawn(page);

  const press = await finger(page);
  const start = await centre(page.getByRole("menuitem", { name: "Move to day 4", exact: true }));
  await press.down(start);

  for (let step = 1; step <= 8; step++) await press.move({ x: start.x, y: start.y - step * 20 });
  await press.lift();
  await expect.poll(() => menu.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect(sent(page)).toHaveText("Sent:");
  await page.getByRole("menuitem", { name: "Move to day 9", exact: true }).tap();
  await expect(sent(page)).toHaveText("Sent: Move to day 9, closed");
});
