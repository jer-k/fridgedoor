import { expect, test } from "../support/browser-test.ts";
import type { Locator, Page } from "@playwright/test";
import { workbenchURL } from "../../playwright.config.ts";

const monday = "Monday, November 2, 2026";

const tuesday = "Tuesday, November 3, 2026";

const wednesday = "Wednesday, November 4, 2026";

const saturday = "Saturday, November 7, 2026";

async function openPager(page: Page, name: string) {
  await page.goto(`${workbenchURL}PagerExample/${name}?bare`);
  const root = page.getByRole("region", { name: "Day calendar" });
  const viewport = root.getByRole("group", { name: "Calendar pages" });
  await expect(root.getByRole("heading", { name: monday })).toBeVisible({ timeout: 20_000 });

  return { root, viewport };
}

test("the vertical pager viewport fits a constrained grid row", async ({ page }) => {
  const { root, viewport } = await openPager(page, "vertical");
  await root.evaluate((element) =>
    Object.assign(element.style, {
      display: "grid",
      boxSizing: "content-box",
      blockSize: "240px",
      gridTemplateRows: "60px 1fr",
    }),
  );
  await viewport.evaluate((element) => element.style.setProperty("block-size", "auto"));

  expect((await viewport.boundingBox())?.height).toBe(180);
});

async function drag(
  page: Page,
  viewport: Locator,
  input: "touch" | "mouse",
  horizontal: number,
  vertical: number,
  pauseBeforeRelease = false,
  start?: Locator,
) {
  const box = await viewport.boundingBox();
  const startBox = await start?.boundingBox();

  if (box === null || startBox === null) throw new Error("Pager drag target is missing");
  const x = startBox ? startBox.x + startBox.width / 2 : box.x + box.width * 0.65;
  const y = startBox ? startBox.y + startBox.height / 2 : box.y + box.height * 0.55;

  if (input === "touch") {
    const session = await page.context().newCDPSession(page);

    try {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });

      for (let step = 1; step <= 8; step++) {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            {
              x: x + (box.width * horizontal * step) / 8,
              y: y + (box.height * vertical * step) / 8,
            },
          ],
        });
      }

      if (pauseBeforeRelease) await page.waitForTimeout(110);
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally {
      await session.detach();
    }
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + box.width * horizontal, y + box.height * vertical, { steps: 8 });

    if (pauseBeforeRelease) await page.waitForTimeout(110);
    await page.mouse.up();
  }
}

test("a swipe advances one page and announces its date", async ({ page, browserName }) => {
  const { root, viewport } = await openPager(
    page,
    browserName === "chromium" ? "unbounded" : "mouse",
  );

  await expect(root.getByRole("status")).toBeEmpty();
  await drag(page, viewport, browserName === "chromium" ? "touch" : "mouse", -0.45, 0);
  await expect(root.getByRole("heading", { name: tuesday })).toBeVisible();
  await expect(root.getByRole("status")).toHaveText(tuesday);
  await expect(root).not.toHaveAttribute("data-settling");
});

test("a touch swipe from an event button pages without clicking it", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");
  const { root, viewport } = await openPager(page, "interactive");
  const event = root.getByRole("button", { name: "Open event" });
  await event.tap();
  await expect(root.getByText("Event clicks: 1").first()).toBeVisible();

  await drag(page, viewport, "touch", -0.35, 0, false, event);
  await expect(root.getByRole("status")).toHaveText(tuesday);
  await expect(root.getByText("Event clicks: 2")).toHaveCount(0);
});

test("paging keys keep their native behavior inside editable fields", async ({ page }) => {
  const { root } = await openPager(page, "interactive");

  for (const field of [
    root.getByRole("textbox", { name: "Event name" }),
    root.getByRole("textbox", { name: "Event notes" }),
    root.getByRole("combobox", { name: "Event type" }),
    root.getByRole("textbox", { name: "Event description" }),
  ]) {
    await field.focus();

    const accepted = await field.evaluate((element) =>
      [
        new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }),
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      ].map((event) => element.dispatchEvent(event)),
    );

    expect(accepted).toEqual([true, true]);
  }

  await expect(root.getByRole("heading", { name: monday })).toBeVisible();
  await root.press("PageDown");
  await expect(root.getByRole("status")).toHaveText(tuesday);
});

test("a short drag settles back to the current page", async ({ page, browserName }) => {
  const { root, viewport } = await openPager(
    page,
    browserName === "chromium" ? "unbounded" : "mouse",
  );

  await drag(page, viewport, browserName === "chromium" ? "touch" : "mouse", -0.1, 0, true);
  await expect(root).toHaveAttribute("data-settling", "");
  await expect(root).not.toHaveAttribute("data-settling");
  const heading = root.getByRole("heading", { name: monday });
  await expect(heading).toBeVisible();
  await expect(root.getByRole("status")).toBeEmpty();
  const viewportBox = await viewport.boundingBox();
  const headingBox = await heading.boundingBox();
  expect(headingBox?.x).toBeCloseTo((viewportBox?.x ?? 0) + 1, 0);
});

test("native buttons page and disable at the bounds", async ({ page }) => {
  const { root } = await openPager(page, "bounded");
  const previous = root.getByRole("button", { name: "Previous day" });
  const next = root.getByRole("button", { name: "Next day" });
  await expect(previous).toBeDisabled();

  for (const label of [
    tuesday,
    wednesday,
    "Thursday, November 5, 2026",
    "Friday, November 6, 2026",
  ]) {
    await next.tap();
    await expect(root.getByRole("heading", { name: label })).toBeVisible();
  }

  await expect(root.getByRole("heading", { name: saturday })).toHaveCount(0);
  await expect(next).toBeDisabled();
  await expect(previous).toBeEnabled();
  await previous.tap();
  await expect(next).toBeEnabled();
  await expect(root.getByRole("heading", { name: "Thursday, November 5, 2026" })).toBeVisible();
});

test("two quick Next presses keep the viewport covered throughout the second settle", async ({
  page,
}, testInfo) => {
  const { root, viewport } = await openPager(page, "bounded");
  const next = root.getByRole("button", { name: "Next day" });

  const coverage = await next.evaluate(async (button) => {
    const root = button.closest('[data-part="root"]');
    const viewport = root?.querySelector<HTMLElement>("[data-pager-viewport]");
    const track = viewport?.querySelector('[data-part="track"]');

    if (!(button instanceof HTMLButtonElement) || !root || !viewport || !track) {
      throw new Error("Pager structure is missing");
    }

    const frame = () => new Promise(requestAnimationFrame);
    const startedAt = performance.now();
    const elapsed = () => performance.now() - startedAt;
    const settlingChanges: { elapsedMs: number; previous: boolean[]; settling: boolean }[] = [];
    const initialSettling = root.hasAttribute("data-settling");

    const recordSettlingChanges = (records: MutationRecord[]) => {
      if (records.length === 0) return;

      settlingChanges.push({
        elapsedMs: elapsed(),
        previous: records.map(({ oldValue }) => oldValue !== null),
        settling: root.hasAttribute("data-settling"),
      });
    };

    const observer = new MutationObserver(recordSettlingChanges);
    observer.observe(root, { attributeFilter: ["data-settling"], attributeOldValue: true });

    type FrameSample = { frame: number; elapsedMs: number; gap: number; settling: boolean };

    const firstWaitFrames: number[] = [];
    const frames: FrameSample[] = [];

    const readTrack = () => ({
      rect: track.getBoundingClientRect().toJSON(),
      transform: getComputedStyle(track).transform,
      style: track.getAttribute("style"),
      animations: track.getAnimations().map((animation) => ({
        currentTime: animation.currentTime,
        playState: animation.playState,
      })),
    });

    const readUncoveredFrame = (
      sample: FrameSample,
      left: number,
      right: number,
      pages: { page: Element; rect: DOMRect }[],
    ) => ({
      ...sample,
      viewport: { left, right },
      track: readTrack(),
      pages: pages.map(({ page, rect }) => ({
        heading: page.querySelector("h2")?.textContent,
        offset: page.getAttribute("data-offset"),
        translate: getComputedStyle(page).translate,
        rect: rect.toJSON(),
        reread: page.getBoundingClientRect().toJSON(),
      })),
    });

    const uncoveredFrames: ReturnType<typeof readUncoveredFrame>[] = [];
    let largestGap = 0;
    let firstSettlingObservedMs: number | null = null;
    let secondClickMs: number | null = null;

    const finish = (timeout: string | null) => {
      recordSettlingChanges(observer.takeRecords());
      observer.disconnect();

      return {
        timeout,
        largestGap,
        timing: { firstClickMs, firstSettlingObservedMs, secondClickMs },
        initialSettling,
        settlingChanges,
        firstWaitFrames,
        frames,
        uncoveredFrames,
        timeoutState: timeout && {
          elapsedMs: elapsed(),
          settling: root.hasAttribute("data-settling"),
          currentHeading: track.querySelector("[data-current] h2")?.textContent,
          announcement: root.querySelector('[role="status"]')?.textContent,
          nextDisabled: button.disabled,
          track: readTrack(),
        },
      };
    };

    const firstClickMs = elapsed();
    button.click();

    for (let count = 0; !root.hasAttribute("data-settling"); count++) {
      if (count === 60) return finish("Pager did not start settling after the first press");
      await frame();
      firstWaitFrames.push(elapsed());
    }

    firstSettlingObservedMs = elapsed();
    secondClickMs = elapsed();
    button.click();
    await frame();

    for (let count = 0; ; count++) {
      if (count === 60) return finish("Pager did not finish settling within 60 frames");

      const left = viewport.getBoundingClientRect().left + viewport.clientLeft;
      const right = left + viewport.clientWidth;
      let edge = left;
      let gap = 0;

      const pages = Array.from(track.children, (page) => ({
        page,
        rect: page.getBoundingClientRect(),
      }));

      const ordered = pages.slice().sort((a, b) => a.rect.left - b.rect.left);

      for (const { rect } of ordered) {
        if (rect.right <= edge) continue;

        if (rect.left >= right) break;
        gap = Math.max(gap, rect.left - edge);
        edge = rect.right;
      }

      gap = Math.max(gap, right - edge);
      largestGap = Math.max(largestGap, gap);
      const settling = root.hasAttribute("data-settling");
      const sample = { frame: count, elapsedMs: elapsed(), gap, settling };
      frames.push(sample);

      if (gap >= 1) uncoveredFrames.push(readUncoveredFrame(sample, left, right, pages));

      if (!settling) break;
      await frame();
    }

    return finish(null);
  });

  if (coverage.timeout || coverage.uncoveredFrames.length > 0) {
    await testInfo.attach("pager-coverage.json", {
      body: JSON.stringify(coverage, null, 2),
      contentType: "application/json",
    });
  }

  expect(coverage.largestGap).toBeLessThan(1);

  if (coverage.timeout) throw new Error(coverage.timeout);

  await expect(viewport.getByRole("heading", { name: wednesday })).toBeVisible();
});

test("vertical scrolling stays inside the current schedule", async ({ page, browserName }) => {
  const { root, viewport } = await openPager(page, "unbounded");
  const schedule = root.getByRole("region", { name: "Daily schedule" });

  if (browserName === "chromium") {
    await drag(page, viewport, "touch", 0, -0.4);
  } else {
    await schedule.hover();
    await page.mouse.wheel(0, 250);
  }

  await expect.poll(() => schedule.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect(root.getByRole("heading", { name: monday })).toBeVisible();
  await expect(root.getByRole("status")).toBeEmpty();
});

test("a horizontal trackpad burst moves live and requests exactly one page", async ({ page }) => {
  const { root, viewport } = await openPager(page, "unbounded");
  const track = viewport.locator(':scope > [data-part="track"]');
  await viewport.hover();
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(1000));
  await page.mouse.wheel(100, 0);
  await expect(root).toHaveAttribute("data-swiping", "");
  const first = await track.evaluate((element) => getComputedStyle(element).transform);
  await page.mouse.wheel(150, 0);
  await expect(track).not.toHaveCSS("transform", first);
  await expect(root.getByRole("status")).toBeEmpty();
  await page.clock.resume();
  await expect(root).not.toHaveAttribute("data-swiping");
  await expect(root.getByRole("status")).toHaveText(tuesday);
  await expect(root).not.toHaveAttribute("data-settling");
  await expect(root.getByRole("heading", { name: tuesday })).toBeVisible();
});

test("cross-axis wheel input keeps a single trackpad burst alive", async ({ page }) => {
  const { root, viewport } = await openPager(page, "unbounded");
  const track = viewport.locator(':scope > [data-part="track"]');
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(1000));

  const dispatchWheel = (deltaX: number, deltaY: number) =>
    viewport.evaluate(
      (element, deltas) =>
        element.dispatchEvent(
          new WheelEvent("wheel", { ...deltas, bubbles: true, cancelable: true }),
        ),
      { deltaX, deltaY },
    );

  expect(await dispatchWheel(250, 0)).toBe(false);
  const movement = await track.evaluate((element) => getComputedStyle(element).transform);
  await page.clock.runFor(100);
  expect(await dispatchWheel(-100, 250)).toBe(true);
  await expect(track).toHaveCSS("transform", movement);
  await page.clock.runFor(100);
  expect(await dispatchWheel(250, 0)).toBe(false);
  await expect(root.getByRole("heading", { name: monday })).toBeVisible();
  await expect(root).toHaveAttribute("data-swiping", "");
  await page.clock.runFor(500);
  await expect(root.getByRole("status")).toHaveText(tuesday);
  await expect(root).not.toHaveAttribute("data-swiping");
});

test("a second touch cancels an active wheel gesture and settles the track", async ({ page }) => {
  const { root, viewport } = await openPager(page, "unbounded");
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(1000));
  await viewport.dispatchEvent("wheel", { deltaX: 250, bubbles: true, cancelable: true });
  await expect(root).toHaveAttribute("data-swiping", "");
  await viewport.dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: false });
  await expect(root).not.toHaveAttribute("data-swiping");
  await page.clock.resume();
  await expect(root).not.toHaveAttribute("data-settling");
  await expect(root.getByRole("status")).toBeEmpty();
  const track = viewport.locator(':scope > [data-part="track"]');
  await expect(track).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
});

test("a fresh mouse press replaces a pending press whose pointerup was lost", async ({ page }) => {
  const { root, viewport } = await openPager(page, "mouse");
  await viewport.dispatchEvent("pointerdown", {
    pointerId: 99,
    pointerType: "mouse",
    isPrimary: true,
    button: 0,
    buttons: 1,
  });
  await drag(page, viewport, "mouse", -0.45, 0);
  await expect(root.getByRole("status")).toHaveText(tuesday);
});

for (const lostPress of ["blur", "buttonless move"]) {
  test(`a pending mouse press is cleared on ${lostPress}`, async ({ page }) => {
    const { root, viewport } = await openPager(page, "mouse");
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    const mouse = { pointerId: 99, pointerType: "mouse", isPrimary: true };
    await viewport.dispatchEvent("pointerdown", { ...mouse, button: 0, buttons: 1 });

    if (lostPress === "blur") {
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    } else {
      await viewport.dispatchEvent("pointermove", { ...mouse, buttons: 0 });
    }

    await viewport.dispatchEvent("pointermove", { ...mouse, buttons: 1, clientX: 120 });
    await expect(root).not.toHaveAttribute("data-swiping");
    expect(errors).toEqual([]);
  });
}

test("dragging the outer Pager leaves the nested track at rest on its own axis", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}NestedPagerExample/nested?bare`);
  const root = page.getByRole("region", { name: "Day calendar" });
  const inner = root.getByRole("region", { name: "Vertical calendar" });
  const innerViewport = inner.getByRole("group", { name: "Calendar pages" });
  const innerTrack = innerViewport.locator(':scope > [data-part="track"]');
  const outerStatus = root.locator(':scope > [role="status"]');
  const heading = root.getByRole("heading", { name: monday }).first();

  const offscreenPage = root.locator(
    ':scope > [data-pager-viewport] > [data-part="track"] > [data-offset="1"]',
  );

  await expect(offscreenPage).toHaveCSS("--pager-page-offset", "100%");
  await expect(offscreenPage.locator('[data-part="track"]')).toHaveCSS("--pager-page-offset", "0%");
  await expect(heading).toBeVisible();
  const box = await heading.boundingBox();

  if (box === null) throw new Error("Outer page heading is missing");
  const x = box.x + box.width * 0.65;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - box.width * 0.4, y, { steps: 8 });
  await expect(root).toHaveAttribute("data-swiping", "");
  await expect(innerTrack).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await page.mouse.up();
  await expect(outerStatus).toHaveText(tuesday);
});

test("mouse opt-in pages instantly with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() => page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches))
    .toBe(true);
  const { root, viewport } = await openPager(page, "mouse");
  await drag(page, viewport, "mouse", -0.45, 0);
  const heading = root.getByRole("heading", { name: tuesday });
  await expect(heading).toBeVisible();
  await expect(root.getByRole("status")).toHaveText(tuesday);
  await expect(root).not.toHaveAttribute("data-settling");
  const viewportBox = await viewport.boundingBox();
  const headingBox = await heading.boundingBox();
  expect(headingBox?.x).toBeCloseTo((viewportBox?.x ?? 0) + 1, 0);
});
