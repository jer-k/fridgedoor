import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { workbenchURL } from "../playwright.config.ts";

async function openCarousel(page: Page, variant: string) {
  await page.goto(`${workbenchURL}CarouselExample/${variant}?bare`);
  const root = page.getByRole("region", { name: "Photo carousel" });
  const viewport = root.getByRole("group", { name: "Photos" });
  await expect(root.getByRole("status")).toHaveText("Dunes", { timeout: 20_000 });

  return { root, viewport };
}

async function drag(
  page: Page,
  viewport: Locator,
  input: "touch" | "mouse",
  distance: number,
  rest = false,
) {
  const box = await viewport.boundingBox();

  if (box === null) throw new Error("Carousel viewport is missing");
  const x = box.x + box.width * 0.6;
  const y = box.y + box.height * 0.55;

  if (input === "mouse") {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + box.width * distance, y);

    if (rest) await page.waitForTimeout(120);
    await page.mouse.up();

    return;
  }

  const session = await page.context().newCDPSession(page);

  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });

    for (let step = 1; step <= 8; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + (step * box.width * distance) / 8, y }],
      });
    }

    if (rest) await page.waitForTimeout(120);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

test("a touch swipe changes the selected photo", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");
  const { root, viewport } = await openCarousel(page, "photo");
  await drag(page, viewport, "touch", -0.45, true);
  await expect(root.getByRole("tab", { name: "Glacier" })).toHaveAttribute("aria-selected", "true");
  await expect(root.getByRole("group", { name: "Glacier" })).toHaveAttribute("data-in-view", "");
});

test("a short mouse drag springs back and a longer drag moves one photo", async ({ page }) => {
  const { root, viewport } = await openCarousel(page, "mouse");
  await drag(page, viewport, "mouse", -0.035, true);
  await expect(root).toHaveAttribute("data-settling", "");
  await expect(root).not.toHaveAttribute("data-settling");
  await expect(root.getByRole("status")).toHaveText("Dunes");

  await drag(page, viewport, "mouse", -0.22, true);
  await expect(root.getByRole("status")).toHaveText("Glacier");
});

for (const variant of ["mouse", "skip-snaps"]) {
  test(`a flick respects skipSnaps in the ${variant} case`, async ({ page }) => {
    const { root, viewport } = await openCarousel(page, variant);
    await drag(page, viewport, "mouse", -0.45);

    if (variant === "skip-snaps") {
      await expect(root.getByRole("status")).toHaveText("Glacier");
    } else {
      await expect(root.getByRole("status")).not.toHaveText(/^(Dunes|Glacier)$/);
    }
  });
}

test("cards snap by visible groups and resizing during a settle keeps the selection visible", async ({
  page,
}) => {
  const { root, viewport } = await openCarousel(page, "cards");
  await expect(root.getByRole("tab")).toHaveCount(2);
  await root.getByRole("button", { name: "Next photo" }).tap();
  await expect(root.getByRole("status")).toHaveText("Headland");
  await root.evaluate((element) => element.style.setProperty("inline-size", "500px"));

  await expect(root.getByRole("tab")).toHaveCount(3);
  await expect(root).not.toHaveAttribute("data-settling");
  await expect(viewport.getByRole("group", { name: "Headland" })).toHaveAttribute(
    "data-in-view",
    "",
  );
  await expect(root.getByRole("tab", { name: "Pines" })).toHaveAttribute("aria-selected", "true");

  await root.evaluate((element) => element.style.setProperty("inline-size", "350px"));
  await expect(root.getByRole("tab")).toHaveCount(6);
  await expect(viewport.getByRole("group", { name: "Headland" })).toHaveAttribute(
    "data-in-view",
    "",
  );
});

test("looping keeps three slides' worth of viewport covered through wraps and rapid presses", async ({
  page,
}) => {
  const { root, viewport } = await openCarousel(page, "loop");
  await expect(root).toHaveAttribute("data-loop", "");
  const previous = root.getByRole("button", { name: "Previous photo" });
  const next = root.getByRole("button", { name: "Next photo" });

  const box = await viewport.boundingBox();

  if (box === null) throw new Error("Carousel viewport is missing");
  const x = box.x + box.width * 0.4;
  const y = box.y + box.height * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + box.width * 0.4, y, { steps: 5 });
  await expect(root).toHaveAttribute("data-swiping", "");
  await expect(viewport.getByRole("group", { name: "Canyon" })).toHaveAttribute("data-in-view", "");
  await page.mouse.up();
  await expect(root.getByRole("status")).toHaveText("Headland");
  await next.tap();
  await expect(root.getByRole("status")).toHaveText("Dunes");
  await expect(root).not.toHaveAttribute("data-settling");

  const coverage = await viewport.evaluate(async (element) => {
    const root = element.closest("[data-carousel-root]");
    const track = element.firstElementChild;
    const previous = root?.querySelector<HTMLButtonElement>('[data-part="previous"]');
    const next = root?.querySelector<HTMLButtonElement>('[data-part="next"]');

    if (!track || !previous || !next) throw new Error("Missing carousel parts");
    const frame = () => new Promise(requestAnimationFrame);
    let largestGap = 0;
    const positions: number[] = [];

    const measure = () => {
      const { left, right } = element.getBoundingClientRect();

      const sorted = Array.from(track.children, (slide) => slide.getBoundingClientRect()).sort(
        (a, b) => a.left - b.left,
      );

      let edge = left;

      for (const rect of sorted) {
        if (rect.right <= edge || rect.left >= right) continue;
        largestGap = Math.max(largestGap, rect.left - edge);
        edge = rect.right;
      }

      largestGap = Math.max(largestGap, right - edge);
    };

    for (const button of [previous, next, previous]) {
      button.click();
      await frame();
      await frame();
      await frame();
      positions.push(track.getBoundingClientRect().left - element.getBoundingClientRect().left);
      measure();
    }

    do {
      await frame();
      measure();
    } while (root?.hasAttribute("data-settling"));

    return { largestGap, positions };
  });

  expect(coverage.largestGap).toBeLessThan(1);
  expect(coverage.positions[0]).toBeGreaterThan(0);
  await expect(root.getByRole("status")).toHaveText("Headland");
  await next.tap();
  await expect(root.getByRole("status")).toHaveText("Dunes");
  await previous.tap();
  await expect(root.getByRole("status")).toHaveText("Headland");
});

test("vertical wheel and root arrows navigate in the measured axis", async ({ page }) => {
  const { root, viewport } = await openCarousel(page, "vertical");
  await viewport.dispatchEvent("wheel", { deltaY: 180, bubbles: true, cancelable: true });
  await expect(root.getByRole("status")).toHaveText("Glacier");
  await expect(root).not.toHaveAttribute("data-settling");

  await root.press("ArrowDown");
  await expect(root.getByRole("status")).toHaveText("Pines");
  await expect(viewport.getByRole("group", { name: "Pines" })).toHaveAttribute("data-in-view", "");
});

test("keyboard and touch choose indicators with roving focus", async ({ page }) => {
  const { root } = await openCarousel(page, "rtl");
  const dunes = root.getByRole("tab", { name: "Dunes" });
  const glacier = root.getByRole("tab", { name: "Glacier" });
  const canyon = root.getByRole("tab", { name: "Canyon" });
  await dunes.focus();
  await dunes.press("ArrowLeft");
  await expect(glacier).toBeFocused();
  await expect(glacier).toHaveAttribute("tabindex", "0");
  await expect(glacier).toHaveAttribute("aria-selected", "true");

  await glacier.press("End");
  await expect(canyon).toBeFocused();
  await expect(canyon).toHaveAttribute("aria-selected", "true");
  await dunes.tap();
  await expect(dunes).toHaveAttribute("aria-selected", "true");
});

test("fade rotation pauses on hover and hidden documents and stops on keyboard focus", async ({
  page,
}) => {
  await page.clock.install();
  const { root, viewport } = await openCarousel(page, "fade");
  const status = root.getByRole("status");
  await viewport.hover();
  await page.clock.runFor(1500);
  await expect(status).toHaveText("Dunes");

  await page.mouse.move(0, 0);
  await page.clock.runFor(1300);
  await expect(status).toHaveText("Glacier");

  const setHidden = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { configurable: true, value });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);

  await setHidden(true);
  await page.clock.runFor(2500);
  await expect(status).toHaveText("Glacier");
  await setHidden(false);
  await page.keyboard.press("Tab");
  const play = root.getByRole("button", { name: "Play slideshow" });
  await expect(play).toBeVisible();
  await expect(root).not.toHaveAttribute("data-playing");
  await page.clock.runFor(2500);
  await expect(status).toHaveText("Glacier");

  await play.press("Enter");
  await expect(root).toHaveAttribute("data-playing", "");
  await page.clock.runFor(1300);
  await expect(status).toHaveText("Pines");
  await root.getByRole("button", { name: "Pause slideshow" }).tap();
  await expect(root).not.toHaveAttribute("data-playing");
});

test("finite autoplay stops at its final slide", async ({ page }) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root } = await openCarousel(page, "fade-finite");
  await page.clock.runFor(10_000);
  await expect(root.getByRole("status")).toHaveText("Canyon");
  await expect(root.getByRole("button", { name: "Next photo" })).toBeDisabled();
  await expect(root.getByRole("button", { name: "Play slideshow" })).toBeVisible();
});

test("reduced motion stops initial playback and eliminates the fade transition", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { root, viewport } = await openCarousel(page, "fade");
  await expect(root.getByRole("button", { name: "Play slideshow" })).toBeVisible();
  await root.getByRole("button", { name: "Next photo" }).tap();
  const selected = viewport.getByRole("group", { name: "Glacier" });
  await expect(selected).toHaveCSS("transition-duration", "0s");
  await expect(selected).toHaveCSS("opacity", "1");
  await expect(root).not.toHaveAttribute("data-settling");
});

test("a wall-display slideshow keeps its nodes and model-driven flags through 500 rotations", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { viewport } = await openCarousel(page, "fade");

  const initial = await viewport.evaluate((element) => {
    const track = element.firstElementChild;

    if (track === null) throw new Error("Missing track");

    const nodes = Array.from(track.children);

    const attributes = () =>
      nodes.map((slide) =>
        ["data-selected", "data-in-view", "data-near", "inert", "aria-hidden"].map((name) =>
          slide.getAttribute(name),
        ),
      );

    let cycles = 0;

    const observer = new MutationObserver((records) => {
      cycles += records.filter((record) => record.oldValue === null).length;
    });

    observer.observe(track, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-selected"],
      attributeOldValue: true,
    });

    const snapshot = () => ({
      cycles,
      attributes: attributes(),
      sameNodes:
        nodes.length === track.children.length &&
        nodes.every((node, index) => node === track.children[index]),
    });

    Object.defineProperty(track, "snapshotCarousel", { value: snapshot });

    return snapshot();
  });

  await page.clock.runFor(504 * 1260 + 10);

  const end = await viewport.evaluate((element) => {
    const result = Object.getOwnPropertyDescriptor(element.firstElementChild, "snapshotCarousel");

    return result?.value();
  });

  expect(end.cycles).toBe(504);
  expect(end.sameNodes).toBe(true);
  expect(end.attributes).toEqual(initial.attributes);
});

test("dragging a carousel nested in a Pager keeps the outer page still", async ({ page }) => {
  await page.goto(`${workbenchURL}CarouselInPager/nested?bare`);
  const outer = page.getByRole("region", { name: "Outer Pager" });
  const carousel = outer.getByRole("region", { name: "Photo carousel" });
  await expect(outer.getByRole("heading", { name: "Page 1" })).toBeVisible({ timeout: 20_000 });
  await drag(page, carousel.getByRole("group", { name: "Photos" }), "mouse", -0.42, true);
  await expect(carousel.getByRole("status")).toHaveText("Glacier");
  await expect(outer.getByRole("heading", { name: "Page 1" })).toBeVisible();
  await expect(outer).not.toHaveAttribute("data-swiping");

  const heading = outer.getByRole("heading", { name: "Page 1" });
  const carouselSlide = carousel.getByRole("group", { name: "Glacier" });
  await expect(carousel).not.toHaveAttribute("data-settling");

  const box = await heading.boundingBox();

  if (box === null) throw new Error("Pager heading is missing");
  const x = box.x + box.width * 0.6;
  const y = box.y + box.height * 0.5;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - box.width * 0.35, y, { steps: 8 });
  await expect(outer).toHaveAttribute("data-swiping", "");
  await expect(carouselSlide).toHaveAttribute("data-selected", "");
  await expect(carousel).not.toHaveAttribute("data-swiping");
  await page.mouse.up();
  await expect(outer.getByRole("heading", { name: "Page 2" })).toBeVisible();
});

test("clicking a thumbnail updates the separate controlled main carousel", async ({ page }) => {
  const { root } = await openCarousel(page, "synced");
  const strip = page.getByRole("region", { name: "Thumbnails" });
  await strip.getByRole("button", { name: "Pines" }).tap();
  await expect(root.getByRole("status")).toHaveText("Pines");
  await expect(strip.getByRole("button", { name: "Pines" })).toHaveAttribute(
    "aria-current",
    "true",
  );
});
