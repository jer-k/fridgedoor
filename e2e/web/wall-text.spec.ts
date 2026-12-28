import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "../support/isolated-household.ts";

const meal = { id: "soup", name: "Soup", ingredients: ["Stock"], instructions: ["Simmer."] };

async function openReader(page: Page) {
  await page.getByRole("link", { name: "View recipe" }).click();

  return page.getByRole("region", { name: "Recipe" });
}

async function showReminder(page: Page) {
  await page.route(/\/reminders\/settings/u, (route) =>
    route.fulfill({
      json: {
        id: new URL(route.request().url()).pathname.split("/")[3],
        version: 1,
        enabled: true,
        eventLeadMinutes: 15,
        departures: true,
        chores: true,
        quietHours: null,
      },
    }),
  );
  await page.route(/\/reminders(?:\?|$)/u, (route) =>
    route.fulfill({
      json: {
        timeZone: "UTC",
        quiet: false,
        items: [
          {
            reminderId: "a".repeat(64),
            version: null,
            kind: "event",
            title: "School play",
            dueAt: "2026-01-05T17:00:00Z",
            allowedDuringQuietHours: true,
            appearedAt: null,
            expiresAt: null,
            chore: null,
          },
        ],
      },
    }),
  );
}

async function fontSize(text: Locator, pixels: number) {
  await expect
    .poll(() => text.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)), {
      message: `Font size of ${text} at ${text.page().viewportSize()?.width}px`,
    })
    .toBeCloseTo(pixels, 2);
}

async function wallSizes(
  page: Page,
  ...samples: [text: Locator, at1280: number, at1920: number][]
) {
  await page.setViewportSize({ width: 1280, height: 900 });

  for (const [text, at1280] of samples) await fontSize(text, at1280);

  await page.setViewportSize({ width: 1920, height: 900 });

  for (const [text, , at1920] of samples) await fontSize(text, at1920);
}

test("grows page text with the library's only on walls 1280px wide and up @fixed-app", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const post = async (path: string, options: Parameters<typeof request.post>[1]) =>
    expect(await request.post(`${emptyHousehold}/api/${path}`, options)).toBeOK();

  await post("lists", { data: { id: "groceries", name: "Groceries" } });
  await post("lists/groceries/items", { data: { id: "milk", text: "Milk" } });
  await post("meals", { data: meal });
  await post("kitchen-timers", {
    data: { id: "22222222-2222-4222-8222-222222222222", name: "Eggs", durationMs: 3_600_000 },
  });
  await post("announcements", { data: { id: "bins", text: "Bins tonight." } });
  await showReminder(page);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${emptyHousehold}/lists?density=wall`);
  const reminders = page.getByRole("complementary", { name: "Reminders" });
  await wallSizes(
    page,
    [reminders.getByText("School play", { exact: true }), 28, 36],
    [page.getByText("Milk", { exact: true }), 22, 28],
    [page.getByRole("heading", { name: "Groceries" }), 40, 43],
  );

  await page.goto(`${emptyHousehold}/meals?density=wall`);
  await wallSizes(page, [page.getByRole("heading", { name: "Soup" }), 28, 36]);
  const reader = await openReader(page);
  const step = reader.getByText("Simmer.");
  await wallSizes(page, [step, 22, 28], [reader.getByText("Prep time"), 18, 23]);
  await page.setViewportSize({ width: 820, height: 900 });
  await fontSize(step, 22);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${emptyHousehold}/meals`);
  await fontSize((await openReader(page)).getByText("Simmer."), 16);

  await page.goto(`${emptyHousehold}/today?density=wall`);
  await page.getByRole("button", { name: /^Kitchen timers/u }).click();
  const timers = page.getByRole("dialog", { name: "Kitchen timers" });
  await wallSizes(page, [timers.getByText("Eggs", { exact: true }), 22, 28]);
  await timers.getByRole("button", { name: "Close" }).click();
  await expect(timers).toBeHidden();

  const title = reminders.getByRole("heading", { name: "School play" });
  const today = page.getByRole("heading", { level: 1 });

  await expect(title).toBeVisible();
  await expect(today).toBeVisible();
  await expect
    .poll(
      async () => {
        const left = (text: Locator) =>
          text.evaluate((element) => element.getBoundingClientRect().left);

        return Math.abs((await left(title)) - (await left(today)));
      },
      { message: "The reminder must stay aligned when Today reaches its wall width limit" },
    )
    .toBeLessThan(1);

  await page.getByRole("button", { name: /^View all/u }).click();
  await wallSizes(page, [page.getByRole("dialog").getByText("Bins tonight."), 22, 28]);
});
