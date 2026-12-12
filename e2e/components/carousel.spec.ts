import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { workbenchURL } from "../../playwright.config.ts";
import { drag, finishSettle, setReducedMotion } from "../support/browser-interactions.ts";

/**
 * The visible fraction that counts as a whole slide. WebKit's subpixel layout
 * reports a fitting slide at about 0.999, while a clipped one was under 0.6.
 */
const fullyVisible = 0.99;

async function openCarousel(page: Page, variant: string) {
  await page.goto(`${workbenchURL}CarouselExample/${variant}?bare`);
  const root = page.getByRole("region", { name: "Photo carousel" });
  const viewport = root.getByRole("group", { name: "Photos" });
  await expect(root.getByRole("status")).toHaveText("Dunes", { timeout: 20_000 });

  return { root, viewport };
}

/** Fix the spacing of real pointer events so driver latency cannot turn a flick into a drag. */
async function flickCarousel(page: Page, viewport: Locator) {
  const samples = await viewport.evaluateHandle((element) => {
    const rewritten: string[] = [];

    element.addEventListener(
      "pointerdown",
      (down) => {
        if (!(down instanceof PointerEvent) || down.pointerType !== "mouse") return;
        const startTime = down.timeStamp;

        for (const [type, elapsed] of [
          ["pointermove", 16],
          ["pointerup", 32],
        ] as const) {
          window.addEventListener(
            type,
            (event) => {
              if (event.pointerId !== down.pointerId || event.clientX >= down.clientX) return;
              Object.defineProperty(event, "timeStamp", { value: startTime + elapsed });

              if (event.timeStamp === startTime + elapsed) rewritten.push(type);
            },
            { capture: true, once: true },
          );
        }
      },
      { capture: true, once: true },
    );

    return rewritten;
  });

  try {
    await drag(page, viewport, "mouse", -0.45);
    expect(await samples.jsonValue()).toEqual(["pointermove", "pointerup"]);
  } finally {
    await samples.dispose();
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

test("catching a long settle before the first snap releases from the visible slide", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root, viewport } = await openCarousel(page, "catch-settle");
  await page
    .getByRole("region", { name: "Thumbnails" })
    .getByRole("button", { name: "Salt flats" })
    .dispatchEvent("click");
  await expect(root.getByRole("status")).toHaveText("Salt flats");
  await expect(root).toHaveAttribute("data-settling", "");
  await expect(viewport.getByRole("group", { name: "Dunes" })).toHaveAttribute("data-in-view", "");

  await drag(page, viewport, "mouse", -0.3);
  await expect(root.getByRole("status")).toHaveText("Glacier");
  await finishSettle(page, root);
  await expect(viewport.getByRole("group", { name: "Glacier" })).toHaveAttribute(
    "data-in-view",
    "",
  );
});

for (const variant of ["mouse", "skip-snaps"]) {
  test(`a flick respects skipSnaps in the ${variant} case`, async ({ page }) => {
    const { root, viewport } = await openCarousel(page, variant);
    await flickCarousel(page, viewport);

    if (variant === "skip-snaps") {
      await expect(root.getByRole("status")).toHaveText("Glacier");
    } else {
      await expect(root.getByRole("status")).toHaveText("Canyon");
    }
  });
}

test("resizing the cards carousel keeps every card in the current group fully visible", async ({
  page,
}) => {
  await setReducedMotion(page, "reduce");
  const { root, viewport } = await openCarousel(page, "cards");
  const next = root.getByRole("button", { name: "Next photo" });
  const status = root.getByRole("status");
  const glacier = viewport.getByRole("group", { name: "Glacier" });

  await root.evaluate((element) => element.style.setProperty("inline-size", "520px"));
  await expect(root.getByRole("tab")).toHaveCount(3);
  await expect(viewport).toHaveCSS("width", "520px");
  await expect(glacier).toBeInViewport({ ratio: fullyVisible });
  await next.tap();
  await expect(status).toHaveText("Pines");
  await expect(viewport.getByRole("group", { name: "Headland" })).toBeInViewport({
    ratio: fullyVisible,
  });

  await root.getByRole("button", { name: "Previous photo" }).tap();
  await expect(status).toHaveText("Dunes");
  await root.evaluate((element) => element.style.setProperty("inline-size", "350px"));
  await expect(root.getByRole("tab")).toHaveCount(6);
  await expect(viewport).toHaveCSS("width", "350px");
  await next.tap();
  await expect(status).toHaveText("Glacier");
  await expect(glacier).toBeInViewport({ ratio: fullyVisible });
});

test("the photo slide fits on a 360px-wide phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const { root, viewport } = await openCarousel(page, "photo");
  const width = await root.evaluate((element) => getComputedStyle(element).width);

  await expect(viewport).toHaveCSS("width", width);
  await expect(viewport.getByRole("group", { name: "Dunes" })).toBeInViewport({
    ratio: fullyVisible,
  });
});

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

test("a resize during a swipe that makes the selected group the last stop reports the end hold", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root, viewport } = await openCarousel(page, "cards-autoplay");
  await root.evaluate((element) => element.style.setProperty("inline-size", "350px"));
  await expect(root.getByRole("tab")).toHaveCount(6);
  const next = root.getByRole("button", { name: "Next photo" });

  for (let press = 0; press < 3; press++) {
    await next.click();
    await finishSettle(page, root);
  }

  await expect(root.getByRole("status")).toHaveText("Headland");
  await expect(root).not.toHaveAttribute("data-rotation-held");

  const area = await root.boundingBox();
  const box = await viewport.boundingBox();

  if (area === null || box === null) throw new Error("Carousel viewport is missing");
  const x = area.x + area.width * 0.6;
  const y = box.y + box.height * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - area.width * 0.25, y, { steps: 5 });
  await page.clock.runFor(16);
  await expect(root).toHaveAttribute("data-swiping", "");

  await root.evaluate((element) => element.style.setProperty("inline-size", "700px"));
  await expect(root.getByRole("tab")).toHaveCount(2);
  await page.clock.runFor(16);
  await expect(root).toHaveAttribute("data-swiping", "");
  await expect(root).toHaveAttribute("data-rotation-held", "end");
  await page.mouse.up();
  await finishSettle(page, root);
  await expect(root).toHaveAttribute("data-rotation-held", "end");
});

test("looping keeps three slides' worth of viewport covered through wraps and rapid presses", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root, viewport } = await openCarousel(page, "loop");
  await expect(root).toHaveAttribute("data-loop", "");
  const previous = root.getByRole("button", { name: "Previous photo" });
  const next = root.getByRole("button", { name: "Next photo" });
  const status = root.getByRole("status");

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
  await expect(status).toHaveText("Headland");
  await next.tap();
  await expect(status).toHaveText("Dunes");
  await finishSettle(page, root);

  let largestGap = 0;

  const sample = async () => {
    const { gap, offset, settling } = await viewport.evaluate((element) => {
      const track = element.querySelector('[data-part="track"]');

      if (!track) throw new Error("Carousel track is missing");
      const { left, right } = element.getBoundingClientRect();

      const slides = Array.from(track.children, (slide) => slide.getBoundingClientRect()).sort(
        (a, b) => a.left - b.left,
      );

      let edge = left;
      let gap = 0;

      for (const slide of slides) {
        if (slide.right <= edge || slide.left >= right) continue;
        gap = Math.max(gap, slide.left - edge);
        edge = slide.right;
      }

      return {
        gap: Math.max(gap, right - edge),
        offset: track.getBoundingClientRect().left - left,
        settling: element.closest("[data-carousel-root]")?.hasAttribute("data-settling") === true,
      };
    });

    largestGap = Math.max(largestGap, gap);

    return { offset, settling };
  };

  const advanceFrame = async () => {
    await page.clock.runFor(16);

    return sample();
  };

  const press = async (button: Locator, selection: string) => {
    await button.dispatchEvent("click");
    await expect(status).toHaveText(selection);
    await expect(root).toHaveAttribute("data-settling", "");

    return sample();
  };

  const start = await sample();
  expect((await press(previous, "Headland")).offset).toBe(start.offset);
  const firstFrame = await advanceFrame();
  const secondFrame = await advanceFrame();
  expect(firstFrame.offset).toBeGreaterThan(start.offset);
  expect(secondFrame.offset).toBeGreaterThan(firstFrame.offset);
  expect(secondFrame.settling).toBe(true);

  await press(next, "Dunes");
  await advanceFrame();
  expect((await advanceFrame()).settling).toBe(true);

  let { settling } = await press(previous, "Headland");

  for (let count = 0; settling && count < 60; count++) {
    ({ settling } = await advanceFrame());
  }

  expect(settling, "Carousel did not finish settling within 60 frames").toBe(false);
  expect(largestGap).toBeLessThan(1);
  await next.tap();
  await expect(status).toHaveText("Dunes");
  await previous.tap();
  await expect(status).toHaveText("Headland");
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

for (const direction of ["Next", "Previous"]) {
  test(`rapid ${direction} presses keep traveling in one direction through the loop seam`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date(0) });
    await page.clock.pauseAt(new Date(100));
    const { root, viewport } = await openCarousel(page, "loop-three");
    await expect(root).toHaveAttribute("data-loop", "");
    const button = root.getByRole("button", { name: direction + " photo" });

    const names =
      direction === "Next" ? ["Glacier", "Pines", "Dunes"] : ["Pines", "Glacier", "Dunes"];

    for (const name of names) {
      await button.dispatchEvent("click");
      await expect(root.getByRole("status")).toHaveText(name);
    }

    const sign = direction === "Next" ? -1 : 1;
    let previous = 0;
    await expect(root).toHaveAttribute("data-settling", "");

    for (let frame = 0; frame < 60; frame++) {
      await page.clock.runFor(16);

      const { settling, movement, gap, width } = await viewport.evaluate((element) => {
        const track = element.querySelector<HTMLElement>('[data-part="track"]')!;
        const { left, right, width } = element.getBoundingClientRect();

        const slides = Array.from(track.children, (slide) => slide.getBoundingClientRect()).sort(
          (a, b) => a.left - b.left,
        );

        let edge = left;
        let gap = 0;

        for (const slide of slides) {
          if (slide.right <= edge || slide.left >= right) continue;
          gap = Math.max(gap, slide.left - edge);
          edge = slide.right;
        }

        return {
          settling: element.closest("[data-carousel-root]")!.hasAttribute("data-settling"),
          movement: parseFloat(track.style.getPropertyValue("--carousel-movement")),
          gap: Math.max(gap, right - edge),
          width,
        };
      });

      expect(gap).toBeLessThan(0.5);

      if (!settling) {
        expect(previous).toBeGreaterThan(2.99 * width);
        expect(movement).toBe(0);

        return;
      }

      expect(sign * movement).toBeGreaterThanOrEqual(previous);
      previous = sign * movement;
    }

    throw new Error("Carousel did not finish settling within 60 frames");
  });
}

test("the selected indicator tabs to its caption panel and keyboard focus stops rotation", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root, viewport } = await openCarousel(page, "fade");
  const status = root.getByRole("status");
  await expect(status).toHaveAttribute("aria-live", "off");
  await expect(root.locator("[aria-live]")).toHaveCount(1);
  const tab = root.getByRole("tab", { name: "Dunes" });
  await tab.focus();
  await expect(status).toHaveAttribute("aria-live", "polite");
  await root.getByRole("button", { name: "Play slideshow" }).dispatchEvent("click");
  await expect(status).toHaveAttribute("aria-live", "off");
  await expect(tab).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(viewport.getByRole("tabpanel", { name: "Dunes" })).toBeFocused();
  await expect(status).toHaveAttribute("aria-live", "polite");
  await page.clock.runFor(2500);
  await expect(status).toHaveText("Dunes");
});

test("a fade window advances with the index and recentering preserves the selected fade", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root, viewport } = await openCarousel(page, "fade-window");
  const next = root.getByRole("button", { name: "Next photo" });
  const recenter = root.getByRole("button", { name: "Recenter photo window" });
  const pines = viewport.getByRole("group", { name: "Pines", includeHidden: true });
  await expect(viewport.locator("[data-part=slide]")).toHaveCount(3);
  await pines.evaluate((element) => element.setAttribute("data-test-original", ""));
  await next.dispatchEvent("click");
  await expect(root.getByRole("status")).toHaveText("Glacier");
  await finishSettle(page, root);

  await next.dispatchEvent("click");
  await expect(root.getByRole("status")).toHaveText("Pines");
  await expect(root.getByRole("tab", { name: "Dunes" })).toHaveCount(0);
  await expect(root.getByRole("tab", { name: "Headland" })).toBeVisible();
  await expect(root).toHaveAttribute("data-settling", "");
  await page.clock.runFor(150);
  await recenter.dispatchEvent("click");
  await expect(root.getByRole("tab", { name: "Glacier" })).toHaveCount(0);
  await expect(pines).toHaveAttribute("data-test-original", "");
  await expect(pines).toHaveAttribute("data-selected", "");
  await page.clock.runFor(110);
  await expect(root).not.toHaveAttribute("data-settling");

  await recenter.dispatchEvent("click");
  await expect(root.getByRole("tab", { name: "Glacier" })).toBeVisible();
  await expect(pines).toHaveAttribute("data-test-original", "");
  await expect(pines).toHaveAttribute("data-selected", "");
  await expect(root).not.toHaveAttribute("data-settling");
});

test("the CSS countdown restarts after each advance and clears on hover or reduced motion", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root, viewport } = await openCarousel(page, "fade");
  const status = root.getByRole("status");
  const fill = root.locator("[data-carousel-progress] > div");

  await page.clock.runFor(32);
  await expect(root).toHaveAttribute("data-rotation-cycle", /^[ab]$/);
  await expect(fill).toHaveCSS("animation-duration", "1s");
  const first = await root.getAttribute("data-rotation-cycle");
  await expect(fill).toHaveCSS("animation-name", "carousel-progress-" + first);

  for (const name of ["Glacier", "Pines"]) {
    const previous = await root.getAttribute("data-rotation-cycle");
    await page.clock.runFor(1300);
    await expect(status).toHaveText(name);
    await expect(root).toHaveAttribute("data-rotation-cycle", previous === "a" ? "b" : "a");
    await expect(fill).toHaveCSS(
      "animation-name",
      previous === "a" ? "carousel-progress-b" : "carousel-progress-a",
    );
  }

  await viewport.hover();
  await expect(root).not.toHaveAttribute("data-rotation-cycle");
  await expect(fill).toHaveCSS("animation-name", "none");
  await page.clock.runFor(1500);
  await expect(status).toHaveText("Pines");

  await page.mouse.move(0, 0);
  await page.clock.runFor(32);
  await expect(root).toHaveAttribute("data-rotation-cycle", /^[ab]$/);
  await setReducedMotion(page, "reduce");
  await expect(root).toHaveAttribute("data-rotation-held", "reduced-motion");
  await expect(root).not.toHaveAttribute("data-rotation-cycle");
  await expect(fill).toHaveCSS("animation-name", "none");
});

test("fade rotation pauses on hover and hidden documents and stops on keyboard focus", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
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

test("finite autoplay stops at its final slide and resumes after moving back", async ({ page }) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root } = await openCarousel(page, "fade-finite");
  await page.clock.runFor(10_000);
  await expect(root.getByRole("status")).toHaveText("Canyon");
  await expect(root.getByRole("button", { name: "Next photo" })).toBeDisabled();
  await expect(root.getByRole("button", { name: "Pause slideshow" })).toBeVisible();
  await expect(root).toHaveAttribute("data-rotation-held", "end");
  await root.getByRole("button", { name: "Previous photo" }).tap();
  await expect(root.getByRole("status")).toHaveText("Salt flats");
  await expect(root).not.toHaveAttribute("data-rotation-held");
  await page.clock.runFor(1300);
  await expect(root.getByRole("status")).toHaveText("Canyon");
});

test("reduced motion stops initial playback and eliminates the fade transition", async ({
  page,
}) => {
  await setReducedMotion(page, "reduce");
  const { root, viewport } = await openCarousel(page, "fade");
  await expect(root.getByRole("button", { name: "Pause slideshow" })).toBeVisible();
  await expect(root).toHaveAttribute("data-rotation-held", "reduced-motion");
  await root.getByRole("button", { name: "Next photo" }).tap();
  const selected = viewport.getByRole("group", { name: "Glacier" });
  await expect(selected).toHaveCSS("transition-duration", "0s");
  await expect(selected).toHaveCSS("opacity", "1");
  await expect(root).not.toHaveAttribute("data-settling");
});

test("reduced motion stops playback enabled after mounting and reacts to media changes", async ({
  page,
}) => {
  await setReducedMotion(page, "reduce");
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root } = await openCarousel(page, "fade-paused");
  const play = root.getByRole("button", { name: "Play slideshow" });
  await play.dispatchEvent("click");
  await expect(root.getByRole("button", { name: "Pause slideshow" })).toBeVisible();
  await page.clock.runFor(2500);
  await expect(root.getByRole("status")).toHaveText("Dunes");

  const preference = await page.evaluateHandle(() => ({
    changed: new Promise<void>((resolve) => {
      matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => resolve(), {
        once: true,
      });
    }),
  }));

  await setReducedMotion(page, "no-preference");
  await preference.evaluate(({ changed }) => changed);
  await preference.dispose();
  await page.clock.runFor(1300);
  await expect(root.getByRole("status")).toHaveText("Glacier");
  await expect(root).not.toHaveAttribute("data-rotation-held");
  await setReducedMotion(page, "reduce");
  await page.clock.runFor(2500);
  await expect(root.getByRole("status")).toHaveText("Glacier");
});

test("a collapsed carousel suspends rotation and starts a fresh interval when shown", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root, viewport } = await openCarousel(page, "fade");
  const status = root.getByRole("status");

  const resize = await viewport.evaluateHandle(
    (element) =>
      new Promise<(collapsed: boolean) => Promise<void>>((ready) => {
        let onResize = () => ready(setCollapsed);
        const observer = new ResizeObserver(() => onResize());

        const setCollapsed = (collapsed: boolean) =>
          new Promise<void>((resolve) => {
            onResize = () => {
              if (!collapsed) observer.disconnect();
              resolve();
            };

            element.style.display = collapsed ? "none" : "";
          });

        observer.observe(element);
      }),
  );

  const setCollapsed = (collapsed: boolean) =>
    resize.evaluate((set, value) => set(value), collapsed);

  await page.clock.runFor(500);
  await setCollapsed(true);
  await page.clock.runFor(2500);
  await expect(status).toHaveText("Dunes");
  await setCollapsed(false);
  await page.clock.runFor(999);
  await expect(status).toHaveText("Dunes");
  await page.clock.runFor(1);
  await expect(status).toHaveText("Glacier");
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

const movementOf = (viewport: Locator) =>
  viewport.evaluate((element) =>
    parseFloat(
      element
        .querySelector<HTMLElement>('[data-part="track"]')!
        .style.getPropertyValue("--carousel-movement"),
    ),
  );

/** Pointer events can quantize both endpoints of a fractional Playwright drag. */
const pointerTolerance = 1.5;

test("free dragging glides off-snap and accepting the nearest photo keeps the resting offset", async ({
  page,
  browserName,
}) => {
  const { root, viewport } = await openCarousel(page, "free-drag");
  const box = (await viewport.boundingBox())!;

  if (browserName === "chromium") {
    const session = await page.context().newCDPSession(page);
    const x = box.x + box.width * 0.6;
    const y = box.y + box.height / 2;
    const time = Date.now() / 1000;

    try {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
        timestamp: time,
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x - 0.14 * box.width, y }],
        timestamp: time + 0.032,
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
        timestamp: time + 0.048,
      });
    } finally {
      await session.detach();
    }
  } else {
    await drag(page, viewport, "mouse", -0.72, true);
  }

  await expect(root.getByRole("status")).toHaveText("Glacier");
  await expect(root).not.toHaveAttribute("data-settling");
  const offset = await movementOf(viewport);
  expect(offset).toBeLessThan(-box.width * 0.6);
  expect(offset).toBeGreaterThan(-box.width * 0.95);

  await root.getByRole("button", { name: "Next photo" }).click();
  await expect(root.getByRole("status")).toHaveText("Pines");
  await expect.poll(() => movementOf(viewport)).toBeCloseTo(-box.width * 2, 0);
  await expect(root).not.toHaveAttribute("data-settling");
});

test("a free glide rebounds at a finite end and a new press catches motion in place", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root, viewport } = await openCarousel(page, "free-drag");
  await drag(page, viewport, "mouse", 0.2);
  await expect(root).toHaveAttribute("data-settling", "");
  expect(await movementOf(viewport)).toBeGreaterThan(0);
  await finishSettle(page, root);
  expect(await movementOf(viewport)).toBe(0);

  await drag(page, viewport, "mouse", -0.13);
  await expect(root).toHaveAttribute("data-settling", "");
  await page.clock.runFor(32);
  const caught = await movementOf(viewport);
  const box = (await viewport.boundingBox())!;
  expect(caught).toBeLessThan(-box.width * 0.13);

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await finishSettle(page, root);
  expect(await movementOf(viewport)).toBe(caught);
  await page.mouse.up();
});

test("auto height follows intersecting slides and handles an image loading without moving the track", async ({
  page,
}) => {
  const { root, viewport } = await openCarousel(page, "auto-height");
  await expect(viewport).toHaveCSS("height", "120px");
  const box = (await viewport.boundingBox())!;
  const x = box.x + box.width * 0.6;
  const y = box.y + 60;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - box.width * 0.45, y);
  await expect(viewport).toHaveCSS("height", "152px");
  expect(Math.abs((await movementOf(viewport)) + box.width * 0.45)).toBeLessThan(pointerTolerance);
  await page.mouse.up();

  await expect(root.getByRole("status")).toHaveText("Glacier");
  await expect.poll(() => movementOf(viewport)).toBeCloseTo(-box.width, 0);
  await expect(root).not.toHaveAttribute("data-settling");
  const offset = await movementOf(viewport);

  await root.getByRole("button", { name: "Load taller photo" }).click();
  await expect(viewport).toHaveCSS("height", "248px");
  expect(await movementOf(viewport)).toBe(offset);
});

for (const [variant, renders, selection] of [
  ["free-drag-delayed", 1, "Glacier"],
  ["free-drag-deferred", 3, "Glacier"],
  ["free-drag-refused", 3, "Dunes"],
] as const) {
  test(`${variant} preserves the off-snap rest through later renders`, async ({ page }) => {
    const { root, viewport } = await openCarousel(page, variant);
    const box = (await viewport.boundingBox())!;
    const status = root.getByRole("status");
    await drag(page, viewport, "mouse", -0.7, true);

    const advance = root.getByRole("button", { name: /Advance swipe response/ });
    await expect(advance).toBeEnabled();
    await expect(status).toHaveText("Dunes");
    const rest = await movementOf(viewport);
    expect(Math.abs(rest + box.width * 0.7)).toBeLessThan(pointerTolerance);

    for (let render = 1; render <= renders; render++) {
      await advance.click();
      await expect(advance).toHaveText("Advance swipe response " + render);
      await expect(status).toHaveText(render < renders ? "Dunes" : selection);
      await expect(root).not.toHaveAttribute("data-settling");
      expect(await movementOf(viewport)).toBe(rest);
    }
  });
}

test("releasing a caught glide without a drag selects the nearest photo in place", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root, viewport } = await openCarousel(page, "free-drag");
  const box = (await viewport.boundingBox())!;
  await drag(page, viewport, "mouse", -0.55);
  await expect(root).toHaveAttribute("data-settling", "");
  const caught = await movementOf(viewport);
  expect(caught / box.width).toBeCloseTo(-0.55, 2);

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await finishSettle(page, root);
  await expect(root.getByRole("status")).toHaveText("Dunes");
  await page.mouse.up();
  await expect(root.getByRole("status")).toHaveText("Glacier");
  expect(await movementOf(viewport)).toBe(caught);
});

test("resizing during a free glide selects the nearest photo at the rebased offset", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  const { root, viewport } = await openCarousel(page, "free-drag");
  const box = (await viewport.boundingBox())!;
  await drag(page, viewport, "mouse", -0.55);
  await expect(root).toHaveAttribute("data-settling", "");
  const rest = await movementOf(viewport);
  const width = box.width * 0.8;

  await viewport.evaluate(
    (element, width) =>
      new Promise<void>((resolve) => {
        const observer = new ResizeObserver(() => {
          observer.disconnect();
          resolve();
        });

        observer.observe(element);
        element.style.inlineSize = width + "px";
      }),
    width,
  );
  await finishSettle(page, root);
  await expect(root.getByRole("status")).toHaveText("Glacier");
  expect((await movementOf(viewport)) / width).toBeCloseTo(rest / box.width, 2);
});
