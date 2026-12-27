import { expect, type Page } from "@playwright/test";
import { test } from "../support/isolated-household.ts";

for (const path of ["/api/members", "/api/calendars"]) {
  test(`keeps the chores switch still after the first date when one row of people arrives last with ${path}`, async ({
    page,
    emptyHousehold: origin,
  }) => {
    for (const name of ["Ada", "Grace"]) {
      const member = { id: name.toLowerCase(), name, colour: "#27634c" };
      await expect(await page.request.post(`${origin}/api/members`, { data: member })).toBeOK();
    }

    const gate = Promise.withResolvers<void>();
    await page.route(`${origin}${path}`, async (route) => {
      await gate.promise;
      await route.continue();
    });
    await page.addInitScript(() => {
      const places = new Set<number>();
      Object.assign(window, { switchPlaces: places });

      const sample = () => {
        const chores = document.querySelector('[role="switch"]');
        const date = document.querySelector(".calendar-page h2")?.textContent;

        if (chores && date !== "Loading date…")
          places.add(Math.round(chores.getBoundingClientRect().top + scrollY));

        requestAnimationFrame(sample);
      };

      requestAnimationFrame(sample);
    });

    await page.goto(`${origin}/calendar`);
    await expect(page.getByRole("button", { name: "Today" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Show chores" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    gate.resolve();
    await expect(page.getByRole("radio", { name: "Ada" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add event" })).toBeVisible();
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );

    expect(await page.evaluate("[...window.switchPlaces]")).toHaveLength(1);
  });
}

/** Keep the page hidden, so its clock doesn't start until the returned function is called. */
async function hidden(page: Page) {
  await page.addInitScript(() => {
    let state = "hidden";
    Object.defineProperty(document, "visibilityState", { get: () => state });
    Object.defineProperty(document, "hidden", { get: () => state === "hidden" });
    Object.assign(window, {
      show() {
        state = "visible";
        document.dispatchEvent(new Event("visibilitychange"));
      },
    });
  });

  return () => page.evaluate("window.show()");
}

test("reads out later dates but not the first", async ({ page, emptyHousehold: origin }) => {
  const show = await hidden(page);
  await page.addInitScript(() => {
    const announced: string[] = [];
    Object.assign(window, { announced });

    new MutationObserver((changes) => {
      for (const { target, addedNodes } of changes) {
        const element = target instanceof Element ? target : target.parentElement;
        const region = element?.closest('.calendar-page [aria-live="polite"][aria-atomic]');

        if (region && ![...addedNodes].includes(region)) announced.push(region.textContent ?? "");
      }
    }).observe(document, { childList: true, characterData: true, subtree: true });
  });

  await page.goto(`${origin}/calendar`);
  await expect(page.getByRole("heading", { name: "Loading date…" })).toBeVisible();
  await show();
  await expect(page.getByRole("button", { name: "Next day" })).toBeEnabled();
  expect(await page.evaluate("window.announced")).toEqual([]);

  await page.getByRole("button", { name: "Next day" }).tap();
  await expect.poll(() => page.evaluate("window.announced.length")).toBeGreaterThan(0);
});

test("keeps focus on Jump to date while the date arrives", async ({
  page,
  emptyHousehold: origin,
}) => {
  const show = await hidden(page);
  await page.goto(`${origin}/calendar`);
  const jump = page.getByRole("button", { name: "Jump to date" });
  await expect(jump).toBeDisabled();
  await jump.focus();
  await show();
  await expect(jump).toBeEnabled();
  await expect(jump).toBeFocused();
});
