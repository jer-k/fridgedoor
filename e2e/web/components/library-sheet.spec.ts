import { expect, test, type Locator, type Page } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const sizes = {
  phone: { width: 320, height: 700 },
  side: { width: 844, height: 390 },
  tablet: { width: 820, height: 1180 },
};

/** Gives the page a visual viewport that `keyboard` can shorten, as an on-screen keyboard does. */
const fakeKeyboard = () => {
  const viewport = new EventTarget();
  let covered = 0;

  Object.defineProperties(viewport, {
    width: { get: (): number => window.innerWidth },
    height: { get: (): number => window.innerHeight - covered },
    offsetTop: { get: (): number => 0 },
    scale: { get: (): number => 1 },
  });

  Object.defineProperty(window, "visualViewport", { get: () => viewport });
  window.addEventListener("fake-keyboard", (event) => {
    // SAFETY: only `keyboard` below dispatches this event, always with a number.
    covered = (event as CustomEvent<number>).detail;
    viewport.dispatchEvent(new Event("resize"));
  });
};

const keyboard = (page: Page, height: number) =>
  page.evaluate((detail) => {
    window.dispatchEvent(new CustomEvent("fake-keyboard", { detail }));
  }, height);

const open = async (page: Page, kind: string, trigger: string, density = "standard") => {
  await page.addInitScript(fakeKeyboard);
  await page.goto(`${workbenchURL}LibrarySheetExample/${kind}?bare`);
  await page.getByRole("button", { name: trigger }).waitFor();
  await page.evaluate((value) => {
    document.documentElement.setAttribute("data-density", value);
  }, density);
  await page.getByRole("button", { name: trigger }).click();

  const sheet = page.getByRole("dialog");

  await expect(sheet).toBeVisible();
  await expect(sheet).not.toHaveAttribute("data-starting-style");
  await sheet.evaluate((node) =>
    Promise.all(node.getAnimations().map((animation) => animation.finished)),
  );

  return sheet;
};

/** Whether nothing covers the element's edges and it sits above the keyboard. */
const uncovered = (locator: Locator) =>
  expect
    .poll(() =>
      locator.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const x = box.left + box.width / 2;

        return (
          box.bottom <= (window.visualViewport?.height ?? 0) &&
          [box.top + 2, box.bottom - 2].every((y) => node.contains(document.elementFromPoint(x, y)))
        );
      }),
    )
    .toBe(true);

const box = async (locator: Locator) => {
  const found = await locator.boundingBox();

  if (found === null) throw new Error("Nothing to measure");

  return found;
};

/** Drags by touch from the middle of `from`. Chromium only. */
const swipe = async (page: Page, from: Locator, dx: number, dy: number) => {
  const start = await box(from);
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });

  for (let step = 1; step <= 10; step++) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + (step * dx) / 10, y: y + (step * dy) / 10 }],
    });
  }

  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
};

test.describe("on a phone", () => {
  test.use({ viewport: sizes.phone, hasTouch: true });

  test("sends its form with Enter and its submit button", async ({ page }) => {
    const sheet = await open(page, "rename", "Rename list");
    const name = sheet.getByRole("textbox", { name: "List name" });

    await name.fill("");
    await name.press("Enter");
    await expect(name).toHaveAccessibleDescription("Write something here before saving.");
    await name.fill("Market");
    await name.press("Enter");
    await expect(sheet).toBeHidden();
    await expect(page.getByRole("status")).toHaveText("Closed: 0, refused: 0, saved: 1");

    await page.getByRole("button", { name: "Rename list" }).click();
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Closed: 0, refused: 0, saved: 2");
  });

  test("stays open for an outside press, not for Escape", async ({ page }) => {
    const sheet = await open(page, "rename", "Rename list");

    await page.mouse.click(10, 10);
    await page.touchscreen.tap(10, 10);
    await expect(page.getByRole("status")).toHaveText("Closed: 0, refused: 0");
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("keeps a field and its new error above the keyboard, standard", async ({ page }) => {
    const sheet = await open(page, "editor", "Edit swim lesson", "standard");
    const field = sheet.getByRole("textbox", { name: "What to bring" });

    await field.click();
    await keyboard(page, 300);
    await field.fill("");
    await field.press("Enter");

    await uncovered(field);
    await uncovered(sheet.getByText("Write something here before saving."));
    await uncovered(sheet.getByRole("heading", { name: "Swim lesson" }));
    await uncovered(sheet.getByRole("button", { name: "Save" }));
  });

  test("shows a field with its two-line error whenever both fit", async ({ page }) => {
    const sheet = await open(page, "editor", "Edit swim lesson", "wall");
    const field = sheet.getByRole("textbox", { name: "What to bring" });

    await field.fill("");
    await field.press("Enter");
    await expect(sheet.getByRole("alert")).toBeVisible();

    const hidden: Array<number> = [];
    let fitted = 0;

    for (let height = 290; height <= 410; height += 6) {
      await keyboard(page, 0);
      await keyboard(page, height);

      const { above, below } = await sheet.evaluate(async (node) => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        const edges = (selector: string) => {
          const found = node.querySelector(selector);

          if (found === null) throw new Error(`Nothing matches ${selector}`);

          return found.getBoundingClientRect();
        };

        const body = edges(".fd-dialog-body");
        const keyboardTop = window.visualViewport?.height ?? 0;

        return {
          above: edges("[aria-invalid=true]").top - edges(".fd-sheet-header").bottom,
          below: Math.min(body.bottom, keyboardTop) - edges("[role=alert]").bottom,
        };
      });

      if (above + below < 0) continue;

      fitted += 1;

      if (above < -1 || below < -1) hidden.push(height);
    }

    expect(fitted).toBeGreaterThan(0);
    expect(hidden).toEqual([]);
  });

  test("shows the error of the field that Save sends focus back to", async ({ page }) => {
    const sheet = await open(page, "editor", "Edit swim lesson", "wall");
    const field = sheet.getByRole("textbox", { name: "What to bring" });

    await field.fill("");
    await sheet.getByRole("button", { name: "Save" }).click();

    await expect(field).toBeFocused();
    await uncovered(field);
    await uncovered(sheet.getByText("Write something here before saving."));
  });

  test("settles back after a swipe the caller refuses", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Touch is driven through CDP");

    const sheet = await open(page, "refuses", "See running timers");
    const rest = await box(sheet);

    await swipe(page, sheet.getByRole("heading"), 0, rest.height);
    await expect(sheet.getByRole("status")).toHaveText("Still running. Close requests: 1");
    await expect
      .poll(async () => {
        const { y, height } = await box(sheet);

        return y + height;
      })
      .toBeCloseTo(rest.y + rest.height, 0);
    await expect(sheet).toHaveCSS("translate", "0px");
  });

  test("keeps a swipe from a form field to the field", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Touch is driven through CDP");

    const sheet = await open(page, "rename", "Rename list");
    const name = sheet.getByRole("textbox", { name: "List name" });
    const rest = await box(sheet);

    await swipe(page, name, 0, 500);
    await expect(sheet).toBeVisible();
    expect((await box(sheet)).y).toBeCloseTo(rest.y, 0);

    const field = await box(name);

    await page.mouse.move(field.x + 16, field.y + field.height / 2);
    await page.mouse.down();
    await page.mouse.move(field.x + 100, field.y + field.height / 2 + 200, { steps: 8 });
    await page.mouse.up();

    expect(
      await name.evaluate((node: HTMLInputElement) => node.selectionEnd! - node.selectionStart!),
    ).toBeGreaterThan(0);
    expect((await box(sheet)).y).toBeCloseTo(rest.y, 0);
  });
});

test.describe("on a phone on its side", () => {
  test.use({ viewport: sizes.side, hasTouch: true });

  test("keeps field, error, title and actions reachable, wall", async ({ page }) => {
    const sheet = await open(page, "rename", "Rename list", "wall");
    const field = sheet.getByRole("textbox", { name: "List name" });
    const title = sheet.getByRole("heading", { name: "Rename list" });

    await field.click();
    await keyboard(page, 200);
    await field.fill("");
    await field.press("Enter");

    await uncovered(field);
    await uncovered(sheet.getByText("Write something here before saving."));
    await uncovered(title);

    const save = sheet.getByRole("button", { name: "Save" });

    await save.scrollIntoViewIfNeeded();
    await uncovered(save);
    await uncovered(title);
  });
});

test.describe("on a tablet", () => {
  test.use({ viewport: sizes.tablet, hasTouch: true });

  test("keeps the last field and its error above the keyboard", async ({ page }) => {
    const sheet = await open(page, "editor", "Edit swim lesson", "wall");
    const field = sheet.getByRole("textbox", { name: "What to bring" });

    await field.click();
    await keyboard(page, 400);
    await field.fill("");
    await field.press("Enter");

    await uncovered(field);
    await uncovered(sheet.getByText("Write something here before saving."));
    await uncovered(sheet.getByRole("button", { name: "Save" }));
  });
});

/**
 * Presses "Discard" with `key` and reports the sheet as it was at the moment
 * focus came back to the button that opened it.
 */
const discardAndReturn = async (page: Page, kind: string, key: "Enter" | "Space") => {
  await open(page, kind, "Add task");
  await page.getByRole("button", { name: "Close" }).click();

  const discard = page.getByRole("alertdialog").getByRole("button", { name: "Discard" });

  await discard.focus();
  await page.evaluate(() => {
    document.addEventListener("focusin", ({ target }) => {
      if (!(target instanceof HTMLElement) || target.textContent?.trim() !== "Add task") return;

      const sheet = document.querySelector("[role=dialog]");

      document.body.dataset["returned"] = JSON.stringify({
        sheet: sheet === null ? "gone" : "closing",
        title: sheet?.querySelector("h2")?.textContent ?? null,
      });
    });
  });
  await page.keyboard.press(key);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add task" })).toBeFocused();

  return page.evaluate(() => document.body.dataset["returned"]);
};

for (const key of ["Enter", "Space"] as const) {
  test(`${key} on "Discard" returns focus while the sheet is still closing`, async ({ page }) => {
    const returned = await discardAndReturn(page, "asking", key);

    expect(returned).toBe(JSON.stringify({ sheet: "closing", title: "" }));
  });
}

for (const [kind, after] of [
  ["askingThenClosing", "right after"],
  ["askingThenClosingLater", "shortly after"],
  ["askingThenClosingAfter", "well after"],
] as const) {
  test(`a sheet closed ${after} its question keeps its content`, async ({ page }) => {
    const returned = await discardAndReturn(page, kind, "Enter");

    expect(returned).toBe(JSON.stringify({ sheet: "closing", title: "Add task" }));
  });
}
