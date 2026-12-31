import { expect, test, type Locator, type Page } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

/** All three panels use native scrolling. Exercise each key and both directions across the set. */
const panels = [
  {
    name: "dialog",
    down: "PageDown",
    up: "PageUp",
    path: "DialogExample/longText",
    opener: "Read house rules",
    title: "House rules",
    size: { width: 320, height: 420 },
    previous: "Close",
    next: "Close",
  },
  {
    name: "confirm dialog",
    down: "Space",
    up: "ArrowUp",
    path: "ConfirmDialogExample/long",
    opener: "Delete long list",
    title: "Delete Donaudampfschifffahrtsgesellschaftskapitänskajüte?",
    size: { width: 320, height: 260 },
    previous: "Delete list",
    next: "Cancel",
  },
  {
    name: "sheet",
    down: "ArrowDown",
    up: "ArrowUp",
    path: "LibrarySheetExample/long",
    opener: "See party plan",
    title: "Pool day",
    size: { width: 320, height: 400 },
    previous: "Close",
    next: "Done",
  },
];

/** WebKit can miss a scroll key released in the same frame it was pressed. */
const scrollKey = { delay: 80 };

const tall = { width: 820, height: 1180 };

const open = async (page: Page, path: string, opener: string) => {
  await page.goto(`${workbenchURL}${path}?bare`);
  await page.getByRole("button", { name: opener }).press("Enter");

  const overlay = page.getByRole("dialog").or(page.getByRole("alertdialog"));

  await expect(overlay.locator(":focus")).toBeVisible();

  return overlay;
};

const bodyOf = (overlay: Locator) => overlay.locator(".fd-dialog-body");

const scrolled = (scroller: Locator) => expect.poll(() => scroller.evaluate((n) => n.scrollTop));

const fromEnd = (scroller: Locator) =>
  expect.poll(() => scroller.evaluate((n) => n.scrollHeight - n.clientHeight - n.scrollTop));

const scrollStopped = (scroller: Locator) =>
  scroller.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let last = n.scrollTop;
        let still = 0;

        const sample = () => {
          still = n.scrollTop === last ? still + 1 : 0;
          last = n.scrollTop;

          if (still === 10) resolve();
          else requestAnimationFrame(sample);
        };

        requestAnimationFrame(sample);
      }),
  );

const tabTo = async (page: Page, target: Locator) => {
  await expect(target).toHaveAttribute("tabindex", "0");

  for (let press = 0; press < 4; press += 1) {
    if (await target.evaluate((n) => n === document.activeElement)) break;

    await page.keyboard.press("Tab");
  }

  await expect(target).toBeFocused();
};

for (const panel of panels) {
  test(`scrolls a ${panel.name} with only text from the keyboard`, async ({ page }) => {
    await page.setViewportSize(panel.size);

    const overlay = await open(page, panel.path, panel.opener);
    const body = overlay.getByRole("group", { name: panel.title });

    if (panel.name === "confirm dialog")
      await expect(overlay.getByRole("button", { name: "Cancel" })).toBeFocused();

    await tabTo(page, body);
    await expect(body).toHaveClass(/fd-dialog-body/);
    await expect(body).toHaveCSS("outline-style", "solid");
    await expect(body).toHaveCSS("outline-offset", "-3px");

    await page.keyboard.press(panel.down, scrollKey);
    await scrolled(body).toBeGreaterThan(0);
    await scrollStopped(body);
    await page.keyboard.press("End");
    await fromEnd(body).toBeLessThan(1);
    await scrollStopped(body);
    await page.keyboard.press(panel.up, scrollKey);
    await fromEnd(body).toBeGreaterThan(0);
    await scrollStopped(body);
    await page.keyboard.press("Home");
    await scrolled(body).toBe(0);

    await page.keyboard.press("Tab");
    await expect(overlay.getByRole("button", { name: panel.next })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(body).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(overlay.getByRole("button", { name: panel.previous })).toBeFocused();
  });
}

test("leaves initial focus on the first button past text that scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 280 });
  await page.goto(`${workbenchURL}DialogExample/longLabels?bare`);
  await page.locator("html").evaluate((n) => n.setAttribute("data-density", "wall"));
  await page.getByRole("button", { name: "Move dinner" }).press("Enter");

  const overlay = page.getByRole("dialog");

  await expect(bodyOf(overlay)).toHaveAttribute("tabindex", "0");
  await expect(overlay.getByRole("button", { name: "Keep it on Tuesday evening" })).toBeFocused();
});

test("leaves initial focus on the first button of a very short dialog", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 200 });

  const overlay = await open(page, "DialogExample/longLabels", "Move dinner");
  const button = overlay.getByRole("button", { name: "Keep it on Tuesday evening" });

  await expect(button).toBeFocused();
  await expect(button).toBeInViewport({ ratio: 1 });
  await expect(bodyOf(overlay)).not.toHaveAttribute("tabindex");
});

for (const panel of panels) {
  test(`hands focus to the ${panel.name} title when its content fits`, async ({ page }) => {
    await page.setViewportSize(panel.size);

    const overlay = await open(page, panel.path, panel.opener);
    const body = bodyOf(overlay);
    const title = overlay.getByRole("heading", { name: panel.title });

    await tabTo(page, body);
    await page.setViewportSize(tall);
    await expect(body).not.toHaveAttribute("tabindex");
    await expect(body).not.toHaveAttribute("role");
    await expect(title).toBeFocused();

    await page.setViewportSize(panel.size);
    await expect(body).toHaveAttribute("tabindex", "0");
    await page.keyboard.press("Tab");
    await expect(overlay.locator(":focus")).toBeVisible();
  });
}

test("drops the stop while the content holds a control", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 400 });

  const overlay = await open(page, "LibrarySheetExample/long", "See party plan");
  const body = bodyOf(overlay);

  await tabTo(page, body);
  await body.evaluate((n) => {
    const retry = document.createElement("button");
    retry.textContent = "Retry";
    n.append(retry);
  });
  await expect(body).not.toHaveAttribute("tabindex");
  await expect(body).not.toHaveAttribute("role");
  await expect(overlay.getByRole("heading", { name: "Pool day" })).toBeFocused();

  await body.getByRole("button", { name: "Retry" }).evaluate((n) => n.remove());
  await expect(body).toHaveAttribute("tabindex", "0");
});

test("adds no stop to a form that scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 400 });

  const overlay = await open(page, "LibrarySheetExample/editor", "Edit swim lesson");

  await expect(bodyOf(overlay)).not.toHaveAttribute("tabindex");
  await page.keyboard.press("Tab");
  await expect(overlay.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(overlay.getByRole("textbox", { name: "Title" })).toBeFocused();
});

test("scrolls a very short sheet by its frame", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 400 });

  const overlay = await open(page, "LibrarySheetExample/long", "See party plan");
  const body = bodyOf(overlay);
  const frame = overlay.locator(".fd-sheet-frame");

  await tabTo(page, body);
  await page.setViewportSize({ width: 844, height: 230 });
  await expect(body).not.toHaveAttribute("tabindex");
  await expect(overlay.getByRole("heading", { name: "Pool day" })).toBeFocused();

  await page.keyboard.press("End");
  await fromEnd(frame).toBeLessThan(1);
  await page.keyboard.press("Home");
  await scrolled(frame).toBe(0);
  await page.keyboard.press("ArrowDown");
  await scrolled(frame).toBeGreaterThan(0);
});

test("scrolls a very short dialog by its frame", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 420 });

  const overlay = await open(page, "DialogExample/longText", "Read house rules");
  const body = bodyOf(overlay);
  const frame = overlay.locator(".fd-dialog-frame");
  const names = body.locator("strong");

  await expect(overlay).toHaveAccessibleDescription("For Robin and Taylor.");
  await expect(names).toHaveText(["Robin", "Taylor"]);
  await tabTo(page, body);
  await page.setViewportSize({ width: 844, height: 230 });
  await expect(body).not.toHaveAttribute("tabindex");
  const title = overlay.getByRole("heading", { name: "House rules" });

  await expect(title).toBeFocused();
  await expect(names.first()).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("End");
  await fromEnd(frame).toBeLessThan(1);
  await expect(names.first()).not.toBeInViewport();
  await expect(title).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Home");
  await scrolled(frame).toBe(0);
  await expect(names.first()).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("ArrowDown", scrollKey);
  await scrolled(frame).toBeGreaterThan(0);
});

test("a large calendar title scrolls away without hiding the actions", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`${workbenchURL}CalendarDetailsExample/long?bare`);
  const trigger = page.getByRole("button", { name: "Harvest supper workshop" });
  await trigger.press("Enter");

  const dialog = page.getByRole("dialog");
  const title = dialog.getByRole("heading");
  const close = dialog.getByRole("button", { name: "Close" });
  const location = dialog.getByText(/Community arts center/);

  await expect(title).toBeFocused();
  await expect(location).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expect(close).toBeInViewport({ ratio: 1 });
  await expect(title).toBeFocused();
  await page.keyboard.press("End");
  await fromEnd(bodyOf(dialog)).toBeLessThan(1);
  await expect(dialog.getByText("Oct 18, 2026")).toBeInViewport({ ratio: 1 });
  await expect(location).toBeInViewport({ ratio: 1 });
  await expect(close).toBeInViewport({ ratio: 1 });
  await close.click();
  await expect(trigger).toBeFocused();
});
