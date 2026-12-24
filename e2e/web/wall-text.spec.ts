import { expect, type Page } from "@playwright/test";
import { test } from "../support/isolated-household.ts";

const meal = { id: "soup", name: "Soup", ingredients: ["Stock"], instructions: ["Simmer."] };

async function openReader(page: Page) {
  await page.getByRole("button", { name: "View recipe" }).click();

  return page.getByRole("dialog");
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

const rows = [
  {
    path: "/lists",
    text: (page: Page) =>
      page
        .getByRole("complementary", { name: "Reminders" })
        .getByText("School play", { exact: true }),
    sizes: ["28px", "36px"],
  },
  {
    path: "/meals",
    text: (page: Page) => page.getByRole("heading", { name: "Soup" }),
    sizes: ["30.8px", "36px"],
  },
  {
    path: "/lists",
    text: (page: Page) => page.getByText("Milk", { exact: true }),
    sizes: ["22px", "28px"],
  },
  {
    path: "/lists",
    text: (page: Page) => page.getByRole("heading", { name: "Groceries" }),
    sizes: ["40px", "43px"],
  },
  {
    path: "/meals",
    text: async (page: Page) => (await openReader(page)).getByText("Simmer."),
    sizes: ["22px", "28px"],
  },
  {
    path: "/meals",
    text: async (page: Page) => (await openReader(page)).getByText("Prep time"),
    sizes: ["18px", "23px"],
  },
  {
    path: "/today",
    text: async (page: Page) => {
      await page.getByRole("button", { name: /^Kitchen timers/u }).click();

      return page.getByRole("dialog").getByText("Eggs", { exact: true });
    },
    sizes: ["22px", "28px"],
  },
  {
    path: "/today",
    text: async (page: Page) => {
      await page.getByRole("button", { name: /^View all/u }).click();

      return page.getByRole("dialog").getByText("Bins tonight.");
    },
    sizes: ["22px", "28px"],
  },
] as const;

test("grows page text with the library's only on walls 1280px wide and up", async ({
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

  const check = async (row: (typeof rows)[number], width: number, query: string, size: string) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${emptyHousehold}${row.path}${query}`);
    const text = await row.text(page);
    await expect
      .poll(() => text.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)))
      .toBeCloseTo(parseFloat(size), 2);
  };

  for (const row of rows) {
    await check(row, 1280, "?density=wall", row.sizes[0]);
    await check(row, 1920, "?density=wall", row.sizes[1]);
  }

  const step = rows[4];
  await check(step, 820, "?density=wall", "17px");
  await check(step, 1280, "", "17px");
});
