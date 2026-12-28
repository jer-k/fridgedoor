import { expect } from "@playwright/test";
import { test } from "../support/isolated-household.ts";

test("keeps focus, the chores switch and the view in place as the calendar arrives", async ({
  page,
  emptyHousehold: origin,
}) => {
  for (const name of ["Ada", "Grace"]) {
    const member = { id: name.toLowerCase(), name, colour: "#27634c" };
    await expect(await page.request.post(`${origin}/api/members`, { data: member })).toBeOK();
  }

  const members = Promise.withResolvers<void>();
  await page.route(`${origin}/api/members`, async (route) => {
    await members.promise;
    await route.continue();
  });
  await page.addInitScript(() => {
    let state = "hidden";
    Object.defineProperty(document, "visibilityState", { get: () => state });
    Object.defineProperty(document, "hidden", { get: () => state === "hidden" });
    const places = new Set<number>();

    Object.assign(window, {
      switchPlaces: places,
      show() {
        state = "visible";
        document.dispatchEvent(new Event("visibilitychange"));
      },
    });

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
  const jump = page.getByRole("button", { name: "Jump to date" });
  await expect(jump).toBeDisabled();
  await jump.focus();
  await page.evaluate("window.show()");
  await expect(jump).toBeEnabled();
  await expect(jump).toBeFocused();
  await page.evaluate(() => document.fonts.ready);
  members.resolve();
  await expect(page.getByRole("radio", { name: "Ada" })).toBeVisible();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

  expect(await page.evaluate("[...window.switchPlaces]")).toHaveLength(1);

  for (const [view, name] of [
    ["month", "Calendar month"],
    ["day", "Calendar day"],
  ] as const) {
    const events = Promise.withResolvers<void>();
    await page.route(`${origin}/api/occurrences?*`, async (route) => {
      await events.promise;
      await route.continue();
    });
    await page.goto(`${origin}/calendar?calendarView=${view}`);
    await page.evaluate("window.show()");
    const loading = page.getByRole("status").filter({ hasText: "Loading events…" });
    await expect(loading).toBeVisible();
    const calendar = page.getByRole("region", { name, exact: true });
    const height = async () => (await calendar.boundingBox())?.height;
    await page.evaluate(() => document.fonts.ready);
    const before = await height();
    events.resolve();
    await expect(loading).toHaveCount(0);
    await expect.poll(height).toBe(before);
    await page.unroute(`${origin}/api/occurrences?*`);
  }
});
