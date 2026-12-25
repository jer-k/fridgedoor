import { expect } from "@playwright/test";
import { ZonedValue } from "../../packages/calendar/src/model-entry.ts";
import { isolatedHousehold, test as base } from "../support/isolated-household.ts";

const timeZone = "America/Los_Angeles";

const test = base.extend<{ demoHousehold: string }>({
  demoHousehold: ({ page }, use) => isolatedHousehold(page, use, { demoData: true }),
});

test.use({ locale: "en-US", timezoneId: timeZone });

test("opens every page and Calendar view in a browser without Temporal @phone", async ({
  page,
  request,
  demoHousehold,
}) => {
  const calendars = `${demoHousehold}/api/calendars`;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());

  await expect(
    await request.post(calendars, {
      data: {
        value: { id: "home", name: "Home", colour: "#27634c", timeZone },
        ownerId: null,
        source: "local",
      },
    }),
  ).toBeOK();
  await expect(
    await request.post(`${calendars}/home/events`, {
      data: {
        event: {
          uid: "dentist",
          calendarId: "home",
          title: "Dentist",
          start: ZonedValue.make({ value: `${day}T10:00:00`, timeZone }),
          end: ZonedValue.make({ value: `${day}T11:00:00`, timeZone }),
        },
        overrides: [],
      },
    }),
  ).toBeOK();

  const errors: string[] = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  page.on("console", (entry) => {
    if (entry.type() === "error") errors.push(entry.text());
  });
  await page.addInitScript(() => {
    Reflect.deleteProperty(globalThis, "Temporal");
  });

  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await page.goto(`${demoHousehold}/today`);
  await expect(page.getByRole("heading", { name: "Chores", exact: true })).toBeVisible();

  for (const name of ["Today", "Tasks", "Lists", "Meals", "Settings", "Calendar"]) {
    await navigation.getByRole("link", { name }).tap();
    await expect(page.getByRole("heading", { name, level: 1, exact: true })).toBeVisible();
  }

  await page.getByRole("radio", { name: "Month", exact: true }).tap();
  await expect(page.getByRole("grid").getByText("25", { exact: true }).first()).toBeVisible();

  for (const view of ["Day", "Week", "People", "Agenda"]) {
    await page.getByRole("radio", { name: view, exact: true }).tap();
    await expect(page.getByText("Dentist").first()).toBeVisible();
  }

  await page.getByRole("button", { name: "Add event" }).tap();
  await expect(page.getByRole("dialog", { name: "Add event" })).toBeVisible();
  expect(errors).toEqual([]);
});
