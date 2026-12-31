import { expect, test, type Locator, type Page } from "../support/browser-test.ts";
import {
  defaultTodayWidgets,
  type TodayLayout,
  type TodayLayoutWrite,
  type TodayWidgets,
} from "../../packages/domain/src/displays.ts";
import { Conflict, DatabaseUnavailable } from "../../packages/domain/src/shared.ts";
import { contrast } from "../support/contrast.ts";
import { asked } from "../support/discard-question.ts";
import { failReadsUntilNextClick } from "../support/failed-reads.ts";
import { test as isolatedTest } from "../support/isolated-household.ts";
import { keepHouseholdChangesAlive } from "../support/household-change-clock.ts";
import { settledSheet } from "../support/settled-sheet.ts";
import { customizeTodayButton } from "../support/today-layout.ts";

function displaySettings(page: Page) {
  const panel = page.getByRole("region", { name: "Display" });

  return {
    id: panel.getByText(/^[0-9a-f-]{36}$/u),
    launch: panel.getByRole("combobox", { name: "Open from home" }),
    density: panel.getByRole("combobox", { name: "Home layout" }),
    idle: panel.getByRole("switch", { name: "Return to Today when idle" }),
    idleTarget: panel
      .locator("label")
      .filter({ has: page.getByRole("switch", { name: "Return to Today when idle" }) }),
  };
}

async function pick(page: Page, box: Locator, option: string) {
  await box.click();
  await page.getByRole("listbox").getByRole("option", { name: option, exact: true }).click();
}

test("starts from per-browser preferences and preserves explicit links and task views", async ({
  page,
  browser,
}) => {
  await page.goto("/settings");
  const display = displaySettings(page);
  await expect(display.launch).toHaveText("Tasks");
  await expect(display.density).toHaveText("Standard");
  await expect(display.launch).toBeEnabled();
  await expect
    .poll(async () => (await display.idleTarget.boundingBox())?.height ?? 0)
    .toBeGreaterThanOrEqual(44);
  await expect
    .poll(async () => (await display.launch.boundingBox())?.height ?? 0)
    .toBeGreaterThanOrEqual(44);
  await pick(page, display.launch, "Today");
  await expect(display.launch).toBeEnabled();
  await pick(page, display.density, "Wall");
  await expect(display.density).toBeEnabled();
  const id = await display.id.innerText();

  await page.goto("/?view=by-time-of-day");
  await expect(page).toHaveURL(/\/today\?view=by-time-of-day&density=wall$/u);
  await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings\?view=by-time-of-day&density=wall$/u);
  await expect(page.locator(".app[data-wall]")).toHaveCount(0);
  await expect(display.launch).toHaveText("Today");
  await expect(display.density).toHaveText("Wall");
  await expect(display.launch).toBeEnabled();

  const todayLink = page.getByRole("link", { name: "Today" });

  for (const control of [display.idleTarget, display.launch, display.density, todayLink]) {
    await expect
      .poll(async () => (await control.boundingBox())?.height ?? 0)
      .toBeGreaterThanOrEqual(56);
  }

  await expect(display.launch).toHaveCSS("font-size", "22px");
  await expect(todayLink).toHaveAttribute("href", "/today?view=by-time-of-day&density=wall");

  await page.getByRole("button", { name: "Add countdown" }).click();
  const countdown = page.getByRole("dialog", { name: "New date" });
  await expect
    .poll(async () => (await countdown.getByLabel("Name").boundingBox())?.height ?? 0)
    .toBeGreaterThanOrEqual(56);
  const saveCountdown = countdown.getByRole("button", { name: "Save countdown" });
  await expect
    .poll(async () => (await saveCountdown.boundingBox())?.height ?? 0)
    .toBeGreaterThanOrEqual(56);
  await countdown.getByRole("button", { name: "Cancel" }).click();

  await page.goto("/calendar?date=2026-12-12&calendarView=week");
  await expect(page).toHaveURL(/\/calendar\?date=2026-12-12&calendarView=week$/u);

  await page.goto("/settings");
  await expect(display.id).toHaveText(id);
  await expect(display.launch).toHaveText("Today");
  await expect(display.density).toHaveText("Wall");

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
    await expect(otherDisplay.launch).toHaveText("Tasks");
    await expect(otherDisplay.density).toHaveText("Standard");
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
      await expect(view.launch).toHaveText("Calendar");
      await expect(view.density).toHaveText("Wall");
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
  await keepHouseholdChangesAlive(page);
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
  await page.clock.runFor(60_000);

  const disabled = await request.put(endpoint, {
    data: { ...details, version: 1, wallIdleReturn: false },
  });

  await expect(disabled).toBeOK();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("fridgedoor.display-preferences")))
    .toContain('"wallIdleReturn":false');
  await page.clock.runFor(121_000);
  await expect(page).toHaveURL(/\/tasks\?density=wall$/u);
});

async function pickTime(
  page: Page,
  box: Locator,
  name: string,
  hour: string,
  minute: string,
  period: string,
) {
  await box.click();
  const popup = page.getByRole("dialog", { name });

  for (const [column, value] of [
    ["AM or PM", period],
    ["Hour", hour],
    ["Minute", minute],
  ] as const)
    await popup
      .getByRole("radiogroup", { name: column })
      .getByRole("radio", { name: value, exact: true })
      .click();

  await popup.getByRole("button", { name: "Done" }).click();
  await page.clock.runFor(500);
  await expect(popup).toBeHidden();
  await expect(box).toBeFocused();
}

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
    await keepHouseholdChangesAlive(page);
    await page.goto("/settings");

    const panel = page.getByRole("region", { name: "Dim clock" });
    const toggle = panel.getByRole("checkbox", { name: "Enable dim clock" });
    const start = panel.getByRole("button", { name: /^Start time/u });
    const end = panel.getByRole("button", { name: /^End time/u });
    const save = panel.getByRole("button", { name: "Save schedule" });
    await expect(toggle).toBeEnabled();
    await expect(toggle).not.toBeChecked();
    await expect(start).toHaveText("10:00 PM");
    await expect(end).toHaveText("7:00 AM");

    await toggle.click();
    await pickTime(page, start, "Start time", "9", "45", "PM");
    await pickTime(page, end, "End time", "9", "45", "PM");
    await expect(save).toBeDisabled();
    await pickTime(page, end, "End time", "6", "30", "AM");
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
    const body = page.locator("body");
    const initialOverflow = await body.evaluate((node) => getComputedStyle(node).overflow);
    await waitForIdleDeadline(1);
    await page.clock.runFor(119_000);
    await expect(wake).toBeHidden();
    await page.clock.runFor(2_000);
    await expect(wake).toBeVisible();
    await expect(page.getByRole("timer", { name: /Local time, 10:12/u })).toBeVisible();
    await expect(page).toHaveURL(today);

    await expect(body).toHaveCSS("overflow", "hidden");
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
    await expect(body).toHaveCSS("overflow", initialOverflow);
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

isolatedTest(
  "customizes Today per display and restores the default with an explicit save",
  async ({ browser, browserName, page, request, emptyHousehold }) => {
    await page.goto(`${emptyHousehold}/settings`);
    const id = await displaySettings(page).id.innerText();
    const endpoint = `${emptyHousehold}/api/displays/${id}/today-layout`;
    const url = `${emptyHousehold}/today?density=wall`;

    await page.goto(url);
    const open = customizeTodayButton(page);
    const dialog = page.getByRole("dialog", { name: "Today layout" });
    const save = dialog.getByRole("button", { name: "Save layout" });
    const timers = page.getByRole("button", { name: "Kitchen timers", exact: true });
    const rewards = page.getByRole("region", { name: "Rewards progress" });
    const showRewards = dialog.getByRole("checkbox", { name: "Show Rewards progress" });

    await expect(timers).toBeVisible();
    await expect(rewards).toHaveCount(0);
    await open.tap();
    await settledSheet(dialog);
    const list = dialog.getByRole("list", { name: "Widget order" });
    const rows = list.getByRole("listitem");
    await expect(rows).toHaveCount(10);
    await expect(
      rows.last().getByRole("checkbox", { name: "Show Rewards progress" }),
    ).not.toBeChecked();
    const weather = rows.first();

    for (const target of [
      weather.getByRole("button", { name: "Drag Weather" }),
      weather.getByRole("button", { name: "Move Weather down" }),
      weather.getByRole("radio", { name: "Slim" }),
      weather.getByRole("radio", { name: "Wide" }),
      save,
    ]) {
      const rect = await target.boundingBox();
      expect(rect?.width).toBeGreaterThanOrEqual(56);
      expect(rect?.height).toBeGreaterThanOrEqual(56);
    }

    const show = weather.getByText("Show Weather", { exact: true });

    const hit = await show.evaluate((label) => {
      if (!(label instanceof HTMLElement)) throw new Error("Expected the Weather label");

      const { left, top, width, height } = label.getBoundingClientRect();

      const at = (offset: number) =>
        label.contains(document.elementFromPoint(left + width / 2, top + height / 2 + offset));

      return {
        width: label.offsetWidth,
        height: label.offsetHeight,
        top: at(-27.5),
        bottom: at(27.5),
      };
    });

    expect(hit.width).toBeGreaterThanOrEqual(56);
    expect(hit.height).toBeGreaterThanOrEqual(56);
    expect(hit.top && hit.bottom).toBe(true);

    if (browserName === "chromium") {
      const handle = dialog.getByRole("button", { name: "Drag Weather" });
      const source = await handle.boundingBox();
      const target = await rows.nth(1).boundingBox();

      if (source === null || target === null) throw new Error("Expected the first two widgets");

      const session = await page.context().newCDPSession(page);

      try {
        const start = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
        const end = { x: start.x, y: target.y + target.height * 0.8 };
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(end.x, end.y, { steps: 5 });
        await expect(handle).toHaveAttribute("aria-pressed", "true");
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await expect(dialog).toBeVisible();
        await expect(rows.first()).toContainText("Weather");
        await expect(save).toBeDisabled();

        await session.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [start],
        });
        await expect(handle).toHaveAttribute("aria-pressed", "true");
        await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [end] });
        await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await expect(rows.first()).toContainText("Kitchen timers");
      } finally {
        await session.detach();
      }
    }

    const moveChores = dialog.getByRole("button", { name: "Move Chores up" });
    await moveChores.press("Enter");
    await expect(rows.nth(6)).toContainText("Chores");
    await expect(moveChores).toBeFocused();

    const wide = dialog
      .getByRole("radiogroup", { name: "Chores width" })
      .getByRole("radio", { name: "Wide" });

    await wide.tap();
    await expect(wide).toBeChecked();
    await dialog.getByRole("checkbox", { name: "Show Kitchen timers" }).uncheck();
    await showRewards.check();

    const before: unknown = await (await request.get(endpoint)).json();
    expect(before).toMatchObject({ version: 0, customized: false });

    await save.tap();
    await expect(dialog.getByText("Layout saved for this display.")).toBeVisible();
    await dialog.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(open).toBeFocused();
    await expect(timers).toBeHidden();
    await expect(rewards).toBeVisible();

    const chores = page.getByRole("heading", { name: "Chores", exact: true });
    const agenda = page.getByRole("heading", { name: "Remaining today", exact: true });
    await expect(chores).toBeVisible();
    await expect(agenda).toBeVisible();
    await expect
      .poll(async () => (await chores.boundingBox())?.y)
      .toBeLessThan((await agenda.boundingBox())?.y ?? 0);

    const dinnerCard = page.getByRole("link", { name: /^Tonight .* Meal planner$/u });

    await expect(dinnerCard).toBeVisible();

    const choreCard = page.getByRole("region", { name: "Chores" });
    const agendaCard = page.getByRole("region", { name: "Remaining today" });
    const width = (card: Locator) => card.evaluate((node) => node.getBoundingClientRect().width);

    await expect.poll(() => width(dinnerCard)).toBe(await width(choreCard));
    await expect.poll(() => width(rewards)).toBe(await width(choreCard));

    if ((page.viewportSize()?.width ?? 0) >= 1000) {
      await expect
        .poll(() => width(agendaCard))
        .toBeCloseTo(((await width(choreCard)) - 16) / 2, 0);
    } else if ((page.viewportSize()?.width ?? 0) <= 390) {
      await expect.poll(() => width(agendaCard)).toBe(await width(choreCard));
    }

    const peer = await browser.newContext();

    try {
      const fresh = await peer.newPage();
      await fresh.goto(url);
      await expect(
        fresh.getByRole("button", { name: "Kitchen timers", exact: true }),
      ).toBeVisible();
      await expect(fresh.getByRole("region", { name: "Rewards progress" })).toHaveCount(0);
    } finally {
      await peer.close();
    }

    await page.reload();
    await open.tap();
    await settledSheet(dialog);
    await expect(wide).toBeChecked();
    await expect(dialog.getByRole("checkbox", { name: "Show Kitchen timers" })).not.toBeChecked();
    await expect(showRewards).toBeChecked();

    await dialog.getByRole("button", { name: "Restore defaults" }).tap();
    await expect(dialog.getByText("Default layout ready to save.")).toBeVisible();
    await save.tap();
    await expect(dialog.getByText("Layout saved for this display.")).toBeVisible();
    await dialog.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(timers).toBeVisible();
    await expect(rewards).toHaveCount(0);

    const reset: unknown = await (await request.get(endpoint)).json();
    expect(reset).toMatchObject({ version: 2, customized: false });
  },
);

isolatedTest(
  "keeps a typed timer field focused when its widget first leaves the header",
  async ({ page, request, emptyHousehold }) => {
    const id = "176259a7-da71-45b2-b406-f84add101bc9";
    const endpoint = `${emptyHousehold}/api/displays/${id}/today-layout`;
    await page.addInitScript((id) => localStorage.setItem("fridgedoor.display-id", id), id);
    const dialog = page.getByRole("dialog", { name: "Kitchen timers" });

    const heading = page.getByRole("heading", { name: "Today", level: 1, includeHidden: true });

    const customized = () =>
      heading.evaluate((title) => title.closest("[data-custom-layout]") !== null);

    const settleFocus = () =>
      page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );

    for (const [version, label] of ["Timer name", "Minutes", "Seconds"].entries()) {
      await page.goto(`${emptyHousehold}/today`);
      await page.getByRole("button", { name: "Kitchen timers", exact: true }).tap();
      const field = dialog.getByLabel(label, { exact: true });
      await field.fill("7");
      await expect(field).toBeFocused();

      const change = { version: version * 2, widgets: defaultTodayWidgets };
      await expect(await request.put(endpoint, { data: change })).toBeOK();
      await expect.poll(customized).toBe(true);
      await expect(field).toBeFocused();
      await expect(field).toHaveValue("7");

      const seconds = dialog.getByLabel("Seconds", { exact: true });

      if (label === "Minutes") {
        await field.press("Tab");
        await expect(seconds).toBeFocused();
      } else if (label === "Seconds") {
        await seconds.fill("8");
        await seconds.blur();
        await settleFocus();
        await expect(seconds).not.toBeFocused();
      }

      const reset = { version: version * 2 + 1, widgets: null };
      await expect(await request.put(endpoint, { data: reset })).toBeOK();

      if (label === "Minutes") {
        await expect.poll(customized).toBe(false);
        await expect(seconds).toBeFocused();
        await expect(field).toHaveValue("7");
      } else if (label === "Seconds") {
        await expect.poll(customized).toBe(false);
        await settleFocus();
        await expect(seconds).not.toBeFocused();
        await expect(dialog.getByLabel("Minutes", { exact: true })).not.toBeFocused();
        await expect(seconds).toHaveValue("8");
      }
    }
  },
);

isolatedTest(
  "keeps announcement and timer dialogs usable when a peer moves or hides their widgets",
  async ({ page, request, emptyHousehold }) => {
    const id = "176259a7-da71-45b2-b406-f84add101bc9";
    const endpoint = `${emptyHousehold}/api/displays/${id}/today-layout`;
    let revision = 0;
    const reversed = [...defaultTodayWidgets].reverse();

    const without = (widgets: typeof TodayWidgets.Type, id: string) =>
      widgets.map((widget) => (widget.id === id ? { ...widget, visible: false } : widget));

    const change = async (widgets: typeof TodayWidgets.Type) => {
      await expect(await request.put(endpoint, { data: { version: revision, widgets } })).toBeOK();
      revision++;
    };

    await page.addInitScript((id) => localStorage.setItem("fridgedoor.display-id", id), id);
    await page.goto(`${emptyHousehold}/today`);
    const post = page.getByRole("button", { name: "Post announcement" });
    await post.press("Enter");
    const composer = page.getByRole("dialog", { name: "Post an announcement" });
    const announcement = composer.getByRole("textbox", { name: "Announcement" });
    await announcement.fill("Picnic on Sunday");
    await change(reversed);
    const heading = page.getByRole("heading", { name: "Today", level: 1, includeHidden: true });
    await expect
      .poll(() => heading.evaluate((title) => title.closest("[data-custom-layout]") !== null))
      .toBe(true);
    await expect(announcement).toHaveValue("Picnic on Sunday");

    await change(without(defaultTodayWidgets, "announcements"));
    await expect(composer.getByText(/Announcements are hidden on this display/u)).toBeVisible();
    await expect(announcement).toBeFocused();
    await announcement.fill("Picnic on Sunday at noon");
    await composer.getByRole("button", { name: "Post", exact: true }).tap();
    const notes = page.getByRole("dialog", { name: "Announcements", exact: true });
    await expect(notes.getByText("Picnic on Sunday at noon")).toBeVisible();
    await notes.getByRole("button", { name: "Close" }).tap();
    await expect(notes).toBeHidden();
    await expect(post).toHaveCount(0);
    await expect(customizeTodayButton(page)).toBeFocused();

    const timers = page.getByRole("button", { name: "Kitchen timers", exact: true });
    await timers.tap();
    const timer = page.getByRole("dialog", { name: "Kitchen timers" });
    const name = timer.getByRole("textbox", { name: "Timer name" });
    const minutes = timer.getByRole("textbox", { name: "Minutes" });
    await name.fill("Rice");
    await minutes.fill("12");
    await expect(minutes).toBeFocused();
    await change(without(reversed, "announcements"));

    const inertTrigger = page.getByRole("button", {
      name: "Kitchen timers",
      exact: true,
      includeHidden: true,
    });

    await expect
      .poll(() =>
        inertTrigger.evaluate(
          (button) => button.closest("[data-dashboard-widget]")?.nextElementSibling === null,
        ),
      )
      .toBe(true);
    await expect(minutes).toHaveValue("12");
    await expect(minutes).toBeFocused();

    await change(without(without(reversed, "announcements"), "kitchen-timers"));
    await expect(timer.getByText(/Kitchen timers are hidden on this display/u)).toBeVisible();
    await expect(minutes).toBeFocused();
    await expect(name).toHaveValue("Rice");
    await expect(minutes).toHaveValue("12");
    await timer.getByRole("button", { name: "Start timer" }).tap();
    await expect(timer.getByRole("button", { name: "Pause Rice" })).toBeVisible();
    await timer.getByRole("button", { name: "Close" }).press("Escape");
    await expect(timer).toBeHidden();
    await expect(timers).toHaveCount(0);
    await expect(heading).toBeFocused();
  },
);

isolatedTest(
  "restores an unreadable layout explicitly and applies a confirmed save even if refresh fails",
  async ({ page, request, emptyHousehold }) => {
    const id = "d41f6cfa-0b20-4cce-891e-51849a0db30b";
    const endpoint = `${emptyHousehold}/api/displays/${id}/today-layout`;

    let current: typeof TodayLayout.Type = {
      id,
      version: 4,
      customized: false,
      widgets: defaultTodayWidgets,
    };

    let unreadable = true;
    let readFails = false;
    const writes: unknown[] = [];

    await page.route(endpoint, async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill(
          readFails ? { status: 503, json: new DatabaseUnavailable() } : { json: current },
        );

        return;
      }

      const write: typeof TodayLayoutWrite.Type = route.request().postDataJSON();
      writes.push(write);

      if (unreadable && write.widgets !== null) {
        await route.fulfill({ status: 409, json: new Conflict({ id }) });

        return;
      }

      const widgets = write.widgets ?? defaultTodayWidgets;
      unreadable = false;
      current = {
        id,
        version: current.version + 1,
        customized: write.widgets !== null,
        widgets: [...widgets, ...defaultTodayWidgets.slice(widgets.length)],
      };
      readFails = current.customized;
      await route.fulfill({ json: current });
    });

    await page.setViewportSize({ width: 320, height: 568 });
    await page.addInitScript((id) => localStorage.setItem("fridgedoor.display-id", id), id);
    await page.goto(`${emptyHousehold}/today`);
    const open = customizeTodayButton(page);
    await open.tap();
    const dialog = page.getByRole("dialog", { name: "Today layout" });
    const save = dialog.getByRole("button", { name: "Save layout" });
    const restore = dialog.getByRole("button", { name: "Restore defaults" });
    const announcements = dialog.getByRole("checkbox", { name: "Show Announcements" });
    await announcements.uncheck();
    await page.keyboard.press("Escape");
    const { question, keep } = asked(page);
    await expect(question).toBeInViewport({ ratio: 0.99 });
    await keep.tap();
    await expect(question).toHaveCount(0);
    await expect(announcements).not.toBeChecked();
    await save.tap();
    await expect(dialog.getByRole("alert")).toHaveText(/saved layout couldn’t be read/u);
    await expect(dialog.getByRole("button", { name: "Keep my edits" })).toHaveCount(0);
    await expect(save).toBeDisabled();

    await page.setViewportSize({ width: 568, height: 320 });
    await restore.tap();
    expect(writes).toHaveLength(1);
    await expect(announcements).toBeChecked();
    await expect(dialog.getByRole("alert")).toHaveText(/Save layout to replace/u);
    await save.tap();
    await expect(dialog.getByText("Layout saved for this display.")).toBeVisible();
    expect(writes[1]).toEqual({ version: 4, widgets: null });

    await announcements.uncheck();
    await save.tap();
    await expect(dialog.getByText("Layout saved for this display.")).toBeVisible();
    await dialog.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(page.getByRole("button", { name: "Post announcement" })).toHaveCount(0);
    await expect(
      await request.post(`${emptyHousehold}/api/announcements`, {
        data: { id: "test-note", text: "Picnic tomorrow." },
      }),
    ).toBeOK();
    await expect(page.getByRole("button", { name: "Retry layout", exact: true })).toBeVisible();
    await failReadsUntilNextClick(page, "/today-layout");
    readFails = false;
    await page.getByRole("button", { name: "Retry layout", exact: true }).tap();
    await expect(page.getByRole("button", { name: "Retry layout", exact: true })).toBeHidden();
    await expect(page.getByRole("button", { name: "Post announcement" })).toHaveCount(0);
  },
);

isolatedTest(
  "keeps Today layout drafts when a peer saves and recovers from an empty layout",
  async ({ page, request, emptyHousehold }) => {
    await page.goto(`${emptyHousehold}/settings`);
    const id = await displaySettings(page).id.innerText();
    const endpoint = `${emptyHousehold}/api/displays/${id}/today-layout`;

    await page.goto(`${emptyHousehold}/today`);
    const open = customizeTodayButton(page);
    const dialog = page.getByRole("dialog", { name: "Today layout" });
    const tonight = dialog.getByRole("checkbox", { name: "Show Tonight’s dinner" });
    const chores = dialog.getByRole("checkbox", { name: "Show Chores" });

    await open.tap();
    await settledSheet(dialog);
    const label = dialog.getByText("Show Announcements", { exact: true });
    const arrow = dialog.getByRole("button", { name: "Move Announcements up" });

    for (const width of [609, 320]) {
      await page.setViewportSize({ width, height: 568 });
      await expect(label).toBeVisible();

      const title = await label.evaluate((node) => {
        const text = document.createRange();
        text.selectNodeContents(node);

        return {
          fits: node.scrollWidth <= node.clientWidth,
          lines: text.getClientRects().length,
          bottom: text.getBoundingClientRect().bottom,
        };
      });

      const move = await arrow.boundingBox();

      if (!move) throw new Error("Expected the widget move button");
      expect(title.fits).toBe(true);
      expect(title.lines).toBe(1);
      expect(title.bottom).toBeLessThan(move.y);
    }

    const restore = dialog.getByRole("button", { name: "Restore defaults" });
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
    const save = dialog.getByRole("button", { name: "Save layout" });

    for (const width of [385, 400]) {
      await page.setViewportSize({ width, height: 568 });
      expect((await close.boundingBox())?.y).toBe((await save.boundingBox())?.y);
    }

    await tonight.uncheck();
    const status = dialog.getByRole("status").filter({ hasText: "Unsaved changes" });
    expect((await status.boundingBox())?.height).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 320, height: 568 });
    const footer = save.locator("..");
    await expect(footer.getByRole("button")).toHaveText(["Cancel", "Save"]);
    await expect(footer.getByRole("button", { name: "Restore defaults" })).toHaveCount(0);
    expect((await cancel.boundingBox())?.y).toBe((await save.boundingBox())?.y);

    await page.setViewportSize({ width: 390, height: 844 });
    await restore.scrollIntoViewIfNeeded();
    await expect(restore).toBeInViewport({ ratio: 1 });
    const firstRow = dialog.getByRole("listitem").first();

    const positions = async () => [
      (await firstRow.boundingBox())?.y,
      (await save.boundingBox())?.y,
    ];

    const beforeMessage = await positions();

    await expect(
      await request.put(endpoint, {
        data: {
          version: 0,
          widgets: defaultTodayWidgets.map((widget) => ({ ...widget, visible: false })),
        },
      }),
    ).toBeOK();

    await expect(dialog.getByRole("alert")).toHaveText(/saved layout changed elsewhere/u);
    expect(await positions()).toEqual(beforeMessage);
    await expect(tonight).not.toBeChecked();
    await expect(chores).toBeChecked();
    await expect(save).toBeDisabled();

    await page.keyboard.press("Escape");
    await asked(page).keep.tap();
    await expect(asked(page).question).toHaveCount(0);
    const useSaved = dialog.getByRole("button", { name: "Use saved layout" });
    const keep = dialog.getByRole("button", { name: "Keep my edits" });

    for (const height of [568, 500]) {
      await page.setViewportSize({ width: 320, height });
      const bounds = await dialog.boundingBox();

      if (bounds === null) throw new Error("Expected the layout dialog");

      for (const action of [useSaved, keep, cancel, save]) {
        await expect(action).toBeInViewport({ ratio: 1 });
        const rect = await action.boundingBox();

        if (rect === null) throw new Error("Expected a layout action");

        expect(rect.y + rect.height).toBeLessThanOrEqual(bounds.y + bounds.height);
      }

      await expect(dialog.getByRole("list", { name: "Widget order" })).toBeInViewport();
    }

    await test.step("A layout conflict must not cover the next focused widget", async () => {
      const showTimers = dialog.getByRole("checkbox", { name: "Show Kitchen timers" });
      await showTimers.evaluate((node) => node.scrollIntoView({ block: "end" }));
      await showTimers.focus();
      await expect(showTimers).toBeFocused();

      const box = await showTimers.boundingBox();
      const notice = await dialog.getByRole("alert").boundingBox();

      if (!box || !notice) throw new Error("Expected the widget and conflict message");
      expect(box.y + box.height).toBeLessThan(notice.y);
    });

    await useSaved.tap();
    await expect(chores).not.toBeChecked();
    await dialog.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(page.getByText(/No widgets to show/u)).toBeVisible();

    const calendars = `${emptyHousehold}/api/calendars`;
    await page.route(calendars, (route) =>
      route.fulfill({ status: 503, json: new DatabaseUnavailable() }),
    );
    await page.reload();
    const retryCalendar = page.getByRole("button", { name: "Retry calendar", exact: true });
    await expect(retryCalendar).toBeVisible();
    await retryCalendar.focus();
    await failReadsUntilNextClick(page, "/api/calendars");
    await page.unroute(calendars);
    await page.keyboard.press("Enter");
    await expect(retryCalendar).toBeHidden();
    await expect(page.getByText(/No widgets to show/u)).toBeVisible();

    await open.tap();
    await dialog.getByRole("checkbox", { name: "Show Kitchen timers" }).check();
    await dialog.getByRole("button", { name: "Save layout" }).tap();
    await expect(dialog.getByText("Layout saved for this display.")).toBeVisible();
    await dialog.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(page.getByRole("button", { name: "Kitchen timers", exact: true })).toBeVisible();
    await expect(page.getByText(/No widgets to show/u)).toBeHidden();
  },
);

isolatedTest(
  "waits for the first layout and confirms a lost save response from the saved revision",
  async ({ page, request, emptyHousehold }) => {
    const id = "d9cfb6b4-cb2e-41fd-a698-60c206a7d1cd";
    const endpoint = `${emptyHousehold}/api/displays/${id}/today-layout`;
    const initialRead = Promise.withResolvers<void>();
    let writes = 0;

    await expect(
      await request.put(endpoint, {
        data: {
          version: 0,
          widgets: defaultTodayWidgets.map((widget) =>
            widget.id === "announcements" ? { ...widget, visible: false } : widget,
          ),
        },
      }),
    ).toBeOK();
    await page.route(endpoint, async (route) => {
      if (route.request().method() === "PUT") {
        writes++;
        await expect(await route.fetch()).toBeOK();
        await route.abort();

        return;
      }

      await initialRead.promise;
      await route.continue();
    });

    await page.addInitScript((id) => localStorage.setItem("fridgedoor.display-id", id), id);
    await page.goto(`${emptyHousehold}/today`);
    const post = page.getByRole("button", { name: "Post announcement" });
    await expect(page.getByText("Loading Today layout…", { exact: true })).toBeVisible();
    await expect(post).toHaveCount(0);
    initialRead.resolve();

    const open = customizeTodayButton(page);
    await open.tap();
    const dialog = page.getByRole("dialog", { name: "Today layout" });
    const showAnnouncements = dialog.getByRole("checkbox", { name: "Show Announcements" });
    await expect(showAnnouncements).not.toBeChecked();
    await showAnnouncements.check();
    await dialog.getByRole("button", { name: "Save layout" }).tap();
    await expect(dialog.getByText("Layout saved for this display.")).toBeVisible();
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    expect(writes).toBe(1);
    await dialog.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(post).toBeVisible();
  },
);
