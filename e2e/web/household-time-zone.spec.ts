import { expect, type Page, type APIRequestContext } from "@playwright/test";
import { DateValue } from "../../packages/calendar/src/model-entry.ts";
import { OnceSchedule } from "../../packages/domain/src/tasks.ts";
import { pickTimeZone } from "../support/pick-time-zone.ts";
import { failReadsUntilNextClick } from "../support/failed-reads.ts";
import { test } from "../support/isolated-household.ts";

test.use({ locale: "en-US", timezoneId: "Pacific/Honolulu", hasTouch: true });

const eastern = "America/New_York";

async function setZone(
  request: APIRequestContext,
  origin: string,
  timeZone: string | null,
  version: number,
) {
  const saved = await request.put(`${origin}/api/household/time-zone`, {
    data: { timeZone, version },
  });

  await expect(saved).toBeOK();
  expect(await saved.json()).toEqual({ timeZone, version: version + 1 });
}

test("uses the household spring and fall days for calendar, dinner and chore reads", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await setZone(request, emptyHousehold, eastern, 0);
  const queries: URL[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());

    if (url.searchParams.has("timeZone")) queries.push(url);
  });

  for (const [date, from, to] of [
    ["2032-03-14", "2032-03-14T05:00:00Z", "2032-03-15T04:00:00Z"],
    ["2032-11-07", "2032-11-07T04:00:00Z", "2032-11-08T05:00:00Z"],
  ] as const) {
    await page.clock.setFixedTime(new Date(Date.parse(from) + 1000));

    const dinner = page.waitForResponse(
      (response) => new URL(response.url()).pathname === `/api/dinners/${date}` && response.ok(),
    );

    await page.goto(`${emptyHousehold}/today`);
    await dinner;

    for (const path of [
      "/api/occurrences",
      "/api/task-occurrences",
      "/api/departures",
      "/api/departure-preparation",
    ]) {
      await expect
        .poll(() =>
          queries.some(
            (url) =>
              url.pathname === path &&
              url.searchParams.get("from") === from &&
              url.searchParams.get("to") === to,
          ),
        )
        .toBe(true);
    }

    expect(queries.every((url) => url.searchParams.get("timeZone") === eastern)).toBe(true);
  }
});

test("follows a live household date change without redirecting a dinner draft", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await page.clock.setFixedTime(new Date("2032-03-15T04:15:00Z"));
  await page.goto(`${emptyHousehold}/meals`);

  const current = page
    .getByRole("region", { name: "Dinner plan" })
    .locator('time[aria-current="date"]');

  await expect(current).toHaveAttribute("datetime", "2032-03-14");
  await page.getByRole("button", { name: "Add dinner for Sunday, March 14, 2032" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Dinner for Sunday, March 14, 2032" });
  const name = dialog.getByRole("textbox", { name: "Dinner name" });
  await name.fill("Soup with parsley");
  await setZone(request, emptyHousehold, eastern, 0);
  await expect(current).toHaveAttribute("datetime", "2032-03-15");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Soup with parsley");

  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      response.url() === `${emptyHousehold}/api/dinners/2032-03-14`,
  );

  await name.press("Enter");
  expect((await saved).ok()).toBe(true);
  await expect(dialog).toBeHidden();
  await setZone(request, emptyHousehold, null, 1);
  await expect(current).toHaveAttribute("datetime", "2032-03-14");
  await expect(page.getByText("Soup with parsley", { exact: true })).toBeVisible();
});

test("rolls over at the household midnight while the device is still on Sunday", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await setZone(request, emptyHousehold, eastern, 0);
  const midnight = Date.parse("2032-03-15T04:00:00Z");
  await page.clock.install({ time: midnight - 5000 });
  await page.clock.pauseAt(midnight - 1000);
  await page.goto(`${emptyHousehold}/meals`);

  const date = page
    .getByRole("region", { name: "Dinner plan" })
    .locator('time[aria-current="date"]');

  await expect(date).toHaveAttribute("datetime", "2032-03-14");
  await page.clock.runFor(1000);
  await expect(date).toHaveAttribute("datetime", "2032-03-15");
});

test("reviews a live zone change, saves the retained choice and resets device fallback", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1_000);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`${origin}/settings?density=wall`);
  const panel = page.getByRole("region", { name: "Household time zone" });
  const select = panel.getByRole("combobox", { name: "Time zone" });
  const save = panel.getByRole("button", { name: "Save time zone" });
  await expect(select).toBeEnabled();
  await expect(panel).toContainText("Pacific/Honolulu");
  expect(await select.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(
    56,
  );
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const url = `${origin}/api/household/time-zone`;
  await page.route(url, async (route) => {
    started.resolve();
    await release.promise;
    await route.continue();
  });
  await select.focus();
  const refreshed = page.waitForResponse(url);

  try {
    await expect(
      await request.post(`${origin}/api/members`, {
        data: { id: "ada", name: "Ada", colour: "#27634c" },
      }),
    ).toBeOK();
    await started.promise;
    await expect(select).toBeFocused();
    await pickTimeZone(select, "America/Argentina/La_Rioja", { clockPaused: true });
    await expect(panel).toContainText("Selected: America/Argentina/La_Rioja");
    await pickTimeZone(select, eastern, { clockPaused: true });
    await expect(select).toHaveText(eastern);
  } finally {
    release.resolve();
  }

  expect((await refreshed).ok()).toBe(true);
  await expect(save).toBeEnabled();
  await setZone(request, origin, "Asia/Tokyo", 0);
  await expect(panel.getByRole("alert").filter({ hasText: "changed" })).toBeVisible();
  await expect(panel).toContainText("Current household time zone: Asia/Tokyo");
  await expect(select).toHaveText(eastern);
  await expect(save).toBeDisabled();
  await panel.getByRole("button", { name: "Keep my choice" }).tap();
  await expect(save).toBeEnabled();
  await expect(save).toBeFocused();
  await save.press("Enter");
  await expect(panel).toContainText("Current household time zone: America/New_York");
  await expect(select).toBeEnabled();
  await expect(save).toHaveJSProperty("disabled", true);
  await expect(save).not.toBeFocused();
  await pickTimeZone(select, "Use device time zone", { clockPaused: true });
  await save.tap();
  await expect(panel).toContainText("Current time zone on this device: Pacific/Honolulu");
  expect(await (await request.get(`${origin}/api/household/time-zone`)).json()).toEqual({
    timeZone: null,
    version: 3,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("does not fetch a device-local day while the initial zone read is unavailable", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await setZone(request, origin, eastern, 0);
  const url = `${origin}/api/household/time-zone`;
  const reads: string[] = [];
  page.on("request", (request) => {
    const u = new URL(request.url());

    if (u.pathname === "/api/task-occurrences")
      reads.push(u.searchParams.get("timeZone") ?? "missing");
  });
  await page.route(url, (route) => route.fulfill({ status: 503, body: "Unavailable" }));
  const changes = Promise.withResolvers<void>();
  await page.route(`${origin}/api/changes`, async (route) => {
    await changes.promise;
    await route.continue();
  });

  try {
    await page.goto(`${origin}/tasks`);
    const retry = page.getByRole("button", { name: "Try again to load the household time zone" });
    await expect(retry).toBeEnabled();
    expect(reads).toEqual([]);
    await failReadsUntilNextClick(page, "/api/household/time-zone");
    await page.unroute(url);
    await retry.tap();
    await expect.poll(() => reads.length).toBeGreaterThan(0);
    expect(reads.every((zone) => zone === eastern)).toBe(true);
    await expect(retry).toBeHidden();
  } finally {
    changes.resolve();
  }
});

async function holdCompletion(page: Page, request: APIRequestContext, origin: string, day: string) {
  await page.clock.setFixedTime(new Date("2032-03-15T04:15:00Z"));
  await expect(
    await request.post(`${origin}/api/members`, {
      data: { id: "ada", name: "Ada", colour: "#27634c" },
    }),
  ).toBeOK();
  await expect(
    await request.post(`${origin}/api/tasks`, {
      data: {
        id: "plants",
        title: "Water the plants",
        assignees: ["ada"],
        completion: "each",
        position: 0,
        partsOfDay: ["morning"],
        schedule: OnceSchedule.make({ due: DateValue.make({ value: day }) }),
      },
    }),
  ).toBeOK();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const zones: Array<string | null> = [];
  await page.route("**/api/task-completions?*", async (route) => {
    zones.push(new URL(route.request().url()).searchParams.get("timeZone"));
    started.resolve();
    await release.promise;
    await route.continue();
  });

  const rejected = page.waitForResponse(
    (r) => r.url().includes("/api/task-completions?") && r.status() === 409,
  );

  return { release, started, zones, rejected };
}

test("keeps a rejected Today check-off visible when the new zone has already moved the date", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  const { release, started, zones, rejected } = await holdCompletion(
    page,
    request,
    origin,
    "2032-03-14",
  );

  await page.goto(`${origin}/today`);
  const toggle = page.getByRole("checkbox", { name: /Water the plants/ });

  try {
    await toggle.tap();
    await started.promise;
    const moved = page.waitForResponse(`${origin}/api/dinners/2032-03-15`);
    await setZone(request, origin, eastern, 0);
    await moved;
  } finally {
    release.resolve();
  }

  await rejected;
  await expect(page.getByText(/household time zone changed/i)).toBeVisible();
  await expect(toggle).not.toBeChecked();
  expect(zones).toEqual(["Pacific/Honolulu"]);
  const returned = page.waitForResponse(`${origin}/api/dinners/2032-03-14`);
  await setZone(request, origin, null, 1);
  await returned;
  await expect(toggle).toBeEnabled();
  await expect(page.getByText(/household time zone changed/i)).toBeVisible();
  expect(zones).toEqual(["Pacific/Honolulu"]);
  const saved = page.waitForResponse((r) => r.url().includes("/api/task-completions?") && r.ok());
  await toggle.tap();
  await saved;
  await expect(page.getByText(/household time zone changed/i)).toBeHidden();
  await expect(toggle).toHaveCount(0);
  expect(zones).toEqual(["Pacific/Honolulu", "Pacific/Honolulu"]);
});

test("reports a stale routine check-off for the same person even when their new day is empty", async ({
  page,
  request,
  emptyHousehold: origin,
}) => {
  await setZone(request, origin, eastern, 0);

  const { release, started, zones, rejected } = await holdCompletion(
    page,
    request,
    origin,
    "2032-03-15",
  );

  await expect(
    await request.post(`${origin}/api/members`, {
      data: { id: "max", name: "Max", colour: "#6961bd" },
    }),
  ).toBeOK();
  await page.goto(`${origin}/tasks?view=by-time-of-day`);
  await page.getByRole("tab", { name: "My routine", exact: true }).press("Enter");
  const routine = page.getByRole("tabpanel", { name: "My routine" });
  const empty = routine.getByText("You have no personal steps today.");
  const alert = routine.getByRole("alert");
  await routine.getByRole("button", { name: "Ada", exact: true }).tap();
  const mark = routine.getByRole("button", { name: "Mark done: Water the plants" });
  await expect(mark).toBeEnabled();

  try {
    await mark.tap();
    await started.promise;
    await setZone(request, origin, "Pacific/Honolulu", 1);
    await expect(empty).toBeVisible();
  } finally {
    release.resolve();
  }

  await rejected;
  await expect(alert).toContainText(/time zone changed/i);
  await expect(empty).toBeVisible();
  await setZone(request, origin, eastern, 2);
  await expect(mark).toBeEnabled();
  await expect(alert).toContainText(/time zone changed/i);
  await routine.getByRole("button", { name: "Change person" }).tap();
  await routine.getByRole("button", { name: "Max", exact: true }).tap();
  await expect(empty).toBeVisible();
  await expect(alert).toHaveText("");
  expect(zones).toEqual([eastern]);
});
