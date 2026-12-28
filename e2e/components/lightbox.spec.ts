import { expect, test } from "../support/browser-test.ts";
import type { Locator, Page } from "@playwright/test";
import { workbenchURL } from "../../playwright.config.ts";

async function gallery(page: Page, variant = "gallery") {
  await page.goto(`${workbenchURL}LightboxExample/${variant}?bare`);
  const thumbnail = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(thumbnail("Dunes")).toBeVisible({ timeout: 20_000 });

  return {
    thumbnail,
    dialog: page.getByRole("dialog", { name: "Family photos" }),
    root: page.locator("[data-lightbox-root]"),
  };
}

async function openGallery(page: Page, variant?: string) {
  const result = await gallery(page, variant);
  await result.thumbnail("Dunes").click();
  await expect(result.dialog.getByRole("button", { name: "Close viewer" })).toBeVisible();
  await expect(result.root).not.toHaveAttribute("data-lightbox-transition");

  return result;
}

test("base styles give viewer controls 44px touch targets", async ({ page }) => {
  const { dialog } = await openGallery(page);

  for (const name of ["Close viewer", "Previous photo", "Next photo", "Zoom in", "Zoom out"]) {
    const control = dialog.getByRole("button", { name, exact: true });

    await control.evaluate((button) => {
      button.style.removeProperty("min-inline-size");
      button.style.removeProperty("min-block-size");
    });

    await expect(control).toHaveCSS("min-width", "44px");
    await expect(control).toHaveCSS("min-height", "44px");
  }
});

const viewportOf = (dialog: Locator) => dialog.locator("[data-lightbox-viewport]");

const photoOf = (dialog: Locator) => dialog.locator("[data-selected] [data-lightbox-photo]");

const zoomOf = (dialog: Locator) =>
  photoOf(dialog).evaluate((node) => Number(node.style.getPropertyValue("--lightbox-zoom")));

async function controlWheel(page: Page, at: { x: number; y: number }, delta: number) {
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, delta);
  await page.keyboard.up("Control");
}

async function centerOf(locator: Locator) {
  const box = (await locator.boundingBox())!;

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Capture the photo animation at creation, even if it finishes between sampled frames. */
async function photoTransition(
  page: Page,
  click: () => Promise<void>,
  phase: "opening" | "closing",
) {
  const probe = await page.evaluateHandle((phase) => {
    const animate = Element.prototype.animate;
    const started = Promise.withResolvers<Animation | null>();
    const timer = window.setTimeout(() => started.resolve(null), 5000);

    Element.prototype.animate = function (this: Element, ...args: Parameters<Element["animate"]>) {
      const animation = animate.apply(this, args);

      if (
        this.hasAttribute("data-lightbox-photo") &&
        this.closest(`[data-lightbox-transition="${phase}"]`)
      ) {
        Element.prototype.animate = animate;
        animation.pause();
        started.resolve(animation);
      }

      return animation;
    };

    return {
      started: started.promise,
      restore: () => {
        Element.prototype.animate = animate;
        window.clearTimeout(timer);
      },
    };
  }, phase);

  try {
    await click();

    return await probe.evaluate(async ({ started }, phase) => {
      const animation = await started;
      const effect = animation?.effect;

      if (animation === null || !(effect instanceof KeyframeEffect) || effect.target === null)
        throw new Error(`The ${phase} photo animation did not start`);

      await animation.ready;

      if (phase === "opening") animation.currentTime = 0;
      else animation.finish();
      const { x, y, width, height } = effect.target.getBoundingClientRect();

      if (phase === "opening") animation.finish();

      return { x, y, width, height };
    }, phase);
  } finally {
    await probe.evaluate(({ restore }) => restore());
    await probe.dispose();
  }
}

/** Transformed rects can be rounded differently from the thumbnail's layout rect. */
function expectThumbnailRect(
  photo: { x: number; y: number; width: number; height: number },
  thumbnail: { x: number; y: number; width: number; height: number },
) {
  for (const side of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(photo[side] - thumbnail[side]), side).toBeLessThan(1.5);
  }
}

for (const variant of ["gallery", "thumbnail-strip"]) {
  test(`${variant} animates from the pressed thumbnail and back to the current thumbnail`, async ({
    page,
  }) => {
    const { thumbnail, dialog, root } = await gallery(page, variant);
    const original = (await thumbnail("Glacier").boundingBox())!;

    const opening = await photoTransition(
      page,
      () => thumbnail("Glacier").dispatchEvent("click"),
      "opening",
    );

    expectThumbnailRect(opening, original);
    await expect(root).not.toHaveAttribute("data-lightbox-transition");

    if (variant === "thumbnail-strip") {
      await expect(dialog).toHaveAttribute("id", "family-lightbox");
      await expect(
        page.getByRole("button", { name: "Glacier", includeHidden: true }),
      ).toHaveAttribute("aria-controls", "family-lightbox");
    }

    const next = dialog.getByRole("button", { name: "Next photo" });
    await next.click();
    await expect(dialog.getByRole("status")).toHaveText("Photo 3 of 3");
    const viewport = await centerOf(viewportOf(dialog));
    await expect
      .poll(async () => Math.abs((await centerOf(photoOf(dialog))).x - viewport.x))
      .toBeLessThan(1.5);
    await expect(dialog.getByRole("region")).not.toHaveAttribute("data-settling");

    const closingTarget = (await page
      .getByRole("button", { name: "Pines", includeHidden: true })
      .boundingBox())!;

    const closing = await photoTransition(
      page,
      () => dialog.getByRole("button", { name: "Close viewer" }).dispatchEvent("click"),
      "closing",
    );

    expectThumbnailRect(closing, closingTarget);
    await expect(dialog).toHaveCount(0);
    await expect(thumbnail("Pines")).toBeFocused();
  });
}

test("escape, close button and backdrop dismiss, with fallback focus and reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { thumbnail, dialog, root } = await gallery(page, "missing-trigger");

  for (const reason of ["escape", "button", "backdrop"]) {
    await thumbnail("Dunes").click();
    await expect(dialog.getByRole("button", { name: "Close viewer" })).toBeVisible();
    await expect(root).not.toHaveAttribute("data-lightbox-transition");
    await dialog.getByRole("button", { name: "Next photo" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Photo 2 of 3");

    if (reason === "escape") await page.keyboard.press("Escape");
    else if (reason === "button")
      await dialog.getByRole("button", { name: "Close viewer" }).click();
    else await page.mouse.click(4, 4);

    await expect(page.getByText("Closed by " + reason)).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect(thumbnail("Dunes")).toBeFocused();
  }
});

test("a two-finger pinch keeps the image point under the fingers and never pages", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Two-finger pinch requires Chromium CDP");
  const { dialog } = await openGallery(page);
  const fitted = (await photoOf(dialog).boundingBox())!;
  const area = (await viewportOf(dialog).boundingBox())!;
  const x = fitted.x + fitted.width / 2 + (fitted.width * 2 - area.width > 60 ? 30 : 0);
  const y = fitted.y + fitted.height / 2 + (fitted.height * 2 - area.height > 40 ? 20 : 0);
  const client = await page.context().newCDPSession(page);

  try {
    const pinch = (type: "touchStart" | "touchMove", half: number) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: [
          { x: x - half, y, id: 0 },
          { x: x + half, y, id: 1 },
        ],
      });

    await pinch("touchStart", 35);
    await pinch("touchMove", 70);
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => zoomOf(dialog)).toBeCloseTo(2, 1);
    const zoomed = (await photoOf(dialog).boundingBox())!;
    expect(zoomed.x + ((x - fitted.x) / fitted.width) * zoomed.width).toBeCloseTo(x, 0);
    expect(zoomed.y + ((y - fitted.y) / fitted.height) * zoomed.height).toBeCloseTo(y, 0);
    await expect(dialog.getByRole("status")).toBeEmpty();
    await expect(dialog.getByRole("group", { name: "Dunes" })).toHaveAttribute("data-selected", "");
  } finally {
    await client.detach();
  }
});

test("double-tap on Chromium or double-click with a mouse toggles focal zoom", async ({
  page,
  browserName,
}) => {
  const { dialog } = await openGallery(page);
  const { x, y } = await centerOf(photoOf(dialog));

  for (const expected of [2, 1]) {
    if (browserName === "chromium") {
      await page.touchscreen.tap(x, y);
      await page.touchscreen.tap(x, y);
    } else {
      await page.mouse.dblclick(x, y);
    }

    await expect.poll(() => zoomOf(dialog)).toBe(expected);
  }
});

test("control-wheel zooms at the cursor and panning settles against the image edges", async ({
  page,
}) => {
  const { dialog } = await openGallery(page);
  const viewport = viewportOf(dialog);
  const area = (await viewport.boundingBox())!;
  const center = await centerOf(viewport);
  await controlWheel(page, { x: center.x + 20, y: center.y }, -220);
  await expect.poll(() => zoomOf(dialog)).toBeGreaterThan(1);
  await expect(dialog.getByRole("button", { name: "Zoom out" })).toBeEnabled();

  const panX = () =>
    photoOf(dialog).evaluate((node) =>
      Number.parseFloat(node.style.getPropertyValue("--lightbox-pan-x")),
    );

  expect(await panX()).toBeLessThan(0);
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(area.x + 4, center.y, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const image = (await photoOf(dialog).boundingBox())!;

      return Math.abs(image.x + image.width - area.x - area.width);
    })
    .toBeLessThan(1.5);

  await viewport.dispatchEvent("wheel", { deltaX: area.width, bubbles: true, cancelable: true });
  await expect(dialog.getByRole("group", { name: "Dunes" })).toHaveAttribute("data-selected", "");
  await expect(dialog.getByRole("status")).toBeEmpty();

  await dialog.getByRole("button", { name: "Next photo" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Photo 2 of 3");
  await expect.poll(() => zoomOf(dialog)).toBe(1);
  await expect(dialog.getByRole("button", { name: "Zoom out" })).toBeDisabled();
});

test("short downward drags return to fit and long drags dismiss", async ({ page, browserName }) => {
  const { dialog, root } = await openGallery(page);
  const viewport = viewportOf(dialog);
  const area = (await viewport.boundingBox())!;
  const { x, y } = await centerOf(viewport);

  const progress = () =>
    root.evaluate((node) => Number(node.style.getPropertyValue("--lightbox-dismiss-progress")));

  const client = browserName === "chromium" ? await page.context().newCDPSession(page) : undefined;

  try {
    for (const travel of [area.height * 0.08, area.height * 0.33]) {
      if (client !== undefined) {
        await client.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y }],
        });
        await client.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: y + travel }],
        });
      } else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + travel);
      }

      await expect.poll(progress).toBeGreaterThan(0);
      await page.waitForTimeout(100);

      if (client !== undefined)
        await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      else await page.mouse.up();

      if (travel < area.height * 0.22) {
        await expect.poll(progress).toBe(0);
        await expect(dialog.getByRole("button", { name: "Close viewer" })).toBeVisible();
      }
    }

    await expect(page.getByText("Closed by swipe")).toBeVisible();
    await expect(dialog).toHaveCount(0);
  } finally {
    await client?.detach();
  }
});

test("keyboard zoom reaches its limits, resets, and arrows page", async ({ page }) => {
  const { dialog } = await openGallery(page);
  const close = dialog.getByRole("button", { name: "Close viewer" });
  const zoomIn = dialog.getByRole("button", { name: "Zoom in" });
  await close.focus();
  await page.keyboard.press("+");
  await expect.poll(() => zoomOf(dialog)).toBe(1.5);
  await page.keyboard.press("-");
  await expect.poll(() => zoomOf(dialog)).toBe(1);
  await zoomIn.click();
  await expect.poll(() => zoomOf(dialog)).toBe(1.5);

  for (let press = 0; press < 4; press++) await page.keyboard.press("+");

  await expect(zoomIn).toBeDisabled();
  await close.focus();
  await page.keyboard.press("0");
  await expect.poll(() => zoomOf(dialog)).toBe(1);
  await expect(zoomIn).toBeEnabled();
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("status")).toHaveText("Photo 2 of 3");
  await expect(dialog.getByRole("group", { name: "Glacier" })).toHaveAttribute("data-selected", "");
});

test("fit mode hands horizontal scrolling to Carousel", async ({ page }) => {
  const { dialog } = await openGallery(page);
  const viewport = viewportOf(dialog);
  const width = (await viewport.boundingBox())!.width;
  await viewport.dispatchEvent("wheel", { deltaX: width * 0.6, bubbles: true, cancelable: true });
  await expect(dialog.getByRole("status")).toHaveText("Photo 2 of 3");
  await expect(dialog.getByRole("group", { name: "Glacier" })).toHaveAttribute("data-selected", "");
});

test("repeated open and close cycles keep node and listener counts flat", async ({
  page,
  browserName,
}) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  const { thumbnail, dialog } = await gallery(page);
  const close = dialog.getByRole("button", { name: "Close viewer" });
  const trigger = thumbnail("Dunes");

  const cycle = async () => {
    await trigger.dispatchEvent("click");
    await close.dispatchEvent("click");

    for (let frame = 0; frame < 20; frame++) {
      await page.clock.runFor(16);

      if ((await page.locator("[data-lightbox-root]").count()) === 0) return;
    }

    throw new Error("The dialog did not unmount after closing");
  };

  for (let warmup = 0; warmup < 4; warmup++) await cycle();

  const client = browserName === "chromium" ? await page.context().newCDPSession(page) : undefined;

  const counters = async () => {
    if (client !== undefined) {
      await client.send("HeapProfiler.collectGarbage");

      return client.send("Memory.getDOMCounters");
    }

    return { nodes: await page.locator("*").count() };
  };

  try {
    const before = await counters();

    const cycles = process.env["E2E_MATRIX"] === "quick" ? 12 : 200;

    for (let iteration = 0; iteration < cycles; iteration++) await cycle();

    expect(await counters()).toEqual(before);
    await expect(trigger).toBeFocused();
  } finally {
    await client?.detach();
  }
});

test("cancelling a zoomed pan leaves the next Close tap active", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Touch cancellation requires Chromium CDP");
  const { dialog } = await openGallery(page);
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => zoomOf(dialog)).toBeGreaterThan(1);
  const { x, y } = await centerOf(photoOf(dialog));
  const client = await page.context().newCDPSession(page);

  try {
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + 80, y }],
    });
    await expect
      .poll(() =>
        photoOf(dialog).evaluate((node) =>
          Number.parseFloat(node.style.getPropertyValue("--lightbox-pan-x")),
        ),
      )
      .toBeGreaterThan(0);
    await client.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await dialog.getByRole("button", { name: "Close viewer" }).tap();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("Closed by button")).toBeVisible();
  } finally {
    await client.detach();
  }
});

test("a horizontal wheel over a button cannot page a zoomed photo", async ({ page }) => {
  const { dialog } = await openGallery(page, "interactive-photo");
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => zoomOf(dialog)).toBeGreaterThan(1);
  await page.clock.install();
  const button = dialog.getByRole("button", { name: "Photo action 0" });
  const width = (await viewportOf(dialog).boundingBox())!.width;

  await button.dispatchEvent("wheel", { deltaX: width * 0.6, bubbles: true, cancelable: true });
  await expect(dialog.getByRole("region")).not.toHaveAttribute("data-swiping");
  await page.clock.runFor(150);
  await expect(dialog.getByRole("group", { name: "Dunes" })).toHaveAttribute("data-selected", "");
  await button.tap();
  await expect(dialog.getByRole("button", { name: "Photo action 1" })).toBeVisible();
});

test("a horizontal touch swipe starting on a button cannot page a zoomed photo", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Touch swipe requires Chromium CDP");
  const { dialog } = await openGallery(page, "interactive-photo");
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => zoomOf(dialog)).toBeGreaterThan(1);
  const button = dialog.getByRole("button", { name: "Photo action 0" });
  const { x, y } = await centerOf(button);
  const width = (await viewportOf(dialog).boundingBox())!.width;
  const client = await page.context().newCDPSession(page);

  try {
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x - width * 0.5, y }],
    });
    await expect(dialog.getByRole("region")).not.toHaveAttribute("data-swiping");
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(dialog.getByRole("group", { name: "Dunes" })).toHaveAttribute("data-selected", "");
  } finally {
    await client.detach();
  }
});

test("a two-finger pinch keeps zooming after a third finger lifts", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Three-finger touch requires Chromium CDP");
  const { dialog } = await openGallery(page);
  const { x, y } = await centerOf(photoOf(dialog));
  const client = await page.context().newCDPSession(page);

  const pair = (half: number) => [
    { x: x - half, y, id: 0 },
    { x: x + half, y, id: 1 },
  ];

  const third = { x, y: y + 90, id: 2 };

  try {
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pair(40) });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [...pair(40), third],
    });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [...pair(52), third],
    });
    await expect.poll(() => zoomOf(dialog)).toBeCloseTo(1.3, 1);
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [third] });
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pair(72) });
    await expect.poll(() => zoomOf(dialog)).toBeCloseTo(1.8, 1);
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(dialog.getByRole("group", { name: "Dunes" })).toHaveAttribute("data-selected", "");
  } finally {
    await client.detach();
  }
});
