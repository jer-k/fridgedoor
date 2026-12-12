import { expect, test, type Page } from "@playwright/test";
import { contrast } from "../support/contrast.ts";

function displaySettings(page: Page) {
  const panel = page.getByRole("region", { name: "Display" });

  return {
    id: panel.getByText(/^[0-9a-f-]{36}$/u),
    launch: panel.getByRole("combobox", { name: "Open from home" }),
    density: panel.getByRole("combobox", { name: "Home layout" }),
    idle: panel.getByRole("switch", { name: "Return to Today when idle" }),
  };
}

test("starts from per-browser preferences and preserves explicit links and task views", async ({
  page,
  browser,
}) => {
  await page.goto("/settings");
  const display = displaySettings(page);
  await expect(display.launch).toHaveValue("tasks");
  await expect(display.density).toHaveValue("standard");

  await display.launch.selectOption("today");
  await expect(display.launch).toBeEnabled();
  await display.density.selectOption("wall");
  await expect(display.density).toBeEnabled();
  const id = await display.id.innerText();

  await page.goto("/?view=by-time-of-day");
  await expect(page).toHaveURL(/\/today\?view=by-time-of-day&density=wall$/u);
  await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();

  await page.goto("/calendar?date=2026-12-12&calendarView=week");
  await expect(page).toHaveURL(/\/calendar\?date=2026-12-12&calendarView=week$/u);

  await page.goto("/settings");
  await expect(display.id).toHaveText(id);
  await expect(display.launch).toHaveValue("today");
  await expect(display.density).toHaveValue("wall");

  const separateInstallation = await browser.newContext();

  try {
    const other = await separateInstallation.newPage();
    const origin = new URL(page.url()).origin;
    await other.goto(origin);
    await expect(other).toHaveURL(/\/tasks(?:\?.*)?$/u);
    await other.goto(`${origin}/settings`);
    const otherDisplay = displaySettings(other);
    await expect(otherDisplay.id).toBeVisible();
    expect(await otherDisplay.id.innerText()).not.toBe(id);
    await expect(otherDisplay.launch).toHaveValue("tasks");
    await expect(otherDisplay.density).toHaveValue("standard");
  } finally {
    await separateInstallation.close();
  }
});

test("reflects direct saves in tabs of the same installation and launches from the offline cache", async ({
  page,
  request,
  context,
}) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("fridgedoor.display-id") === null) {
      localStorage.setItem("fridgedoor.wall-idle-return", "true");
    }
  });
  await page.goto("/settings");
  const display = displaySettings(page);
  await expect(display.id).toBeVisible();
  await expect(display.id).toHaveText(/^[0-9a-f-]{36}$/u);
  await expect(display.idle).toBeChecked();

  const other = await context.newPage();

  try {
    await other.goto("/settings");
    const otherDisplay = displaySettings(other);
    const id = await display.id.innerText();
    await expect(otherDisplay.id).toHaveText(id);

    const endpoint = `/api/displays/${id}`;
    const response = await request.get(endpoint);
    expect(response.ok()).toBe(true);
    const current: unknown = await response.json();
    expect(current).toMatchObject({ version: 1, wallIdleReturn: true });

    const saved = await request.put(endpoint, {
      data: { version: 1, launch: "calendar", density: "wall", wallIdleReturn: false },
    });

    expect(saved.ok()).toBe(true);

    for (const view of [display, otherDisplay]) {
      await expect(view.launch).toHaveValue("calendar");
      await expect(view.density).toHaveValue("wall");
      await expect(view.idle).not.toBeChecked();
    }

    await page.route("**/api/displays/*", (route) => route.abort());
    await page.goto("/");
    await expect(page).toHaveURL(/\/calendar\?density=wall$/u);
  } finally {
    await other.close();
  }
});

test("disables idle return on an open wall page after a direct API write", async ({
  page,
  request,
}) => {
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1_000);
  await page.goto("/settings");
  const display = displaySettings(page);
  const endpoint = `/api/displays/${await display.id.innerText()}`;
  const details = { launch: "calendar", density: "wall" };

  const enabled = await request.put(endpoint, {
    data: { ...details, version: 0, wallIdleReturn: true },
  });

  await expect(enabled).toBeOK();
  await expect(display.idle).toBeChecked();

  await page.goto("/tasks?density=wall");
  await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
  await page.clock.fastForward(60_000);

  const disabled = await request.put(endpoint, {
    data: { ...details, version: 1, wallIdleReturn: false },
  });

  await expect(disabled).toBeOK();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("fridgedoor.display-preferences")))
    .toContain('"wallIdleReturn":false');
  await page.clock.fastForward(121_000);
  await expect(page).toHaveURL(/\/tasks\?density=wall$/u);
});

test.describe("scheduled dim clock", () => {
  test.use({ timezoneId: "America/Los_Angeles", locale: "en-US" });

  test("saves local hours, dims Today, wakes in place, and follows live saves", async ({
    page,
    request,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    const now = Date.parse("2026-12-12T06:10:00Z");
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 1_000);
    await page.goto("/settings");

    const panel = page.getByRole("region", { name: "Dim clock" });
    const toggle = panel.getByRole("switch", { name: "Enable dim clock" });
    const start = panel.getByLabel("Start time");
    const end = panel.getByLabel("End time");
    const save = panel.getByRole("button", { name: "Save schedule" });
    await expect(toggle).toBeEnabled();
    await expect(toggle).not.toBeChecked();
    await expect(start).toHaveValue("22:00");
    await expect(end).toHaveValue("07:00");

    await toggle.click();
    await start.fill("21:45");
    await end.fill("21:45");
    await expect(save).toBeDisabled();
    await end.fill("06:30");
    await save.click();
    await expect(save).toBeDisabled();

    const id = await displaySettings(page).id.innerText();
    const endpoint = `/api/displays/${id}/night-schedule`;
    await expect
      .poll(async () => (await request.get(endpoint)).json())
      .toMatchObject({
        version: 1,
        enabled: true,
        start: "21:45",
        end: "06:30",
      });

    const today = "/today?view=by-person&density=wall";
    await page.addInitScript(() => {
      document.addEventListener(
        "readystatechange",
        () => {
          const browser: Window = window;
          const schedule = browser.setTimeout.bind(browser);
          let idleDeadlines = 0;

          browser.setTimeout = (callback, delay, ...args) => {
            const timer = schedule(callback, delay, ...args);

            if (delay === 120_000)
              document.documentElement.dataset["e2eIdleDeadlines"] = String(++idleDeadlines);

            return timer;
          };
        },
        { once: true },
      );
    });
    await page.goto(today);
    await expect(page.locator("[data-idle-zone]")).toBeVisible();

    const heading = page.getByRole("heading", { name: "Today", level: 1 });
    const wake = page.getByRole("button", { name: "Wake display" });

    /** The idle zone can render before Effect registers the deadline with the paused clock. */
    const waitForIdleDeadline = (count: number) =>
      expect(page.locator("html")).toHaveAttribute("data-e2e-idle-deadlines", String(count));

    await expect(heading).toBeVisible();
    await waitForIdleDeadline(1);
    await page.clock.runFor(119_000);
    await expect(wake).toBeHidden();
    await page.clock.runFor(2_000);
    await expect(wake).toBeVisible();
    await expect(page.getByRole("timer", { name: /Local time, 10:12/u })).toBeVisible();
    await expect(page).toHaveURL(today);

    const clock = page.locator(".wall-night-clock");
    const light = await contrast(clock);
    expect(light.lightInk).toBe(true);
    expect(light.ratio).toBeGreaterThanOrEqual(4.5);
    await page.emulateMedia({ colorScheme: "dark" });
    expect(await contrast(clock)).toEqual(light);

    const timersAfterWake = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/kitchen-timers" &&
        response.request().method() === "GET",
    );

    await page.keyboard.press("Tab");
    expect((await timersAfterWake).ok()).toBe(true);
    await expect(wake).toBeHidden();
    await expect(heading).toBeVisible();
    await waitForIdleDeadline(2);
    await page.clock.runFor(151_000);
    await expect(wake).toBeVisible();
    await wake.tap();
    await expect(heading).toBeVisible();
    await expect(page).toHaveURL(today);

    await waitForIdleDeadline(3);
    await page.clock.runFor(151_000);
    await expect(wake).toBeVisible();

    const disabled = await request.put(endpoint, {
      data: { version: 1, enabled: false, start: "21:45", end: "06:30" },
    });

    await expect(disabled).toBeOK();
    await expect(wake).toBeHidden();
    await expect(heading).toBeVisible();
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(toggle).not.toBeChecked();
  });
});
