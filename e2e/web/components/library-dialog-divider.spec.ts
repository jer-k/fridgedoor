import { expect, test, type Page } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const panels = [
  {
    name: "dialog",
    path: "DialogExample/long",
    opener: "Plan the party",
    standard: { width: 320, height: 568 },
    wall: { width: 1920, height: 1080 },
  },
  {
    name: "confirm dialog",
    path: "ConfirmDialogExample/long",
    opener: "Delete long list",
    standard: { width: 320, height: 260 },
    wall: { width: 420, height: 440 },
  },
  {
    name: "sheet",
    path: "LibrarySheetExample/long",
    opener: "See party plan",
    standard: { width: 320, height: 568 },
    wall: { width: 1920, height: 700 },
  },
  {
    name: "sheet without actions",
    path: "LibrarySheetExample/elsewhere",
    opener: "See packing list",
    standard: { width: 320, height: 180 },
    wall: { width: 420, height: 220 },
  },
];

/** Colors the divider on every load, since a cold Vite server can reload the page. */
const paintDivider = (page: Page) =>
  page.addInitScript(() =>
    addEventListener("DOMContentLoaded", () =>
      document.documentElement.style.setProperty("--fd-orchard-line", "rgb(255, 0, 255)"),
    ),
  );

async function settled(page: Page) {
  const dialog = page.getByRole("dialog").or(page.getByRole("alertdialog"));

  await expect(dialog).not.toHaveAttribute("data-starting-style");
  await dialog.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
}

/** Where the divider's color is painted, as distances above the body's clipping edge. */
async function paintedLine(page: Page) {
  const body = page.locator(".fd-dialog-body");

  const box = await body.evaluate((element) => {
    const { left, width, bottom } = element.getBoundingClientRect();
    const top = Math.floor(bottom) - 40;

    return { x: left, y: top, width, height: Math.min(44, window.innerHeight - top), bottom };
  });

  const image = await page.screenshot({ clip: box, scale: "css" });

  const rows = await page.evaluate(
    async (source) => {
      const picture = new Image();
      picture.src = source;
      await picture.decode();

      const canvas = document.createElement("canvas");
      canvas.width = picture.width;
      canvas.height = picture.height;

      const context = canvas.getContext("2d")!;
      context.drawImage(picture, 0, 0);

      return Array.from({ length: picture.height }, (_, y) => {
        const { data } = context.getImageData(0, y, picture.width, 1);
        let magenta = 0;

        for (let at = 0; at < data.length; at += 4) {
          if (data[at]! > 200 && data[at + 1]! < 80 && data[at + 2]! > 200) magenta += 1;
        }

        return magenta > picture.width / 2 ? y : -1;
      }).filter((y) => y >= 0);
    },
    `data:image/png;base64,${image.toString("base64")}`,
  );

  return rows.map((row) => Math.round(box.bottom) - (box.y + row));
}

const scrollBack = (page: Page, fromEnd: number) =>
  page.locator(".fd-dialog-body").evaluate(async (element, distance) => {
    element.scrollTop = element.scrollHeight - element.clientHeight - distance;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, fromEnd);

for (const panel of panels) {
  for (const density of ["standard", "wall"] as const) {
    test(`keeps the ${density} ${panel.name} divider on the clipping edge`, async ({ page }) => {
      await page.setViewportSize(panel[density]);
      await paintDivider(page);
      await page.goto(`${workbenchURL}${panel.path}?bare`);
      await page.locator("html").evaluate((element, value) => {
        element.dataset["density"] = value;
      }, density);
      await page.getByRole("button", { name: panel.opener }).click();

      const body = page.locator(".fd-dialog-body");
      await expect(body).toBeVisible();
      await settled(page);

      const timelines = await page.evaluate(() => CSS.supports("animation-timeline: scroll()"));
      test.skip(!timelines, "This engine has no scroll timelines, so it draws no divider");

      const range = await body.evaluate((element) => element.scrollHeight - element.clientHeight);
      expect(range, "the body must scroll for this check to mean anything").toBeGreaterThan(30);

      await scrollBack(page, Math.round(range / 2));
      await expect.poll(() => paintedLine(page), "part way through").toEqual([1]);

      for (let distance = 12; distance > 0; distance -= 1) {
        await scrollBack(page, distance);

        const line = await paintedLine(page);

        expect(
          line.filter((above) => above !== 1),
          `${distance}px from the end, a line off the edge`,
        ).toEqual([]);
      }

      await scrollBack(page, 0);
      await expect.poll(() => paintedLine(page), "at the end").toEqual([]);
    });
  }
}

test("draws no divider when the content fits", async ({ page }) => {
  await paintDivider(page);
  await page.goto(`${workbenchURL}LibrarySheetExample/content?bare`);
  await page.getByRole("button", { name: "See kitchen timers" }).click();
  await settled(page);
  await expect.poll(() => paintedLine(page)).toEqual([]);
});
