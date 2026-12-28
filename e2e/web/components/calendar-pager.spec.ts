import { expect, test, type Locator, type Page } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

async function openPager(page: Page, fixture: string) {
  await page.goto(`${workbenchURL}CalendarPagerExample/${fixture}?bare`);
  const pager = page.getByRole("region", { name: "Household calendar" });
  await expect(pager.getByRole("heading", { name: "December 2026" })).toBeVisible();

  return pager;
}

/** WebKit can ignore Page Down for several seconds after a page loads on a slow CI runner. */
async function scrollWithPageDown(scroller: Locator) {
  await expect(async () => {
    await scroller.press("PageDown");
    await expect
      .poll(() => scroller.evaluate((element) => element.scrollTop), { timeout: 1_000 })
      .toBeGreaterThan(0);
  }).toPass({ timeout: 15_000 });
}

async function swipeHorizontally(page: Page, target: Locator, fraction: number) {
  const box = await target.boundingBox();

  if (box === null) throw new Error("Swipe target is missing");
  const x = box.x + box.width * 0.5;
  const y = box.y + Math.min(30, box.height * 0.5);
  const session = await page.context().newCDPSession(page);

  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });

    for (let step = 1; step <= 8; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + (box.width * fraction * step) / 8, y }],
      });
    }

    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

test("only the focused pager uses paging keys and external controls keep their focus", async ({
  page,
}) => {
  const pager = await openPager(page, "native-scroller");
  const schedule = pager.getByRole("region", { name: "Schedule" });
  const event = pager.getByRole("button", { name: "Winter fair" });
  const next = page.getByRole("button", { name: "Next month" });

  await event.focus();
  await event.press("Alt+ArrowRight");
  await expect(event).toBeFocused();
  await schedule.focus();
  await scrollWithPageDown(schedule);
  await expect(pager.getByRole("heading", { name: "December 2026" })).toBeVisible();

  await pager.focus();
  await pager.press("PageDown");
  await expect(pager.getByRole("status")).toHaveText("January 2027");
  await expect(pager).toBeFocused();
  await expect(pager).toHaveCSS("outline-style", "solid");

  await next.focus();
  await page.keyboard.press("Enter");
  await expect(pager.getByRole("heading", { name: "February 2027" })).toBeVisible();
  const previous = page.getByRole("button", { name: "Previous month" });
  await previous.focus();
  await page.keyboard.press("Enter");
  await expect(previous).toBeFocused();
  await expect(pager.getByRole("heading", { name: "January 2027" })).toBeVisible();
  expect((await previous.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect((await previous.boundingBox())?.width).toBeGreaterThanOrEqual(44);
});

test("focus returns to the pager when an owner update hides the focused period", async ({
  page,
}) => {
  const pager = await openPager(page, "months");
  const event = pager.getByRole("button", { name: "Winter fair" });
  await event.focus();
  await page.getByRole("button", { name: "Next month" }).dispatchEvent("click");

  await expect(pager.getByRole("heading", { name: "January 2027" })).toBeVisible();
  await expect(pager).toBeFocused();
  await expect(event).toHaveCount(0);
});

for (const { fixture, motion, movement } of [
  { fixture: "months", motion: "no-preference", movement: -0.4 },
  { fixture: "rtl", motion: "reduce", movement: 0.4 },
] as const) {
  test(`successive touch swipes recenter accepted periods in ${fixture} with motion ${motion}`, async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");
    await page.emulateMedia({ reducedMotion: motion });
    const pager = await openPager(page, fixture);
    const track = pager.locator("[data-pager-viewport] > [data-part='track']");

    for (const [before, after] of [
      ["December 2026", "January 2027"],
      ["January 2027", "February 2027"],
    ] as const) {
      await swipeHorizontally(page, pager.getByRole("heading", { name: before }), movement);
      await expect(pager.getByRole("status")).toHaveText(after);
      await expect(pager).not.toHaveAttribute("data-settling");
      await expect(track).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
      await expect(pager.getByRole("heading", { name: after })).toBeInViewport({ ratio: 0.95 });
    }
  });
}

test("native horizontal touch and wheel scrolling leave the current period in place", async ({
  page,
  browserName,
}) => {
  const pager = await openPager(page, "native-scroller");
  const schedule = pager.getByRole("region", { name: "Schedule" });

  if (browserName === "chromium") {
    await swipeHorizontally(page, schedule, -0.4);
  } else {
    await schedule.hover();
    await page.mouse.wheel(220, 0);
  }

  await expect.poll(() => schedule.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await expect(pager.getByRole("heading", { name: "December 2026" })).toBeVisible();
  await expect(pager.getByRole("status")).toBeEmpty();
});
