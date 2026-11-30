import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { workbenchURL } from "../playwright.config.ts";

const looks = ["gallery", "ambient", "fridge-door"] as const;

const demos = [
  { path: "CarouselDemo/slideshow", region: "Memories slideshow" },
  { path: "CarouselDemo/cards", region: "Recent photos" },
  { path: "CarouselDemo/synced", region: "Recent photos" },
  { path: "AgendaDemo/home", region: "Recent photos" },
  { path: "LightboxDemo/album", region: "Photo viewer" },
] as const;

async function openDemo(page: Page, path: string) {
  await page.goto(`${workbenchURL}${path}?bare`);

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

for (const look of looks) {
  for (const demo of demos) {
    const path = `${demo.path}-${look}`;

    test(`${path} renders real photos without overflow`, async ({ page }, testInfo) => {
      const errors: Error[] = [];
      page.on("pageerror", (error) => errors.push(error));

      const root = await openDemo(page, path);
      await expectNoOverflow(root);

      if (demo.region === "Photo viewer") {
        const trigger = page.getByRole("button", { name: "Mountain reflections", exact: true });
        await expect(trigger).toBeInViewport({ ratio: 0.99 });
        await expectLoaded(trigger.locator("img"));
        await trigger.click();

        const dialog = page.getByRole("dialog", { name: demo.region });
        const close = dialog.getByRole("button", { name: "Close viewer" });

        await expect(close).toBeVisible();
        await expect(dialog).not.toHaveAttribute("data-lightbox-transition");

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
          await expectCarouselPhotos(page.getByRole("region", { name: demo.region }));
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
}

test("looks inherit independently from theme and density", async ({ page }) => {
  const root = await openDemo(page, "AgendaDemo/home-gallery");
  const carousel = root.getByRole("region", { name: "Recent photos" });
  const agenda = root.getByRole("region", { name: "Agenda" });
  const next = carousel.getByRole("button", { name: "Next photo" });
  const market = agenda.getByRole("button", { name: /Farmers market/ });

  await root.getByRole("main").evaluate((element) => element.removeAttribute("data-look"));
  await carousel.evaluate((element) => element.removeAttribute("data-look"));
  await expect(carousel).toHaveCSS("font-family", "Inter, system-ui, sans-serif");
  await expect(agenda).toHaveCSS("font-family", "Inter, system-ui, sans-serif");

  await page.locator("html").evaluate((html) => {
    html.dataset.look = "ambient";
    html.dataset.theme = "dark";
    html.dataset.density = "wall";
  });

  await expect(carousel).toHaveCSS("font-family", "Figtree, system-ui, sans-serif");
  await expect(agenda).toHaveCSS("font-family", "Figtree, system-ui, sans-serif");
  await expect(agenda).toHaveCSS("color-scheme", "dark");
  await expect(next).toHaveCSS("min-width", "56px");
  await expect(market).toHaveCSS("min-height", "56px");

  await agenda.evaluate((element) => {
    element.dataset.look = "fridge-door";
    element.dataset.theme = "light";
    element.dataset.density = "standard";
  });

  await expect(agenda).toHaveCSS("font-family", "Nunito, system-ui, sans-serif");
  await expect(agenda).toHaveCSS("color-scheme", "light");
  await expect(market).toHaveCSS("min-height", "44px");
  await expect(carousel).toHaveCSS("color-scheme", "dark");
});
