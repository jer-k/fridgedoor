import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";
import { loadWorkbenchTheme } from "../../support/workbench-theme.ts";

const demos = [
  { path: "CarouselDemo/slideshow", region: "Memories slideshow" },
  { path: "CarouselDemo/cards", region: "Recent photos" },
  { path: "CarouselDemo/synced", region: "Recent photos" },
  { path: "AgendaDemo/home", region: "Recent photos" },
  { path: "LightboxDemo/album", region: "Photo viewer" },
] as const;

async function openDemo(page: Page, path: string) {
  await page.goto(`${workbenchURL}${path}?bare`);
  await loadWorkbenchTheme(page, "calendar", "carousel", "lightbox");

  return page.locator("[data-workbench-ready]");
}

async function expectNoOverflow(root: Locator) {
  await expect(root).toBeVisible();
  expect(
    await root.evaluate((node) => ({
      workbench: node.scrollWidth <= node.clientWidth,
      document: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    })),
  ).toEqual({ workbench: true, document: true });
}

async function expectViewportHeight(root: Locator) {
  const demo = root.locator(":is(.photo-demo, .photo-carousel)").first();
  await expect(demo).toBeVisible();
  expect(
    await demo.evaluate((element) => element.getBoundingClientRect().height),
  ).toBeGreaterThanOrEqual(await root.evaluate(() => window.innerHeight));
}

async function countdownStyles(part: Locator) {
  return part.evaluate((element) => {
    const fill = getComputedStyle(element, "::after");

    return {
      content: fill.content,
      duration: fill.animationDuration,
      name: fill.animationName,
      progress: parseFloat(fill.getPropertyValue("--fd-carousel-countdown")) || 0,
    };
  });
}

async function expectLoaded(photo: Locator) {
  await expect
    .poll(() =>
      photo.evaluate((image: HTMLImageElement) => (image.complete ? image.naturalWidth : 0)),
    )
    .toBeGreaterThan(0);
}

async function expectCarouselPhotos(carousel: Locator) {
  const slides = carousel.getByRole("group");

  await expect(slides.first()).toBeInViewport({ ratio: 0.99 });

  for (const slide of await slides.all()) {
    await expect(slide).toBeInViewport({ ratio: 0.99 });
    await expectLoaded(slide.getByRole("img"));
  }
}

async function checkContrast(page: Page, scope: string) {
  const results = await new AxeBuilder({ page })
    .include(scope)
    .withRules("color-contrast")
    .analyze();

  expect(results.violations).toEqual([]);
}

test("shows the countdown only while the slideshow runs", async ({ page }) => {
  const workbench = await openDemo(page, "CarouselDemo/slideshow");
  const carousel = workbench.getByRole("region", { name: "Memories slideshow" });
  const dot = carousel.getByRole("tab", { selected: true }).locator('[data-part="dot"]');
  const pause = carousel.getByRole("button", { name: "Pause slideshow" });

  await carousel.hover();
  await page.mouse.move(-1, -1);

  await expect.poll(async () => (await countdownStyles(dot)).progress).toBeGreaterThan(0);
  expect(await countdownStyles(dot)).toMatchObject({
    content: '""',
    duration: "2s",
    name: /^fd-carousel-countdown-[ab]$/,
  });

  await pause.tap();
  const play = carousel.getByRole("button", { name: "Play slideshow" });
  await expect(play).toBeVisible();
  await expect(carousel).not.toHaveAttribute("data-rotation-cycle");

  expect(await countdownStyles(dot)).toMatchObject({ name: "none", progress: 0 });

  await play.tap();
  await page.mouse.move(-1, -1);
  await expect(carousel).toHaveAttribute("data-rotation-cycle", /^[ab]$/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(carousel).toHaveAttribute("data-rotation-held", "reduced-motion");
  await expect(carousel).not.toHaveAttribute("data-rotation-cycle");

  expect(await countdownStyles(dot)).toMatchObject({ name: "none", progress: 0 });
});

test("keeps the countdown on the rotating outer carousel", async ({ page }) => {
  const workbench = await openDemo(page, "NestedCountdown/slideshow");
  const outer = workbench.getByRole("region", { name: "Outer carousel" });
  const inner = outer.getByRole("region", { name: "Inner carousel" });

  const outerDot = outer
    .getByRole("tablist", { name: "Outer slides" })
    .getByRole("tab", { selected: true })
    .locator('[data-part="dot"]');

  const innerDot = inner.getByRole("tab", { selected: true }).locator('[data-part="dot"]');

  await expect(outer).toHaveAttribute("data-rotation-cycle", /^[ab]$/);
  await expect(inner).not.toHaveAttribute("data-rotation-cycle");
  expect((await countdownStyles(outerDot)).name).toMatch(/^fd-carousel-countdown-[ab]$/);
  expect((await countdownStyles(innerDot)).name).toBe("none");
});

test("reveals the active album thumbnail on a phone @fixed-workbench", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openDemo(page, "LightboxDemo/album");

  const dialog = page.getByRole("dialog", { name: "Photo viewer" });
  const thumbnails = dialog.getByRole("navigation", { name: "Album photos" }).getByRole("button");
  const next = dialog.getByRole("button", { name: "Next photo" });
  const beyondInitialStrip = thumbnails.nth(8);

  await page.getByRole("button", { name: "Mountain reflections" }).click();
  await expect(thumbnails.first()).toHaveAttribute("aria-current", "true");
  await expect(beyondInitialStrip).not.toBeInViewport();

  await next.click();
  await expect(thumbnails.nth(1)).toHaveAttribute("aria-current", "true");
  await next.focus();

  for (let index = 2; index <= 8; index++) {
    await page.keyboard.press("Enter");
    await expect(thumbnails.nth(index)).toHaveAttribute("aria-current", "true");
  }

  await expect(beyondInitialStrip).toBeInViewport({ ratio: 0.99 });
  await expect(next).toBeFocused();
  await dialog.getByRole("button", { name: "Close viewer" }).click();
  await expect(dialog).toBeHidden();

  await page.locator(".photo-album-grid").getByRole("button", { name: "Sunday morning" }).click();
  await expect(thumbnails.last()).toHaveAttribute("aria-current", "true");
  await expect(thumbnails.last()).toBeInViewport({ ratio: 0.99 });
});

for (const demo of demos) {
  const path = demo.path;

  test(`${path} renders real photos without overflow @landscape`, async ({ page }, testInfo) => {
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));

    await page.emulateMedia({ reducedMotion: "reduce" });
    const root = await openDemo(page, path);
    await expectNoOverflow(root);
    await expectViewportHeight(root);

    if (demo.region === "Photo viewer") {
      const trigger = page.getByRole("button", { name: "Mountain reflections", exact: true });
      await expect(trigger).toBeInViewport({ ratio: 0.99 });
      await expectLoaded(trigger.locator("img"));
      await trigger.click();

      const dialog = page.getByRole("dialog", { name: demo.region });
      const close = dialog.getByRole("button", { name: "Close viewer" });

      await expect(close).toBeVisible();
      await expect(dialog).not.toHaveAttribute("data-lightbox-transition");

      for (const button of [
        close,
        ...(await dialog.getByRole("button", { name: /Zoom (in|out)/ }).all()),
      ]) {
        const box = (await button.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }

      const portrait = dialog.getByRole("img", {
        name: "Mountains reflected in a turquoise lake",
      });

      await expect(portrait).toBeInViewport({ ratio: 0.99 });
      await expectLoaded(portrait);
      await expect(portrait).toHaveJSProperty("naturalHeight", 2400);
      await expectNoOverflow(root);

      await dialog.getByRole("button", { name: "Zoom in" }).click();
      await expect(dialog.getByRole("button", { name: "Zoom out" })).toBeEnabled();
      await dialog.getByRole("button", { name: "Next photo" }).click();

      const landscape = dialog.getByRole("img", {
        name: "A person paddling a canoe across a turquoise lake",
      });

      await expect(landscape).toBeInViewport({ ratio: 0.99 });
      await expectLoaded(landscape);
      await expect(landscape).toHaveJSProperty("naturalWidth", 2400);

      if (testInfo.project.name.endsWith("tablet landscape")) {
        await checkContrast(page, "[data-lightbox-root]");
      }

      await close.click();
      await expect(close).toBeHidden();
    } else {
      await expectCarouselPhotos(page.getByRole("region", { name: demo.region }));

      if (demo.path === "CarouselDemo/synced") {
        const thumbnail = page.getByRole("tab", { name: "Biscuit" });
        await thumbnail.click();
        await expect(thumbnail).toHaveAttribute("aria-selected", "true");

        const biscuit = page
          .getByRole("region", { name: demo.region })
          .getByRole("group", { name: "Biscuit", exact: true });

        await expect(biscuit).toHaveAttribute("data-selected", "");
        await expect(biscuit).toBeInViewport({ ratio: 0.99 });
        await expectLoaded(
          biscuit.getByRole("img", { name: "An English bulldog looking to the side" }),
        );
      }

      if (demo.path === "AgendaDemo/home") {
        const event = page.getByRole("button", { name: /Farmers market/ });
        await event.click();
        await expect(event).toHaveAttribute("aria-pressed", "true");
      }

      if (testInfo.project.name.endsWith("tablet landscape")) {
        for (const colorScheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme });
          await checkContrast(page, "[data-workbench-ready]");
        }
      }
    }

    if (testInfo.project.name.endsWith("tablet landscape")) {
      await page.setViewportSize({ width: 360, height: 740 });
      await openDemo(page, path);
      await expectNoOverflow(root);
      await expectViewportHeight(root);

      if (demo.region === "Photo viewer") {
        await page.getByRole("button", { name: "Mountain reflections" }).click();
        await expect(
          page.getByRole("dialog", { name: "Photo viewer" }).getByRole("img", {
            name: "Mountains reflected in a turquoise lake",
          }),
        ).toBeInViewport({ ratio: 0.99 });
        await expectNoOverflow(root);
      } else {
        await expectCarouselPhotos(page.getByRole("region", { name: demo.region }));
      }
    }

    expect(errors).toEqual([]);
  });
}

test("slideshow caption, tabs and controls do not intersect @fixed-workbench", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });

  for (const viewport of [
    { width: 360, height: 740 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport);
    const root = await openDemo(page, "CarouselDemo/slideshow");
    const carousel = root.getByRole("region", { name: "Memories slideshow" });

    const overlays = [
      carousel.getByRole("group").locator('[data-part="caption"]'),
      carousel.getByRole("tablist", { name: "Choose a photo" }),
      carousel.locator(".photo-carousel-controls"),
    ];

    const boxes = [];

    for (const overlay of overlays) {
      await expect(overlay).toBeInViewport({ ratio: 1 });
      boxes.push((await overlay.boundingBox())!);
    }

    for (const [index, first] of boxes.entries()) {
      for (const second of boxes.slice(index + 1)) {
        const overlap =
          first.x < second.x + second.width &&
          first.x + first.width > second.x &&
          first.y < second.y + second.height &&
          first.y + first.height > second.y;

        expect(overlap).toBe(false);
      }
    }
  }
});

test("theme and density inherit independently @fixed-workbench", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const root = await openDemo(page, "AgendaDemo/home");
  const carousel = root.getByRole("region", { name: "Recent photos" });
  const agenda = root.getByRole("region", { name: "Agenda" });
  const next = carousel.getByRole("button", { name: "Next photo" });
  const market = agenda.getByRole("button", { name: /Farmers market/ });

  const html = page.locator("html");
  await html.evaluate((element) => {
    element.dataset.density = "standard";
  });
  await expect(next).toHaveCSS("min-width", "44px");
  await expect(market).toHaveCSS("min-height", "44px");

  await html.evaluate((html) => {
    html.dataset.theme = "dark";
    html.dataset.density = "wall";
  });

  await expect(agenda).toHaveCSS("color-scheme", "dark");
  await expect(next).toHaveCSS("min-width", "56px");
  await expect(market).toHaveCSS("min-height", "56px");

  await agenda.evaluate((element) => {
    element.dataset.theme = "light";
    element.dataset.density = "standard";
  });

  await expect(agenda).toHaveCSS("color-scheme", "light");
  await expect(market).toHaveCSS("min-height", "44px");
  await expect(carousel).toHaveCSS("color-scheme", "dark");
});
