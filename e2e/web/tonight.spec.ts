import { expect, test as base } from "../support/browser-test.ts";
import { Schema } from "effect";
import { StoredEvent } from "../../packages/domain/src/calendar.ts";
import { DinnerDay, Meal } from "../../packages/domain/src/dinners.ts";
import { isolatedHousehold } from "../support/isolated-household.ts";

const timeZone = "America/Los_Angeles";

const readEvent = Schema.decodeUnknownSync(StoredEvent);

const readDinner = Schema.decodeUnknownSync(DinnerDay);

const readMeal = Schema.decodeUnknownSync(Meal);

const test = base.extend<{ demoHousehold: string }>({
  demoHousehold: ({ page }, use) => isolatedHousehold(page, use, { demoData: true }),
});

test.use({ timezoneId: timeZone, locale: "en-US" });

test("shows live dinner alongside the wall agenda and opens the selected day on a phone", async ({
  page,
  request,
  demoHousehold,
}) => {
  const familyDinner = await request.get(
    `${demoHousehold}/api/calendars/demo-family-calendar/events/demo-family-dinner`,
  );

  await expect(familyDinner).toBeOK();
  const date = readEvent(await familyDinner.json()).value.event.start.value.slice(0, 10);
  const evening = Temporal.PlainDate.from(date).toZonedDateTime({ timeZone, plainTime: "18:00" });
  const slot = `${demoHousehold}/api/dinners/${date}`;
  const mealId = "demo-bean-tacos";
  const tonight = page.getByRole("link", { name: /^Tonight .* (Meal planner|View recipe)$/ });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(evening.epochMilliseconds);
  await page.route(slot, (route) => route.fulfill({ status: 503 }));
  await page.goto(`${demoHousehold}/today?view=by-person&density=wall`);
  await expect(tonight).toContainText("Couldn’t load dinner");
  await page.unroute(slot);

  const ingredients = ["6 tortillas"];

  const meal = await request.post(`${demoHousehold}/api/meals`, {
    data: { id: mealId, name: "Bean tacos", ingredients },
  });

  await expect(meal).toBeOK();
  await expect(tonight).toContainText("No dinner planned");
  await expect(tonight).toBeInViewport({ ratio: 1 });

  const hero = page.getByRole("heading", { name: "Family dinner", exact: true });
  const illustration = page.locator('img[alt=""][aria-hidden="true"]');
  await expect(hero).toBeInViewport({ ratio: 1 });
  await expect(illustration).toHaveJSProperty("naturalWidth", 480);
  await expect(illustration).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("heading", { name: "Remaining today" })).toBeInViewport({ ratio: 1 });

  const pending = page.getByRole("region", { name: "Chores" }).getByRole("checkbox", {
    checked: false,
  });

  await expect(pending).toHaveCount(5);

  for (const chore of await pending.all()) await expect(chore).toBeInViewport({ ratio: 1 });

  const leftovers = await request.put(slot, {
    data: { version: null, dinner: { kind: "text", text: "Leftovers" } },
  });

  await expect(leftovers).toBeOK();
  await expect(tonight).toContainText("Leftovers");
  await page.getByRole("radio", { name: "Kit" }).tap();
  await expect(page.getByRole("radio", { name: "Kit" })).toBeChecked();
  await expect(tonight).toContainText("Leftovers");

  const planned = await request.put(slot, {
    data: { version: readDinner(await leftovers.json()).version, dinner: { kind: "meal", mealId } },
  });

  await expect(planned).toBeOK();
  await expect(tonight).toContainText("Bean tacos");

  const name = `Spiced ${"bean".repeat(45)} tacos`;

  const renamed = await request.put(`${demoHousehold}/api/meals/${mealId}`, {
    data: { name, version: readMeal(await meal.json()).version, ingredients },
  });

  await expect(renamed).toBeOK();
  await expect(tonight).toContainText(name);

  await page.setViewportSize({ width: 320, height: 700 });
  await expect(tonight).toBeVisible();
  expect((await tonight.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);

  const target = `${demoHousehold}/meals?view=by-person&density=wall&recipe=${mealId}&date=${date}`;
  await tonight.focus();
  await expect(tonight).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(target);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await page.goBack();
  await tonight.tap();
  await expect(page).toHaveURL(target);
});
